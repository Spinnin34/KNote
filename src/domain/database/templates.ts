import type { BoardStage, DatabaseField, DatabaseView, FieldOption, PageEntry, Tone, WorkspacePage } from '../workspace/types';
import { compileFormula } from './formula.js';
import { pageProperties } from './properties.js';
import { newView } from './views.js';

export const DATABASE_TEMPLATE_IDS = ['catalogo', 'gastos', 'clientes', 'proyecto', 'contenido', 'inventario', 'lecturas', 'suscripciones'] as const;
export type DatabaseTemplateId = typeof DATABASE_TEMPLATE_IDS[number];
export interface DatabaseTemplate { id: DatabaseTemplateId; name: string; description: string; icon: string }
export const DATABASE_TEMPLATES: readonly DatabaseTemplate[] = [
  { id: 'catalogo', name: 'Catálogo con precios', description: 'Productos con foto, precio, IVA y margen', icon: 'package' },
  { id: 'gastos', name: 'Gastos y presupuesto', description: 'Importes por categoría, con totales y gráfico', icon: 'wallet' },
  { id: 'clientes', name: 'Clientes y ventas', description: 'Cada oportunidad, su valor y en qué fase está', icon: 'users' },
  { id: 'proyecto', name: 'Proyecto por fases', description: 'Columnas propias, esfuerzo, límites y fechas', icon: 'target' },
  { id: 'contenido', name: 'Calendario de contenido', description: 'Publicaciones por canal, fase y fecha', icon: 'calendar' },
  { id: 'inventario', name: 'Inventario', description: 'Existencias, valor y aviso de lo que falta', icon: 'clipboard' },
  { id: 'lecturas', name: 'Libros, series y juegos', description: 'Tu colección, con portadas y valoración', icon: 'book' },
  { id: 'suscripciones', name: 'Suscripciones', description: 'Lo que pagas al mes, al año y cuándo se renueva', icon: 'coffee' },
];

type Content = Pick<WorkspacePage, 'fields' | 'views' | 'database' | 'entries' | 'tagOptions'>;
type Choices = Record<string, Tone>;
interface FieldPlan extends Omit<DatabaseField, 'id' | 'options'> { choices?: Choices }
type Cells = Record<string, string | number | boolean>;
interface RowPlan { title: string; stage?: string; status?: PageEntry['status']; priority?: PageEntry['priority']; due?: number; tags?: string[]; cells?: Cells }
interface ViewPlan extends Omit<Partial<DatabaseView>, 'measure' | 'summaries' | 'filters'> {
  type: DatabaseView['type']; only?: string[]; measure?: [string, 'sum' | 'average' | 'count']; summaries?: Record<string, 'sum' | 'average' | 'count' | 'min'>; where?: [string, DatabaseView['filters'][number]['operator'], string?][];
}
interface Plan { fields: Record<string, FieldPlan>; stages?: Omit<BoardStage, 'id'>[]; labels?: NonNullable<Content['database']>['labels']; rows: RowPlan[]; views: ViewPlan[] }

