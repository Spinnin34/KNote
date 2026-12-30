import { compileFormula, evaluateFormula } from '../database/formula.js';
import { PAGE_ICON_IDS } from '../workspace/page-icon-ids.js';

/**
 * Components of documents: blocks that hold data instead of text. Each one is described once, here, and from that
 * description come the editor's form, the checks, the Markdown agents write and the guide they read.
 */
export type FieldType = 'line' | 'text' | 'number' | 'check' | 'choice' | 'color' | 'link' | 'icon' | 'date' | 'image' | 'lines' | 'list' | 'group' | 'tree';
export interface FieldShape {
  key: string;
  type: FieldType;
  /** What the person editing sees. */
  label: string;
  /** What agents read. */
  about?: string;
  required?: boolean;
  options?: readonly { id: string; label: string }[];
  fallback?: string | number | boolean;
  min?: number;
  max?: number;
  /** Inside lists and groups. */
  fields?: readonly FieldShape[];
  item?: string;
  /** What using the component leaves in it. It is not in the form. */
  state?: boolean;
  /** Gives the answer away: readers do not get it before the correction. */
  secret?: boolean;
  /** Only when another field has one of these values. */
  when?: { key: string; is: readonly string[] };
}
export interface ComponentShape {
  id: string;
  name: string;
  description: string;
  about: string;
  group: 'content' | 'data' | 'study' | 'layout';
  icon: string;
  keywords: readonly string[];
  fields: readonly FieldShape[];
  sample: Record<string, unknown>;
}
export type ComponentData = { type: string } & Record<string, unknown>;
export const COMPONENT_GROUPS: Record<ComponentShape['group'], string> = { content: 'Componentes', data: 'Cifras y gráficos', study: 'Exámenes y estudio', layout: 'Diseño propio' };

/** Checked to be told apart by colour-blind readers on the surfaces of the app. */
export const PALETTE = ['#ff2f3c', '#338ced', '#d08a1f', '#9887ef', '#1fa35f', '#d95ba8'] as const;
const limits = { line: 1_000, text: 20_000, lines: 50, list: 60 } as const;
const choice = (...options: [string, string][]) => options.map(([id, label]) => ({ id, label }));

const line = (key: string, label: string, extra: Partial<FieldShape> = {}): FieldShape => ({ key, type: 'line', label, ...extra });
const text = (key: string, label: string, extra: Partial<FieldShape> = {}): FieldShape => ({ key, type: 'text', label, ...extra });
const number = (key: string, label: string, extra: Partial<FieldShape> = {}): FieldShape => ({ key, type: 'number', label, ...extra });
const check = (key: string, label: string, extra: Partial<FieldShape> = {}): FieldShape => ({ key, type: 'check', label, ...extra });
const color: FieldShape = { key: 'color', type: 'color', label: 'Color' };
const icon: FieldShape = { key: 'icon', type: 'icon', label: 'Icono' };
const link: FieldShape = { key: 'url', type: 'link', label: 'Enlace', about: 'https address, mailto: or #<page id> to open a page of KNote' };
const image: FieldShape = { key: 'image', type: 'image', label: 'Imagen', about: 'https address or knote-asset:<id> from upload_image' };
const title = line('title', 'Título');
const list = (key: string, label: string, item: string, fields: readonly FieldShape[], extra: Partial<FieldShape> = {}): FieldShape => ({ key, type: 'list', label, item, fields, required: true, ...extra });
const pick = (key: string, label: string, options: [string, string][], fallback = options[0][0], extra: Partial<FieldShape> = {}): FieldShape => ({ key, type: 'choice', label, options: choice(...options), fallback, ...extra });

export const QUESTION_KINDS = ['single', 'multiple', 'boolean', 'short', 'long', 'number', 'blanks', 'match', 'order'] as const;
export type QuestionKind = typeof QUESTION_KINDS[number];