function plans(id: DatabaseTemplateId): Plan {
  const product: NonNullable<Plan['labels']> = { title: 'Producto' };
  switch (id) {
    case 'catalogo': return {
      labels: product,
      fields: {
        photo: { name: 'Foto', type: 'image' }, category: { name: 'Categoría', type: 'select', choices: { Café: 'brown', Té: 'green', Accesorios: 'blue' } },
        price: { name: 'Precio', type: 'currency', currency: 'EUR' }, cost: { name: 'Coste', type: 'currency', currency: 'EUR' }, tax: { name: 'IVA', type: 'percent' },
        final: { name: 'Precio con IVA', type: 'formula', format: 'currency', currency: 'EUR', formula: '{Precio} * (1 + {IVA})' }, margin: { name: 'Margen', type: 'formula', format: 'percent', decimals: 0, formula: '({Precio} - {Coste}) / {Precio}' },
        active: { name: 'A la venta', type: 'checkbox' },
      },
      rows: [
        { title: 'Café de Etiopía, 250 g', cells: { category: 'Café', price: 9.5, cost: 5.2, tax: 10, active: true } },
        { title: 'Té verde sencha, 100 g', cells: { category: 'Té', price: 7.9, cost: 3.4, tax: 10, active: true } },
        { title: 'Molinillo manual', cells: { category: 'Accesorios', price: 34, cost: 19.5, tax: 21, active: true } },
        { title: 'Taza de cerámica', cells: { category: 'Accesorios', price: 12, cost: 4.8, tax: 21, active: false } },
      ],
      views: [
        { type: 'gallery', name: 'Catálogo', cover: 'photo', only: ['category', 'price', 'final'] },
        { type: 'table', name: 'Precios', colorBy: 'category', only: ['photo', 'category', 'price', 'cost', 'tax', 'final', 'margin', 'active'], summaries: { price: 'average', margin: 'average' } },
        { type: 'board', name: 'Por categoría', groupBy: 'category', only: ['price', 'margin'] },
      ],
    };
    case 'gastos': return {
      labels: { title: 'Concepto', due: 'Fecha' },
      fields: {
        amount: { name: 'Importe', type: 'currency', currency: 'EUR' }, category: { name: 'Categoría', type: 'select', choices: { Casa: 'blue', Comida: 'green', Transporte: 'orange', Ocio: 'pink', Salud: 'teal' } },
        method: { name: 'Método', type: 'select', choices: { Tarjeta: 'purple', Efectivo: 'yellow', Transferencia: 'gray' } }, paid: { name: 'Pagado', type: 'checkbox' },
      },
      rows: [
        { title: 'Alquiler', due: -3, cells: { amount: 720, category: 'Casa', method: 'Transferencia', paid: true } },
        { title: 'Compra de la semana', due: -1, cells: { amount: 84.35, category: 'Comida', method: 'Tarjeta', paid: true } },
        { title: 'Abono de transporte', due: 2, cells: { amount: 40, category: 'Transporte', method: 'Tarjeta', paid: false } },
        { title: 'Cena con amigos', due: 4, cells: { amount: 32.5, category: 'Ocio', method: 'Efectivo', paid: false } },
      ],
      views: [
        { type: 'table', name: 'Gastos', sorts: [{ property: 'due', direction: 'desc' }], only: ['due', 'amount', 'category', 'method', 'paid'], summaries: { amount: 'sum' } },
        { type: 'chart', name: 'En qué se va', groupBy: 'category', measure: ['amount', 'sum'] },
        { type: 'table', name: 'Por pagar', only: ['due', 'amount', 'category'], where: [['paid', 'is', 'false']], summaries: { amount: 'sum' } },
      ],
    };
    case 'clientes': return {
      labels: { title: 'Cliente', status: 'Fase', due: 'Próximo contacto' },
      stages: [
        { name: 'Contacto', color: 'gray', status: 'Por hacer' }, { name: 'Propuesta', color: 'blue', status: 'En curso' }, { name: 'Negociación', color: 'purple', status: 'En curso' },
        { name: 'Ganado', color: 'green', status: 'Hecho' }, { name: 'Perdido', color: 'red', status: 'Hecho' },
      ],
      fields: {
        value: { name: 'Valor', type: 'currency', currency: 'EUR', decimals: 0 }, chance: { name: 'Probabilidad', type: 'percent' }, expected: { name: 'Previsión', type: 'formula', format: 'currency', currency: 'EUR', decimals: 0, formula: '{Valor} * {Probabilidad}' },
        email: { name: 'Correo', type: 'email' }, phone: { name: 'Teléfono', type: 'phone' },
      },
      rows: [
        { title: 'Panadería Lucía', stage: 'Contacto', due: 2, cells: { value: 900, chance: 20, email: 'hola@example.com' } },
        { title: 'Estudio Norte', stage: 'Propuesta', due: 1, cells: { value: 3200, chance: 50, email: 'estudio@example.com' } },
        { title: 'Hotel Mirador', stage: 'Negociación', due: 5, cells: { value: 7500, chance: 70, email: 'reservas@example.com' } },
        { title: 'Taller Rueda', stage: 'Ganado', cells: { value: 1400, chance: 100, email: 'taller@example.com' } },
      ],
      views: [
        { type: 'board', name: 'Ventas', groupBy: 'status', measure: ['value', 'sum'], only: ['value', 'chance', 'due'] },
        { type: 'table', name: 'Clientes', only: ['status', 'value', 'chance', 'expected', 'due', 'email', 'phone'], summaries: { value: 'sum', expected: 'sum' } },
        { type: 'chart', name: 'Previsión', groupBy: 'status', measure: ['expected', 'sum'] },
      ],
    };
    case 'proyecto': return {
      stages: [
        { name: 'Ideas', color: 'gray', status: 'Por hacer' }, { name: 'Por hacer', color: 'orange', status: 'Por hacer' }, { name: 'En curso', color: 'blue', status: 'En curso', limit: 3 },
        { name: 'En revisión', color: 'purple', status: 'En curso', limit: 2 }, { name: 'Hecho', color: 'green', status: 'Hecho' },
      ],
      fields: {
        area: { name: 'Área', type: 'select', choices: { Diseño: 'pink', Desarrollo: 'blue', Textos: 'yellow' } }, owner: { name: 'Responsable', type: 'text' },
        effort: { name: 'Horas', type: 'number' }, progress: { name: 'Avance', type: 'progress' },
      },
      rows: [
        { title: 'Modo sin conexión', stage: 'Ideas', cells: { area: 'Desarrollo' } },
        { title: 'Escribir la página de inicio', stage: 'Por hacer', priority: 'Media', due: 6, cells: { area: 'Textos', effort: 4 } },
        { title: 'Formulario de registro', stage: 'En curso', priority: 'Alta', due: 2, cells: { area: 'Desarrollo', effort: 12, progress: 60 } },
        { title: 'Iconos nuevos', stage: 'En revisión', due: 1, cells: { area: 'Diseño', effort: 6, progress: 90 } },
        { title: 'Elegir la paleta', stage: 'Hecho', cells: { area: 'Diseño', effort: 3, progress: 100 } },
      ],
      views: [
        { type: 'board', name: 'Fases', groupBy: 'status', colorBy: 'area', only: ['area', 'priority', 'due', 'progress'] },
        { type: 'table', name: 'Todo', groupBy: 'status', only: ['status', 'area', 'owner', 'priority', 'due', 'effort', 'progress'], summaries: { effort: 'sum' } },
        { type: 'calendar', name: 'Fechas', dateBy: 'due', colorBy: 'area' },
      ],
    };
    case 'contenido': return {
      labels: { title: 'Publicación', due: 'Fecha', status: 'Fase' },
      stages: [
        { name: 'Idea', color: 'gray', status: 'Por hacer' }, { name: 'Escribiendo', color: 'yellow', status: 'En curso' }, { name: 'Programado', color: 'blue', status: 'En curso' }, { name: 'Publicado', color: 'green', status: 'Hecho' },
      ],
      fields: { channel: { name: 'Canal', type: 'multiselect', choices: { Instagram: 'pink', YouTube: 'red', Blog: 'blue', Boletín: 'orange' } }, image: { name: 'Portada', type: 'image' }, link: { name: 'Enlace', type: 'url' } },
      rows: [
        { title: 'Cómo empezamos', stage: 'Publicado', due: -4, cells: { channel: 'Blog,Instagram' } },
        { title: 'Tres errores al planificar', stage: 'Programado', due: 2, cells: { channel: 'YouTube' } },
        { title: 'Novedades del mes', stage: 'Escribiendo', due: 5, cells: { channel: 'Boletín' } },
        { title: 'Entrevista a una clienta', stage: 'Idea', due: 11, cells: { channel: 'Blog' } },
      ],
      views: [
        { type: 'calendar', name: 'Calendario', dateBy: 'due', colorBy: 'status' },
        { type: 'board', name: 'Fases', groupBy: 'status', cover: 'image', only: ['channel', 'due'] },
        { type: 'table', name: 'Todo', only: ['status', 'due', 'channel', 'image', 'link'] },
      ],
    };
    case 'inventario': return {
      labels: { title: 'Artículo' },
      fields: {
        place: { name: 'Lugar', type: 'select', choices: { Almacén: 'blue', Tienda: 'green', Taller: 'orange' } }, stock: { name: 'Existencias', type: 'number' }, minimum: { name: 'Mínimo', type: 'number' },
        price: { name: 'Precio unidad', type: 'currency', currency: 'EUR' }, total: { name: 'Valor', type: 'formula', format: 'currency', currency: 'EUR', formula: '{Existencias} * {Precio unidad}' },
        notice: { name: 'Aviso', type: 'formula', formula: 'si({Existencias} < {Mínimo}; "Reponer"; "Bien")' },
      },
      rows: [
        { title: 'Cajas medianas', cells: { place: 'Almacén', stock: 120, minimum: 50, price: 0.45 } },
        { title: 'Cinta de embalar', cells: { place: 'Almacén', stock: 6, minimum: 10, price: 1.8 } },
        { title: 'Bolsas de papel', cells: { place: 'Tienda', stock: 300, minimum: 100, price: 0.12 } },
        { title: 'Tornillos M4', cells: { place: 'Taller', stock: 40, minimum: 80, price: 0.05 } },
      ],
      views: [
        { type: 'table', name: 'Inventario', colorBy: 'place', only: ['place', 'stock', 'minimum', 'notice', 'price', 'total'], summaries: { total: 'sum' } },
        { type: 'table', name: 'Reponer', only: ['place', 'stock', 'minimum'], where: [['notice', 'is', 'Reponer']] },
        { type: 'chart', name: 'Valor por lugar', groupBy: 'place', measure: ['total', 'sum'] },
      ],
    };
    case 'lecturas': return {
      labels: { title: 'Título' },
      stages: [{ name: 'Pendiente', color: 'gray', status: 'Por hacer' }, { name: 'Empezado', color: 'blue', status: 'En curso' }, { name: 'Terminado', color: 'green', status: 'Hecho' }],
      fields: { cover: { name: 'Portada', type: 'image' }, kind: { name: 'Tipo', type: 'select', choices: { Libro: 'brown', Serie: 'purple', Película: 'red', Juego: 'teal' } }, author: { name: 'Autoría', type: 'text' }, rating: { name: 'Valoración', type: 'rating' } },
      rows: [
        { title: 'El infinito en un junco', stage: 'Empezado', cells: { kind: 'Libro', author: 'Irene Vallejo' } },
        { title: 'Nada', stage: 'Terminado', cells: { kind: 'Libro', author: 'Carmen Laforet', rating: 5 } },
        { title: 'El espíritu de la colmena', stage: 'Pendiente', cells: { kind: 'Película', author: 'Víctor Erice' } },
      ],
      views: [
        { type: 'gallery', name: 'Colección', cover: 'cover', only: ['kind', 'author', 'rating'] },
        { type: 'board', name: 'Por estado', groupBy: 'status', only: ['kind', 'rating'] },
        { type: 'table', name: 'Tabla', sorts: [{ property: 'rating', direction: 'desc' }], only: ['status', 'kind', 'author', 'rating'], summaries: { rating: 'average' } },
      ],
    };
    default: return {
      labels: { title: 'Servicio', due: 'Se renueva' },
      fields: {
        price: { name: 'Precio', type: 'currency', currency: 'EUR' }, period: { name: 'Cada', type: 'select', choices: { Mes: 'blue', Año: 'purple' } },
        monthly: { name: 'Al mes', type: 'formula', format: 'currency', currency: 'EUR', formula: 'si({Cada} = "Año"; {Precio} / 12; {Precio})' }, yearly: { name: 'Al año', type: 'formula', format: 'currency', currency: 'EUR', formula: '{Al mes} * 12' },
        days: { name: 'Faltan (días)', type: 'formula', formula: 'dias({Se renueva}; hoy())' }, useful: { name: 'Lo uso', type: 'checkbox' },
      },
      rows: [
        { title: 'Música', due: 8, cells: { price: 10.99, period: 'Mes', useful: true } },
        { title: 'Almacenamiento en la nube', due: 21, cells: { price: 2.99, period: 'Mes', useful: true } },
        { title: 'Dominio web', due: 95, cells: { price: 14, period: 'Año', useful: true } },
        { title: 'Gimnasio', due: 3, cells: { price: 34.9, period: 'Mes', useful: false } },
      ],
      views: [
        { type: 'table', name: 'Suscripciones', sorts: [{ property: 'due', direction: 'asc' }], only: ['price', 'period', 'monthly', 'yearly', 'due', 'days', 'useful'], summaries: { monthly: 'sum', yearly: 'sum' } },
        { type: 'chart', name: 'Gasto anual', groupBy: 'title', measure: ['yearly', 'sum'] },
        { type: 'calendar', name: 'Renovaciones', dateBy: 'due' },
      ],
    };
  }
}