export const COMPONENTS: readonly ComponentShape[] = [
  {
    id: 'steps', name: 'Pasos', group: 'content', icon: 'checklist', description: 'Un proceso explicado paso a paso.', about: 'a process, one step after another', keywords: ['proceso', 'tutorial', 'guía', 'receta'],
    fields: [title, pick('style', 'Estilo', [['numbers', 'Números'], ['dots', 'Puntos'], ['checks', 'Casillas para marcar']]), color,
      list('items', 'Pasos', 'Paso', [line('title', 'Título', { required: true }), text('text', 'Explicación'), check('done', 'Hecho', { state: true })])],
    sample: { items: [{ title: 'Prepara', text: 'Reúne lo que vas a necesitar.' }, { title: 'Hazlo', text: 'Una cosa cada vez.' }, { title: 'Revisa', text: 'Comprueba el resultado.' }] },
  },
  {
    id: 'timeline', name: 'Línea de tiempo', group: 'content', icon: 'clock', description: 'Fechas y hechos en orden.', about: 'dates and events in order', keywords: ['historia', 'cronología', 'fechas', 'hitos'],
    fields: [title, color, list('items', 'Momentos', 'Momento', [line('date', 'Cuándo', { about: 'any text: «1789», «Marzo», «10:30»' }), line('title', 'Título', { required: true }), text('text', 'Detalle'), icon, color])],
    sample: { items: [{ date: 'Enero', title: 'Empieza', text: 'Primera reunión.' }, { date: 'Marzo', title: 'Primera versión' }, { date: 'Junio', title: 'Lanzamiento' }] },
  },
  {
    id: 'cards', name: 'Tarjetas', group: 'content', icon: 'layers', description: 'Ideas en tarjetas con icono, imagen o enlace.', about: 'ideas side by side, each with an icon, a picture or a link', keywords: ['cuadrícula', 'características', 'galería'],
    fields: [title, number('columns', 'Columnas', { min: 1, max: 4, fallback: 3 }), list('items', 'Tarjetas', 'Tarjeta', [line('title', 'Título', { required: true }), text('text', 'Texto'), icon, color, image, link])],
    sample: { columns: 3, items: [{ title: 'Primera', text: 'Lo más importante.', icon: 'star' }, { title: 'Segunda', text: 'Lo que la acompaña.', icon: 'rocket' }, { title: 'Tercera', text: 'Lo que viene después.', icon: 'target' }] },
  },
  {
    id: 'banner', name: 'Portadilla', group: 'content', icon: 'flag', description: 'Un título grande con color para abrir una sección.', about: 'a large coloured heading that opens a document or a section', keywords: ['cabecera', 'hero', 'portada'],
    fields: [line('title', 'Título', { required: true }), text('text', 'Texto'), line('label', 'Antetítulo'), icon, color, image, pick('align', 'Alineación', [['left', 'Izquierda'], ['center', 'Centro']])],
    sample: { label: 'Tema 1', title: 'Un buen comienzo', text: 'De qué va esta sección, en una frase.', icon: 'sparkles' },
  },
  {
    id: 'compare', name: 'Comparación', group: 'content', icon: 'scale', description: 'Pros y contras, o dos opciones frente a frente.', about: 'pros and cons, before and after, or options face to face', keywords: ['pros', 'contras', 'ventajas', 'versus'],
    fields: [title, list('items', 'Columnas', 'Columna', [line('title', 'Título', { required: true }), pick('mark', 'Marca', [['dot', 'Punto'], ['check', 'Correcto'], ['cross', 'Cruz']], 'dot'), color, { key: 'points', type: 'lines', label: 'Puntos (uno por línea)' }])],
    sample: { items: [{ title: 'A favor', mark: 'check', points: ['Rápido', 'Sencillo'] }, { title: 'En contra', mark: 'cross', points: ['Cuesta más'] }] },
  },
  {
    id: 'tabs', name: 'Pestañas', group: 'content', icon: 'folder-open', description: 'Varios textos en el mismo sitio.', about: 'several texts in the same place, one at a time', keywords: ['tabs', 'secciones'],
    fields: [list('items', 'Pestañas', 'Pestaña', [line('title', 'Título', { required: true }), text('text', 'Contenido', { about: 'Markdown: paragraphs, lists, code' })])],
    sample: { items: [{ title: 'Resumen', text: 'Lo esencial en dos líneas.' }, { title: 'Detalle', text: '- Primer punto\n- Segundo punto' }] },
  },
  {
    id: 'faq', name: 'Preguntas frecuentes', group: 'content', icon: 'help', description: 'Preguntas que se abren para ver la respuesta.', about: 'questions that open to show their answer', keywords: ['faq', 'dudas', 'acordeón'],
    fields: [title, list('items', 'Preguntas', 'Pregunta', [line('title', 'Pregunta', { required: true }), text('text', 'Respuesta')])],
    sample: { items: [{ title: '¿Cómo empiezo?', text: 'Escribe aquí la respuesta.' }, { title: '¿Y después?', text: 'Otra respuesta.' }] },
  },
  {
    id: 'bookmark', name: 'Enlace destacado', group: 'content', icon: 'bookmark', description: 'Una web o una página con título y descripción.', about: 'a link with title, description and picture', keywords: ['web', 'marcador', 'url'],
    fields: [{ ...link, required: true }, line('title', 'Título', { required: true }), text('text', 'Descripción'), image, icon, color],
    sample: { url: 'https://es.wikipedia.org', title: 'Wikipedia', text: 'La enciclopedia libre.', icon: 'globe' },
  },
  {
    id: 'buttons', name: 'Botones', group: 'content', icon: 'link', description: 'Accesos a webs o a páginas tuyas.', about: 'buttons that open addresses or pages', keywords: ['acción', 'enlace', 'cta'],
    fields: [pick('align', 'Alineación', [['left', 'Izquierda'], ['center', 'Centro']]), list('items', 'Botones', 'Botón', [line('title', 'Texto', { required: true }), { ...link, required: true }, icon, color, pick('style', 'Estilo', [['solid', 'Relleno'], ['soft', 'Suave'], ['outline', 'Contorno']], 'soft')])],
    sample: { items: [{ title: 'Abrir la web', url: 'https://knote.karmancos.space', icon: 'globe', style: 'solid' }] },
  },
  {
    id: 'quote', name: 'Cita con autor', group: 'content', icon: 'message', description: 'Una frase con quien la dijo.', about: 'a quotation with its author', keywords: ['testimonio', 'frase'],
    fields: [text('text', 'Frase', { required: true }), line('author', 'Quién'), line('role', 'Cargo u obra'), image, color],
    sample: { text: 'Solo sé que no sé nada.', author: 'Sócrates' },
  },
  {
    id: 'badges', name: 'Etiquetas de estado', group: 'content', icon: 'tag', description: 'Datos cortos en píldoras de color.', about: 'short facts in coloured pills: status, version, owner', keywords: ['estado', 'chips', 'píldoras'],
    fields: [list('items', 'Etiquetas', 'Etiqueta', [line('title', 'Texto', { required: true }), line('value', 'Valor'), icon, color, link])],
    sample: { items: [{ title: 'Estado', value: 'En curso', color: '#338ced' }, { title: 'Versión', value: '2.0', color: '#46c481' }] },
  },
  {
    id: 'schedule', name: 'Horario', group: 'content', icon: 'calendar', description: 'Una semana o un día con sus franjas.', about: 'a timetable by days and hours', keywords: ['clases', 'semana', 'agenda', 'franjas'],
    fields: [title, list('items', 'Franjas', 'Franja', [line('day', 'Día', { required: true, about: 'column, such as «Lunes»' }), line('time', 'Hora', { required: true, about: 'row, such as «09:00»' }), line('title', 'Qué', { required: true }), line('text', 'Dónde o con quién'), color])],
    sample: { items: [{ day: 'Lunes', time: '09:00', title: 'Matemáticas', text: 'Aula 2', color: '#338ced' }, { day: 'Lunes', time: '10:00', title: 'Historia', color: '#f2a93b' }, { day: 'Martes', time: '09:00', title: 'Física', color: '#46c481' }] },
  },
  {
    id: 'tree', name: 'Árbol', group: 'content', icon: 'branch', description: 'Carpetas, archivos o cualquier jerarquía.', about: 'files and folders, or any hierarchy', keywords: ['archivos', 'carpetas', 'jerarquía', 'estructura'],
    fields: [title, text('text', 'Elementos (dos espacios por nivel)', { required: true, about: 'one per line, two spaces for each level. Names ending in / are folders. « # » starts a comment' })],
    sample: { text: 'proyecto/\n  src/\n    app.ts  # punto de entrada\n  README.md' },
  },
  {
    id: 'video', name: 'Vídeo', group: 'content', icon: 'video', description: 'Un vídeo de YouTube o Vimeo.', about: 'a YouTube or Vimeo video', keywords: ['youtube', 'vimeo'],
    fields: [{ ...link, required: true, about: 'address of the video' }, title], sample: { url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', title: 'Big Buck Bunny' },
  },
  {
    id: 'swatches', name: 'Paleta de colores', group: 'content', icon: 'palette', description: 'Colores con su nombre y su código.', about: 'colours with name and code', keywords: ['colores', 'marca', 'diseño'],
    fields: [title, list('items', 'Colores', 'Color', [line('title', 'Nombre'), { ...color, required: true }])],
    sample: { items: [{ title: 'Rojo KNote', color: '#e81c2d' }, { title: 'Blanco', color: '#f5f5f6' }, { title: 'Tinta', color: '#262629' }] },
  },
  {
    id: 'pricing', name: 'Planes y precios', group: 'content', icon: 'wallet', description: 'Opciones con su precio y lo que incluyen.', about: 'plans or options with a price and what they include', keywords: ['tarifas', 'precio', 'suscripción', 'ofertas'],
    fields: [title, list('items', 'Planes', 'Plan', [line('title', 'Nombre', { required: true }), line('price', 'Precio', { required: true, about: 'as it is read: «12 €»' }), line('period', 'Cada cuánto', { about: 'such as «al mes»' }), text('text', 'Para quién'), { key: 'points', type: 'lines', label: 'Qué incluye (uno por línea)' }, check('featured', 'Recomendado'), link, line('action', 'Texto del botón'), color])],
    sample: { items: [{ title: 'Básico', price: '0 €', period: 'siempre', points: ['3 proyectos', '1 persona'] }, { title: 'Pro', price: '12 €', period: 'al mes', featured: true, points: ['Proyectos sin límite', '5 personas', 'Copias diarias'] }, { title: 'Equipo', price: '30 €', period: 'al mes', points: ['Todo lo de Pro', 'Personas sin límite'] }] },
  },
  {
    id: 'gallery', name: 'Galería', group: 'content', icon: 'image', description: 'Varias imágenes juntas que se amplían.', about: 'several pictures together; they open large', keywords: ['fotos', 'imágenes', 'mosaico', 'carrusel'],
    fields: [title, pick('style', 'Forma', [['grid', 'Cuadrícula'], ['mosaic', 'Mosaico'], ['strip', 'Tira']]), list('items', 'Imágenes', 'Imagen', [{ ...image, required: true }, line('title', 'Pie')])],
    sample: { style: 'mosaic', items: [{ image: 'https://knote.karmancos.space/media/portada.webp', title: 'Primera' }, { image: 'https://knote.karmancos.space/media/lanzamiento.webp', title: 'Segunda' }, { image: 'https://knote.karmancos.space/media/portada.webp', title: 'Tercera' }] },
  },
  {
    id: 'beforeafter', name: 'Antes y después', group: 'content', icon: 'scissors', description: 'Dos imágenes con un tirador para compararlas.', about: 'two pictures of the same size, compared by dragging a divider', keywords: ['comparar', 'imágenes', 'deslizador'],
    fields: [title, { ...image, key: 'before', label: 'Imagen de antes', required: true }, { ...image, key: 'after', label: 'Imagen de después', required: true }, line('beforeLabel', 'Texto de antes'), line('afterLabel', 'Texto de después')],
    sample: { before: 'https://knote.karmancos.space/media/portada.webp', after: 'https://knote.karmancos.space/media/lanzamiento.webp' },
  },
  {
    id: 'people', name: 'Personas', group: 'content', icon: 'people', description: 'Quién es quién, con foto o iniciales.', about: 'who is who: a team, characters, authors', keywords: ['equipo', 'contactos', 'personajes', 'perfil'],
    fields: [title, list('items', 'Personas', 'Persona', [line('title', 'Nombre', { required: true }), line('role', 'Papel'), text('text', 'Sobre esta persona'), image, link, color])],
    sample: { items: [{ title: 'Ana Ruiz', role: 'Diseño' }, { title: 'Leo Martín', role: 'Desarrollo' }] },
  },
  {
    id: 'flow', name: 'Flujo', group: 'content', icon: 'workflow', description: 'Cajas unidas con flechas, de una a otra.', about: 'boxes joined by arrows: causes, stages, a path. For branches and loops draw a whiteboard', keywords: ['diagrama', 'proceso', 'flechas', 'etapas'],
    fields: [title, pick('style', 'Dirección', [['row', 'En fila'], ['column', 'En columna']]), list('items', 'Cajas', 'Caja', [line('title', 'Título', { required: true }), text('text', 'Detalle'), icon, color])],
    sample: { items: [{ title: 'Idea', icon: 'idea' }, { title: 'Prototipo', icon: 'tools' }, { title: 'Prueba', icon: 'flask' }, { title: 'Lanzamiento', icon: 'rocket' }] },
  },
  {
    id: 'mindmap', name: 'Mapa mental', group: 'content', icon: 'branch', description: 'Una idea y todo lo que sale de ella.', about: 'an idea and its branches, drawn from an outline', keywords: ['esquema', 'ideas', 'ramas', 'resumen', 'organigrama'],
    fields: [line('title', 'Idea central', { about: 'if left out, the first line of the text' }), text('text', 'Ramas (dos espacios por nivel)', { required: true, about: 'one per line, two spaces for each level' }), color],
    sample: { title: 'La célula', text: 'Núcleo\n  ADN\n  Nucléolo\nCitoplasma\n  Mitocondrias\n  Ribosomas\nMembrana' },
  },
  {
    id: 'matrix', name: 'Cuadrante', group: 'content', icon: 'board', description: 'Cuatro casillas: DAFO, urgente e importante…', about: 'four boxes in two rows: SWOT, urgent and important, effort and impact', keywords: ['dafo', 'foda', 'eisenhower', 'matriz', 'prioridades'],
    fields: [title, line('x', 'Eje horizontal'), line('y', 'Eje vertical'), list('items', 'Casillas', 'Casilla', [line('title', 'Título', { required: true }), { key: 'points', type: 'lines', label: 'Puntos (uno por línea)' }, color], { about: 'four, by rows from the top left' })],
    sample: { title: 'DAFO', items: [{ title: 'Debilidades', points: ['Poco tiempo'] }, { title: 'Amenazas', points: ['Mucha competencia'] }, { title: 'Fortalezas', points: ['Buen equipo'] }, { title: 'Oportunidades', points: ['Mercado en alza'] }] },
  },
  {
    id: 'shortcuts', name: 'Atajos de teclado', group: 'content', icon: 'terminal', description: 'Qué hace cada combinación de teclas.', about: 'what each combination of keys does', keywords: ['teclas', 'comandos', 'kbd'],
    fields: [title, list('items', 'Atajos', 'Atajo', [line('title', 'Qué hace', { required: true }), line('keys', 'Teclas', { required: true, about: 'joined with +: «Ctrl + K»' })])],
    sample: { items: [{ title: 'Buscar', keys: 'Ctrl + K' }, { title: 'Deshacer', keys: 'Ctrl + Z' }] },
  },
  {
    id: 'sources', name: 'Fuentes', group: 'content', icon: 'newspaper', description: 'Bibliografía numerada con sus enlaces.', about: 'numbered references with author, year and link', keywords: ['bibliografía', 'referencias', 'citas', 'libros'],
    fields: [title, list('items', 'Fuentes', 'Fuente', [line('title', 'Título', { required: true }), line('author', 'Autor'), line('year', 'Año'), link, text('text', 'Nota')])],
    sample: { title: 'Fuentes', items: [{ title: 'El origen de las especies', author: 'Charles Darwin', year: '1859' }, { title: 'Célula', author: 'Wikipedia', url: 'https://es.wikipedia.org/wiki/C%C3%A9lula' }] },
  },
  {
    id: 'stats', name: 'Cifras', group: 'data', icon: 'gauge', description: 'Números grandes con su variación.', about: 'big figures with their change', keywords: ['kpi', 'métricas', 'números'],
    fields: [title, list('items', 'Cifras', 'Cifra', [line('title', 'Qué mide', { required: true }), line('value', 'Valor', { required: true, about: 'as it is read: «1.240 €»' }), line('change', 'Variación', { about: 'such as «+12 %»' }), pick('trend', 'Es', [['flat', 'Neutra'], ['up', 'Buena'], ['down', 'Mala']]), { key: 'points', type: 'lines', label: 'Evolución (un número por línea)', about: 'its last values, oldest first: drawn as a small line' }, icon, color])],
    sample: { items: [{ title: 'Ventas', value: '1.240 €', change: '+12 %', trend: 'up', points: ['820', '910', '880', '1020', '1107', '1240'] }, { title: 'Visitas', value: '8.902', change: '+3 %', trend: 'up' }, { title: 'Bajas', value: '14', change: '+2', trend: 'down' }] },
  },
  {
    id: 'progress', name: 'Progreso', group: 'data', icon: 'activity', description: 'Barras o anillos de avance.', about: 'bars or rings of progress', keywords: ['avance', 'porcentaje', 'barra', 'objetivo'],
    fields: [title, pick('style', 'Estilo', [['bars', 'Barras'], ['rings', 'Anillos']]), list('items', 'Avances', 'Avance', [line('title', 'Nombre', { required: true }), number('value', 'Valor', { required: true, min: 0 }), number('max', 'Total', { min: 0.0001, fallback: 100 }), line('unit', 'Unidad'), color])],
    sample: { items: [{ title: 'Lectura', value: 70 }, { title: 'Ejercicios', value: 12, max: 20, unit: 'hechos' }] },
  },
  {
    id: 'chart', name: 'Gráfico pequeño', group: 'data', icon: 'chart', description: 'Un gráfico dentro del texto.', about: 'a small chart inside the text. For many figures create a database page', keywords: ['barras', 'líneas', 'tarta', 'datos'],
    fields: [title, pick('style', 'Tipo', [['bars', 'Barras'], ['columns', 'Columnas'], ['line', 'Línea'], ['donut', 'Anillo']]), line('unit', 'Unidad'), color, list('items', 'Datos', 'Dato', [line('title', 'Nombre', { required: true }), number('value', 'Valor', { required: true }), color])],
    sample: { title: 'Horas por asignatura', style: 'bars', unit: 'h', items: [{ title: 'Física', value: 12 }, { title: 'Historia', value: 7 }, { title: 'Inglés', value: 4 }] },
  },
  {
    id: 'countdown', name: 'Cuenta atrás', group: 'data', icon: 'calendar-reminder', description: 'Días que faltan para una fecha.', about: 'days left until a date', keywords: ['fecha', 'días', 'plazo'],
    fields: [line('title', 'Para qué', { required: true }), { key: 'date', type: 'date', label: 'Fecha', required: true }, icon, color], sample: { title: 'Entrega del trabajo', date: '2027-06-15' },
  },
  {
    id: 'rating', name: 'Valoración', group: 'data', icon: 'star', description: 'Estrellas que se pueden cambiar con un clic.', about: 'stars the user can change', keywords: ['estrellas', 'puntuar', 'opinión'],
    fields: [title, list('items', 'Aspectos', 'Aspecto', [line('title', 'Nombre', { required: true }), number('value', 'Estrellas', { min: 0, max: 5, fallback: 0 })])],
    sample: { items: [{ title: 'Historia', value: 4 }, { title: 'Ritmo', value: 3 }] },
  },
  {
    id: 'gantt', name: 'Cronograma', group: 'data', icon: 'calendar', description: 'Qué se hace y cuándo, en barras sobre el calendario.', about: 'tasks as bars over time, with today marked', keywords: ['gantt', 'plan', 'fechas', 'proyecto', 'hoja de ruta'],
    fields: [title, color, list('items', 'Tareas', 'Tarea', [line('title', 'Nombre', { required: true }), { key: 'start', type: 'date', label: 'Empieza', required: true }, { key: 'end', type: 'date', label: 'Termina', about: 'the last day; the same as start if left out' }, color])],
    sample: { items: [{ title: 'Investigar', start: '2027-01-11', end: '2027-02-05' }, { title: 'Diseñar', start: '2027-02-01', end: '2027-03-12' }, { title: 'Construir', start: '2027-03-08', end: '2027-05-14' }] },
  },
  {
    id: 'funnel', name: 'Embudo', group: 'data', icon: 'activity', description: 'Cuántos quedan en cada etapa.', about: 'how many are left at each stage, with the share that goes on', keywords: ['conversión', 'ventas', 'etapas'],
    fields: [title, line('unit', 'Unidad'), color, list('items', 'Etapas', 'Etapa', [line('title', 'Nombre', { required: true }), number('value', 'Cuántos', { required: true, min: 0 })])],
    sample: { items: [{ title: 'Visitas', value: 5200 }, { title: 'Registros', value: 1300 }, { title: 'Compras', value: 390 }] },
  },
  {
    id: 'calculator', name: 'Calculadora', group: 'data', icon: 'zap', description: 'Datos que se cambian y resultados que se calculan solos.', about: 'numbers the user can change and results worked out from them: budgets, loans, conversions, what-if questions', keywords: ['fórmula', 'simulador', 'presupuesto', 'conversor', 'cálculo'],
    fields: [title, list('items', 'Datos', 'Dato', [line('title', 'Nombre', { required: true }), number('value', 'Valor', { required: true }), line('unit', 'Unidad'), number('min', 'Mínimo', { about: 'with max, it is moved with a slider' }), number('max', 'Máximo'), number('step', 'De cuánto en cuánto', { min: 0.0001 })]),
      list('results', 'Resultados', 'Resultado', [line('title', 'Nombre', { required: true }), line('formula', 'Fórmula', { required: true, about: 'as in the tables: {Precio} * {Cantidad}, redondear(…; 2), si({Horas} > 40; "Mucho"; "Bien"). It can use earlier results' }), line('unit', 'Unidad'), number('decimals', 'Decimales', { min: 0, max: 6, fallback: 2 })])],
    sample: { title: 'Cuánto cuesta', items: [{ title: 'Personas', value: 4, min: 1, max: 20 }, { title: 'Precio', value: 25, unit: '€' }], results: [{ title: 'Total', formula: '{Personas} * {Precio}', unit: '€' }] },
  },
  {
    id: 'counter', name: 'Contador', group: 'data', icon: 'target', description: 'Suma y resta con un clic, con un objetivo si quieres.', about: 'a number the user moves up and down, towards a goal', keywords: ['sumar', 'objetivo', 'cuenta', 'marcador'],
    fields: [line('title', 'Qué se cuenta', { required: true }), number('value', 'Van', { fallback: 0 }), number('goal', 'Objetivo', { min: 0 }), number('step', 'De cuánto en cuánto', { fallback: 1, min: 0.0001 }), line('unit', 'Unidad'), color],
    sample: { title: 'Libros leídos', value: 3, goal: 12 },
  },
  {
    id: 'habits', name: 'Hábitos', group: 'data', icon: 'checklist', description: 'Lo que haces cada día, para ir marcándolo.', about: 'a grid of habits by days that the user ticks', keywords: ['rutina', 'seguimiento', 'semana', 'constancia'],
    fields: [title, { key: 'days', type: 'lines', label: 'Columnas (una por línea)', about: 'L, M, X, J, V, S and D if left out' }, list('items', 'Hábitos', 'Hábito', [line('title', 'Nombre', { required: true }), color, { key: 'done', type: 'lines', label: 'Hechos', state: true, about: 'numbers of the columns ticked, from 1' }])],
    sample: { items: [{ title: 'Leer 20 minutos', done: ['1', '2'] }, { title: 'Hacer ejercicio', done: ['1'] }] },
  },
  {
    id: 'exam', name: 'Examen', group: 'study', icon: 'award', description: 'Cabecera que agrupa y corrige las preguntas que van debajo.', about: 'heading of an exam: it groups and corrects the questions below it, up to the next exam', keywords: ['test', 'prueba', 'nota', 'corregir'],
    fields: [line('title', 'Título', { required: true }), line('subject', 'Asignatura o tema'), text('text', 'Instrucciones'), number('minutes', 'Minutos', { min: 1, max: 600 }), number('scale', 'Nota sobre', { min: 1, max: 1000, fallback: 10 }), color,
      { key: 'state', type: 'choice', label: 'Estado', options: choice(['open', 'Por hacer'], ['pending', 'Falta corregir'], ['graded', 'Corregido']), fallback: 'open', state: true, about: 'open, pending (handed in, some answers need reading) or graded' },
      number('score', 'Puntos', { state: true, min: 0 }), number('total', 'De', { state: true, min: 0 }), text('feedback', 'Comentario', { state: true }), line('started', 'Empezado', { state: true })],
    sample: { title: 'Examen', text: 'Lee bien cada pregunta antes de contestar.', scale: 10 },
  },
  {
    id: 'question', name: 'Pregunta', group: 'study', icon: 'help', description: 'Opciones, verdadero o falso, texto, huecos, relacionar u ordenar.', about: 'a question the user answers in the document', keywords: ['test', 'opciones', 'huecos', 'respuesta', 'ejercicio'],
    fields: [
      pick('kind', 'Tipo', [['single', 'Una respuesta'], ['multiple', 'Varias respuestas'], ['boolean', 'Verdadero o falso'], ['short', 'Respuesta corta'], ['long', 'Desarrollo'], ['number', 'Número'], ['blanks', 'Rellenar huecos'], ['match', 'Relacionar'], ['order', 'Ordenar']], 'single',
        { about: 'single, multiple: options. boolean: correct. short: accept. number: accept and tolerance. blanks: [[gaps]] in the text. match: pairs. order: sequence in the right order. long: free text that has to be read to correct it' }),
      text('text', 'Pregunta', { required: true, about: 'Markdown. In blanks, each gap as [[solution]] or [[one|another]]' }), image,
      list('options', 'Opciones', 'Opción', [line('text', 'Texto', { required: true }), check('correct', 'Es correcta', { secret: true }), check('chosen', 'Elegida', { state: true })], { required: false, when: { key: 'kind', is: ['single', 'multiple'] } }),
      check('correct', 'La respuesta es «Verdadero»', { secret: true, when: { key: 'kind', is: ['boolean'] } }),
      { key: 'accept', type: 'lines', label: 'Respuestas válidas (una por línea)', about: 'answers taken as right; accents and capitals do not matter', secret: true, when: { key: 'kind', is: ['short', 'number'] } },
      number('tolerance', 'Margen de error', { min: 0, secret: true, when: { key: 'kind', is: ['number'] } }), line('unit', 'Unidad', { when: { key: 'kind', is: ['number'] } }),
      list('pairs', 'Parejas', 'Pareja', [line('left', 'Izquierda', { required: true }), line('right', 'Derecha', { required: true })], { required: false, when: { key: 'kind', is: ['match'] }, about: 'each one with its partner: they are shown mixed' }),
      { key: 'sequence', type: 'lines', label: 'Elementos en el orden correcto', about: 'in the right order: they are shown mixed', when: { key: 'kind', is: ['order'] } },
      text('model', 'Respuesta modelo', { secret: true, when: { key: 'kind', is: ['long', 'short'] }, about: 'what a good answer says, to correct it' }),
      number('points', 'Puntos', { min: 0, max: 1000, fallback: 1 }), line('hint', 'Pista'), text('explanation', 'Explicación', { secret: true, about: 'shown after correcting' }),
      text('answer', 'Respuesta', { state: true, about: 'what the user wrote (boolean: true or false)' }),
      { key: 'answers', type: 'lines', label: 'Respuestas', state: true, about: 'what the user put in each gap, next to each left item, or the order they gave' },
      { key: 'result', type: 'group', label: 'Corrección', state: true, fields: [number('points', 'Puntos', { min: 0 }), { key: 'state', type: 'choice', label: 'Estado', options: choice(['right', 'Bien'], ['partial', 'A medias'], ['wrong', 'Mal'], ['pending', 'Por corregir']), fallback: 'pending' }, text('feedback', 'Comentario')] },
    ],
    sample: { kind: 'single', text: '¿Cuál es la capital de Francia?', options: [{ text: 'Lyon' }, { text: 'París', correct: true }, { text: 'Marsella' }], points: 1, explanation: 'París es la capital desde hace siglos.' },
  },
  {
    id: 'flashcards', name: 'Tarjetas de estudio', group: 'study', icon: 'puzzle', description: 'Se giran para ver la respuesta y se marcan las que ya sabes.', about: 'cards that turn over; the user marks the ones they know', keywords: ['flashcards', 'memorizar', 'repasar', 'vocabulario'],
    fields: [title, color, list('items', 'Tarjetas', 'Tarjeta', [text('front', 'Delante', { required: true }), text('back', 'Detrás', { required: true }), check('known', 'La sé', { state: true })])],
    sample: { items: [{ front: 'Mitocondria', back: 'Produce la energía de la célula.' }, { front: 'Ribosoma', back: 'Fabrica proteínas.' }] },
  },
  {
    id: 'timer', name: 'Temporizador', group: 'study', icon: 'clock', description: 'Minutos de trabajo y de descanso, con aviso.', about: 'a clock to work or study with: minutes of work and of rest', keywords: ['pomodoro', 'cronómetro', 'concentración', 'reloj'],
    fields: [line('title', 'Título', { required: true }), number('minutes', 'Minutos', { min: 1, max: 600, fallback: 25 }), number('rest', 'Minutos de descanso', { min: 1, max: 120 }), color],
    sample: { title: 'Concentración', minutes: 25, rest: 5 },
  },
  {
    id: 'glossary', name: 'Glosario', group: 'study', icon: 'book', description: 'Términos por orden alfabético, con buscador.', about: 'terms and what they mean, sorted and searchable', keywords: ['definiciones', 'vocabulario', 'diccionario', 'términos'],
    fields: [title, list('items', 'Términos', 'Término', [line('title', 'Término', { required: true }), text('text', 'Qué significa', { required: true })])],
    sample: { items: [{ title: 'Mitosis', text: 'División de una célula en dos iguales.' }, { title: 'ADN', text: 'Guarda la información genética.' }] },
  },
  {
    id: 'field', name: 'Campo para rellenar', group: 'study', icon: 'pencil', description: 'Una casilla para escribir, elegir o puntuar.', about: 'something to fill in that is not an exam: forms, journals, surveys. Read it back with read_components', keywords: ['formulario', 'input', 'encuesta', 'escribir'],
    fields: [line('title', 'Etiqueta', { required: true }), pick('kind', 'Tipo', [['text', 'Texto corto'], ['long', 'Texto largo'], ['number', 'Número'], ['date', 'Fecha'], ['choice', 'Elegir una'], ['scale', 'Escala del 1 al 10'], ['check', 'Sí o no']]),
      line('hint', 'Ayuda'), { key: 'options', type: 'lines', label: 'Opciones (una por línea)', when: { key: 'kind', is: ['choice'] } }, text('value', 'Valor', { state: true, about: 'what the user put' })],
    sample: { title: 'Tu nombre', kind: 'text' },
  },
  {
    id: 'custom', name: 'Componente propio', group: 'layout', icon: 'pen-tool', description: 'Compuesto por piezas: filas, cajas, texto, iconos y barras.', about: 'your own design out of pieces, when none of the others fits', keywords: ['diseño', 'a medida', 'personalizado'],
    fields: [{ key: 'content', type: 'tree', label: 'Piezas', required: true, about: 'list of pieces. Read the components topic' }],
    sample: { content: [{ piece: 'box', children: [{ piece: 'row', children: [{ piece: 'icon', icon: 'rocket', size: 'large' }, { piece: 'column', grow: 1, children: [{ piece: 'title', text: 'Título de la ficha' }, { piece: 'text', text: 'Una explicación corta.' }] }, { piece: 'badge', text: 'Nuevo', color: '#46c481' }] }, { piece: 'bar', value: 60 }] }] },
  },
];
export const COMPONENT_IDS = COMPONENTS.map((item) => item.id);
const byId = new Map(COMPONENTS.map((item) => [item.id, item]));
export const componentShape = (type: unknown): ComponentShape | undefined => byId.get(String(type));

// ---- Pieces of a custom component

export const PIECES: Record<string, string> = {
  row: 'children side by side', column: 'children one under another', grid: 'children in `columns` equal columns', box: 'a rounded surface, tinted with its color',
  title: 'large text', text: 'Markdown text', label: 'small secondary text', value: 'a big figure', badge: 'coloured pill', icon: 'an icon', image: 'a picture', button: 'text that opens a url', bar: 'progress: value of max', divider: 'a line',
};
export interface Piece {
  piece: string; text?: string; icon?: string; color?: string; image?: string; url?: string; value?: number; max?: number;
  size?: 'small' | 'medium' | 'large'; align?: 'start' | 'center' | 'end' | 'between'; columns?: number; grow?: number; children?: Piece[];
}
const pieceFields: Record<string, FieldShape> = Object.fromEntries([
  text('text', 'Texto'), icon, color, image, link, number('value', 'Valor', { min: 0 }), number('max', 'Total', { min: 0.0001 }), number('columns', 'Columnas', { min: 1, max: 6 }), number('grow', 'Ancho', { min: 0, max: 12 }),
  { key: 'size', type: 'choice', label: 'Tamaño', options: choice(['small', 'Pequeño'], ['medium', 'Mediano'], ['large', 'Grande']) } as FieldShape,
  { key: 'align', type: 'choice', label: 'Alineación', options: choice(['start', 'Inicio'], ['center', 'Centro'], ['end', 'Final'], ['between', 'Repartido']) } as FieldShape,
].map((field) => [field.key, field]));
const PIECE_NAMES: Record<string, string> = { row: 'Fila', column: 'Columna', grid: 'Cuadrícula', box: 'Caja', title: 'Título', text: 'Texto', label: 'Etiqueta pequeña', value: 'Cifra grande', badge: 'Píldora', icon: 'Icono', image: 'Imagen', button: 'Botón', bar: 'Barra', divider: 'Separador' };
export const pieceName = (piece: unknown): string => PIECE_NAMES[String(piece)] ?? 'Pieza';
const words = ['text', 'color', 'size', 'align'];
const PIECE_USES: Record<string, readonly string[]> = {
  row: ['align', 'grow'], column: ['align', 'grow'], grid: ['columns', 'grow'], box: ['color', 'grow'], title: words, text: words, label: words, value: words, badge: ['text', 'icon', 'color'], icon: ['icon', 'color', 'size'], image: ['image', 'size'], button: ['text', 'url', 'icon', 'color'], bar: ['value', 'max', 'color'], divider: [],
};
export const PIECE_HOLDERS: ReadonlySet<string> = new Set(['row', 'column', 'grid', 'box']);
/** What can be changed in one piece, to edit it with the same form as everything else. */
export function formOfPiece(piece: unknown): FieldShape[] {
  const kind = String(piece);
  return [{ key: 'piece', type: 'choice', label: 'Pieza', options: Object.entries(PIECE_NAMES).map(([id, label]) => ({ id, label })), fallback: 'text' }, ...(PIECE_USES[kind] ?? []).map((key) => pieceFields[key]), ...(PIECE_HOLDERS.has(kind) ? [{ key: 'children', type: 'tree', label: 'Dentro' } as FieldShape] : [])];
}
export const PIECE_KEYS = [...Object.keys(pieceFields), 'children'];
const PIECE_LIMIT = 200;
const PIECE_DEPTH = 6;

// ---- Checking

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
export function safeLink(value: string): string | null {
  return /^(?:https?:\/\/|mailto:|tel:|#)[^\s"'<>]+$/i.test(value) ? value : null;
}
type Report = (problem: string) => void;

function readField(field: FieldShape, raw: unknown, path: string, report: Report): unknown {
  const wrong = (expected: string) => { report(`${path}: ${expected}`); return undefined; };
  if (raw === undefined || raw === null || raw === '') return undefined;
  switch (field.type) {
    case 'line': case 'text': {
      if (typeof raw !== 'string' && typeof raw !== 'number' && typeof raw !== 'boolean') return wrong('debe ser texto');
      const limit = limits[field.type];
      const value = String(raw).replace(/\r\n?/g, '\n');
      if (value.length > limit) report(`${path}: admite ${limit} caracteres`);
      return (field.type === 'line' ? value.replace(/\n+/g, ' ') : value).slice(0, limit);
    }
    case 'number': {
      const value = typeof raw === 'string' && raw.trim() ? Number(raw.replace(',', '.')) : raw;
      if (typeof value !== 'number' || !Number.isFinite(value)) return wrong('debe ser un número');
      const inside = Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, value));
      if (inside !== value) report(`${path}: debe estar entre ${field.min ?? '−∞'} y ${field.max ?? '∞'}`);
      return inside;
    }
    case 'check': return typeof raw === 'boolean' ? raw || (field.secret ? false : undefined) : wrong('debe ser true o false');
    case 'choice': return field.options!.some((option) => option.id === raw) ? raw : wrong(`debe ser ${field.options!.map((option) => option.id).join(', ')}`);
    case 'color': return typeof raw === 'string' && /^#[\da-f]{6}$/i.test(raw) ? raw.toLowerCase() : wrong('debe ser un color #rrggbb');
    case 'icon': return PAGE_ICON_IDS.includes(String(raw)) ? raw : wrong(`no existe el icono «${String(raw).slice(0, 40)}»`);
    case 'date': return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw) && !Number.isNaN(Date.parse(raw)) ? raw : wrong('debe ser una fecha AAAA-MM-DD');
    case 'link': return typeof raw === 'string' && raw.length <= 2_000 && safeLink(raw.trim()) ? raw.trim() : wrong('debe ser una dirección https, mailto: o #<id de página>');
    case 'image': return typeof raw === 'string' && raw.length <= 2_000 && /^(?:https:\/\/[^\s"'<>]+|knote-asset:[\da-f-]{20,64})$/i.test(raw) ? raw : wrong('debe ser una dirección https o knote-asset:<id>');
    case 'lines': {
      if (!Array.isArray(raw)) return wrong('debe ser una lista de textos');
      if (raw.length > limits.lines) report(`${path}: admite ${limits.lines} elementos`);
      const values = raw.slice(0, limits.lines).map((value: unknown) => String(value ?? '').replace(/\s*\n\s*/g, ' ').slice(0, limits.line));
      // The place of an empty answer matters: it says which gap is still to be filled.
      const kept = field.state ? values : values.filter((value) => value.trim());
      return kept.some(Boolean) ? kept : undefined;
    }
    case 'list': {
      if (!Array.isArray(raw)) return wrong('debe ser una lista');
      if (raw.length > limits.list) report(`${path}: admite ${limits.list} elementos`);
      return raw.slice(0, limits.list).flatMap((value: unknown, index) => {
        if (!isRecord(value)) { report(`${path}[${index}]: debe ser un objeto`); return []; }
        return [readFields(field.fields!, value, `${path}[${index}]`, report)];
      });
    }
    case 'group': return isRecord(raw) ? readFields(field.fields!, raw, path, report) : wrong('debe ser un objeto');
    case 'tree': {
      let count = 0;
      const read = (value: unknown, at: string, depth: number): Piece[] => {
        if (!Array.isArray(value)) { report(`${at}: debe ser una lista de piezas`); return []; }
        if (depth > PIECE_DEPTH) { report(`${at}: hay más de ${PIECE_DEPTH} niveles`); return []; }
        return value.flatMap((item: unknown, index): Piece[] => {
          const here = `${at}[${index}]`;
          if (!isRecord(item) || !Object.hasOwn(PIECES, String(item.piece))) { report(`${here}: «piece» debe ser ${Object.keys(PIECES).join(', ')}`); return []; }
          if ((count += 1) > PIECE_LIMIT) { if (count === PIECE_LIMIT + 1) report(`${path}: admite ${PIECE_LIMIT} piezas`); return []; }
          const result: Record<string, unknown> = { piece: item.piece };
          for (const [key, value] of Object.entries(item)) {
            if (key === 'piece' || key === 'children') continue;
            if (!pieceFields[key]) { report(`${here}: no existe «${key}». Tiene ${PIECE_KEYS.join(', ')}`); continue; }
            const next = readField(pieceFields[key], value, `${here}.${key}`, report);
            if (next !== undefined) result[key] = next;
          }
          if (item.children !== undefined) result.children = read(item.children, `${here}.children`, depth + 1);
          return [result as unknown as Piece];
        });
      };
      return read(raw, path, 1);
    }
  }
}

function readFields(fields: readonly FieldShape[], raw: Record<string, unknown>, path: string, report: Report): Record<string, unknown> {
  const at = (key: string) => (path ? `${path}.${key}` : key);
  for (const key of Object.keys(raw)) {
    if (key !== 'type' && !fields.some((field) => field.key === key)) report(`${at(key)}: no existe. Tiene ${fields.map((field) => field.key).join(', ')}`);
  }
  const result: Record<string, unknown> = {};
  for (const field of fields) {
    const value = readField(field, raw[field.key], at(field.key), report);
    if (value !== undefined) result[field.key] = value;
    else if (field.type === 'list' && field.required) { result[field.key] = []; if (raw[field.key] === undefined) report(`${at(field.key)}: falta`); }
    else if (field.required && (raw[field.key] === undefined || raw[field.key] === '')) report(`${at(field.key)}: falta`);
  }
  return result;
}

/** Whatever is stored, made safe to draw. Nothing when there is no such component. */
export function normalizeComponent(value: unknown): ComponentData | null {
  const shape = isRecord(value) ? componentShape(value.type) : undefined;
  return shape ? { type: shape.id, ...readFields(shape.fields, value as Record<string, unknown>, '', () => undefined) } : null;
}
/** What is wrong with a component somebody wrote. */
export function componentProblems(value: Record<string, unknown>): string[] {
  const shape = componentShape(value.type);
  if (!shape) return [`No existe el componente «${String(value.type)}». Hay: ${COMPONENT_IDS.join(', ')}`];
  const problems: string[] = [];
  readFields(shape.fields, value, '', (problem) => problems.push(problem));
  if (shape.id === 'question') problems.push(...questionProblems(value));
  if (shape.id === 'calculator' && !problems.length) problems.push(...calculate(value as ComponentData).filter((result) => result.wrong).map((result) => `results: «${result.title}»: ${result.problem}`));
  return problems;
}
function questionProblems(value: Record<string, unknown>): string[] {
  const kind = value.kind ?? 'single';
  const options = Array.isArray(value.options) ? value.options.filter(isRecord) : [];
  const right = options.filter((option) => option.correct === true).length;
  if (kind === 'single' || kind === 'multiple') {
    if (options.length < 2) return ['options: hacen falta al menos dos'];
    if (!right) return ['options: marca con "correct": true la que está bien'];
    if (kind === 'single' && right > 1) return ['options: con varias correctas el tipo es «multiple»'];
  }
  if (kind === 'boolean' && typeof value.correct !== 'boolean') return ['correct: di si la frase es verdadera (true) o falsa (false)'];
  if (kind === 'number' && !(Array.isArray(value.accept) && value.accept.length)) return ['accept: falta el número correcto'];
  if (kind === 'blanks' && !blanksOf(String(value.text ?? '')).gaps.length) return ['text: escribe cada hueco como [[solución]]'];
  if (kind === 'match' && !(Array.isArray(value.pairs) && value.pairs.length > 1)) return ['pairs: hacen falta al menos dos'];
  if (kind === 'order' && !(Array.isArray(value.sequence) && value.sequence.length > 1)) return ['sequence: hacen falta al menos dos'];
  return [];
}

/** The results of a calculator with the numbers it has now. Each one can use those before it. */
export function calculate(data: ComponentData): { title: string; text: string; problem?: string; wrong?: boolean }[] {
  const records = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : []);
  const known = records(data.items).map((item, index) => ({ id: `value-${index}`, name: String(item.title ?? ''), value: Number(item.value ?? 0) as number | string | boolean | null }));
  return records(data.results).map((result, index) => {
    const title = String(result.title ?? '');
    let formula: string;
    try { formula = compileFormula(String(result.formula ?? ''), known); }
    catch (error) { return { title, text: '', problem: error instanceof Error ? error.message.replace('la propiedad', 'el dato') : 'La fórmula no se entiende.', wrong: true }; }
    try {
      const value = evaluateFormula(formula, (id) => known.find((item) => item.id === id)?.value ?? null);
      known.push({ id: `result-${index}`, name: title, value });
      const text = typeof value === 'number' ? Number.isFinite(value) ? value.toLocaleString('es-ES', { maximumFractionDigits: Number(result.decimals ?? 2), useGrouping: true }) : '—' : typeof value === 'boolean' ? value ? 'Sí' : 'No' : value ?? '—';
      return { title, text: text === '—' || !result.unit ? text : `${text} ${String(result.unit)}` };
    } catch { return { title, text: '—' }; }
  });
}

/** A question with gaps: the text around them and what each one accepts. */
export function blanksOf(source: string): { parts: string[]; gaps: string[][] } {
  const pieces = source.split(/\[\[([^[\]]+)\]\]/);
  return { parts: pieces.filter((_, index) => !(index % 2)), gaps: pieces.filter((_, index) => index % 2).map((gap) => gap.split('|').map((option) => option.trim()).filter(Boolean)) };
}

export function newComponent(type: string): ComponentData {
  const shape = componentShape(type) ?? COMPONENTS[0];
  return normalizeComponent({ type: shape.id, ...JSON.parse(JSON.stringify(shape.sample)) as object })!;
}
export function newItem(field: FieldShape): Record<string, unknown> {
  return Object.fromEntries((field.fields ?? []).filter((item) => item.required && (item.type === 'line' || item.type === 'text')).map((item) => [item.key, '']));
}

// ---- As text

const TEXTS = new Set<FieldType>(['line', 'text', 'lines']);
/** Changes every piece of writing of a component and leaves the rest alone. */
export function mapTexts(data: ComponentData, change: (value: string) => string): ComponentData {
  const walk = (fields: readonly FieldShape[], record: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(record).map(([key, value]) => {
    const field = fields.find((item) => item.key === key);
    if (!field) return [key, value];
    if (TEXTS.has(field.type)) return [key, Array.isArray(value) ? value.map((item) => change(String(item))) : change(String(value))];
    if (field.type === 'list') return [key, (value as Record<string, unknown>[]).map((item) => walk(field.fields!, item))];
    if (field.type === 'group') return [key, walk(field.fields!, value as Record<string, unknown>)];
    if (field.type === 'tree') {
      const pieces = (items: Piece[]): Piece[] => items.map((item) => ({ ...item, ...(item.text === undefined ? {} : { text: change(item.text) }), ...(item.children ? { children: pieces(item.children) } : {}) }));
      return [key, pieces(value as Piece[])];
    }
    return [key, value];
  }));
  return { ...walk(componentShape(data.type)?.fields ?? [], data), type: data.type };
}
/** All the writing of a component, to search in it. */
export function componentText(data: ComponentData): string {
  const found: string[] = [];
  mapTexts(data, (value) => { if (value.trim()) found.push(value); return value; });
  return found.join('\n').replace(/\[\[([^[\]|]+)[^[\]]*\]\]/g, '$1');
}

/** Text without the marks of Markdown. */
export function plainLine(value: string): string {
  return value.replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1').replace(/(\*\*|~~|==|\+\+|`)(.+?)\1/g, '$2').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1$2');
}