/** Everything a page made from a template holds. Ids are new each time, so the same one can be used twice. */
export function buildDatabaseTemplate(id: DatabaseTemplateId, makeId: () => string, options: { examples?: boolean; now?: Date } = {}): Content {
  const plan = plans(id);
  const now = options.now ?? new Date();
  const day = (offset: number) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12);
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  };
  const ids = new Map(Object.keys(plan.fields).map((key) => [key, 'field-' + makeId()]));
  const place = (key: string) => ids.get(key) ?? key;
  const stages = plan.stages?.map((stage): BoardStage => ({ ...stage, id: 'stage-' + makeId() }));
  const database = { ...(stages ? { stages } : {}), ...(plan.labels ? { labels: plan.labels } : {}) };
  const fields = Object.entries(plan.fields).map(([key, { choices, ...field }]): DatabaseField => ({
    ...field, id: place(key), ...(choices ? { options: Object.entries(choices).map(([name, color]): FieldOption => ({ id: 'option-' + makeId(), name, color })) } : {}),
  }));
  const properties = pageProperties({ fields, database });
  for (const field of fields) if (field.formula) field.formula = compileFormula(field.formula, properties);
  const page = { type: 'database', entries: [], fields, database } as unknown as WorkspacePage;
  const views = plan.views.map(({ type, name, only, measure, summaries, where, ...rest }): DatabaseView => ({
    ...newView(type, 'view-' + makeId(), page, name), ...rest,
    ...Object.fromEntries((['groupBy', 'colorBy', 'dateBy', 'cover'] as const).flatMap((key) => rest[key] ? [[key, place(rest[key]!)]] : [])),
    sorts: (rest.sorts ?? []).map((rule) => ({ ...rule, property: place(rule.property) })),
    ...(only ? { hidden: properties.map((property) => property.id).filter((property) => property !== 'title' && !only.map(place).includes(property)), columnOrder: ['title', ...only.map(place)] } : {}),
    ...(measure ? { measure: { property: place(measure[0]), kind: measure[1] } } : {}),
    ...(summaries ? { summaries: Object.fromEntries(Object.entries(summaries).map(([key, kind]) => [place(key), kind])) } : {}),
    ...(where ? { filters: where.map(([key, operator, value]) => ({ id: 'filter-' + makeId(), property: place(key), operator, ...(value === undefined ? {} : { value }) })) } : {}),
  }));
  const entries = options.examples === false ? [] : plan.rows.map((row): PageEntry => {
    const stage = stages?.find((item) => item.name === row.stage);
    const status = stage?.status ?? row.status ?? 'Por hacer';
    return {
      id: makeId(), title: row.title, status, done: status === 'Hecho', content: '', tags: row.tags ?? [], subtasks: [], ...(stage ? { stage: stage.id } : {}),
      ...(row.priority ? { priority: row.priority } : {}), ...(row.due === undefined ? {} : { due: day(row.due) }),
      fields: Object.fromEntries(Object.entries(row.cells ?? {}).map(([key, value]) => {
        const field = fields.find((item) => item.id === place(key))!;
        const stored = field.options ? String(value).split(',').map((name) => field.options!.find((option) => option.name === name)!.id).join(',') : typeof value === 'boolean' ? value : String(value);
        return [field.id, stored];
      })),
    };
  });
  return { fields, views, database, entries, tagOptions: [] };
}
