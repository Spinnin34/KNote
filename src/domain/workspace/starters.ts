import { withoutCalendarType, type NewPageKind } from './calendar-pages';
import { DEFAULT_DATABASE_PROPERTIES } from '@/domain/workspace/constants';
import { makeId } from '@/domain/workspace/ids';
import type { BoardStatus, DatabaseProperty, DatabaseViewState, PageEntry, TodayTask, WorkspacePage } from '@/domain/workspace/types';

export type StarterId = 'personal' | 'estudios' | 'proyecto' | 'viaje';
export interface Starter { id: StarterId; label: string; hint: string; description: string; cover: string }
export interface StarterContent {
  pages: WorkspacePage[];
  todayTasks: TodayTask[];
  databaseViewStates: Record<string, DatabaseViewState>;
  /** The page to open first, the one that carries the cover. */
  mainId: string;
}

export const STARTERS: readonly Starter[] = [
  { id: 'personal', label: 'Mi día a día', hint: 'Semana, agenda y lecturas', description: 'Un sitio para la semana, las citas y lo que quieres leer o recordar.', cover: '/plantillas/personal.webp' },
  { id: 'estudios', label: 'Estudios', hint: 'Apuntes, entregas y exámenes', description: 'Apuntes listos para repasar, con las entregas y los exámenes a la vista.', cover: '/plantillas/estudios.webp' },
  { id: 'proyecto', label: 'Proyecto', hint: 'Plan, tablero y presupuesto', description: 'El ejemplo es un festival de cortos: del plan inicial a la noche del estreno.', cover: '/plantillas/proyecto.webp' },
  { id: 'viaje', label: 'Viaje', hint: 'Itinerario, gastos y maleta', description: 'Diez días en Japón ya planteados. Cambia el destino y quédate con la estructura.', cover: '/plantillas/viaje.webp' },
];

type Extras = Partial<Pick<WorkspacePage, 'icon' | 'content' | 'entries' | 'fields' | 'favorite'>> & { view?: 'board' | 'table'; show?: DatabaseProperty[] };

/** Pages made from a template get ids of their own, so the same one can be added twice. */
class Draft {
  readonly pages: WorkspacePage[] = [];
  readonly todayTasks: TodayTask[] = [];
  readonly databaseViewStates: Record<string, DatabaseViewState> = {};
  constructor(private readonly now: Date) {}

  /** A day counted from today, the way date fields store it. */
  day(offset: number): string {
    const date = this.at(offset);
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  }
  /** The same day, written for a sentence. */
  say(offset: number): string {
    return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long' }).format(this.at(offset));
  }
  private at(offset: number): Date {
    return new Date(this.now.getFullYear(), this.now.getMonth(), this.now.getDate() + offset, 12);
  }

  page(type: NewPageKind, title: string, parentId: string | null, { view, show, ...extras }: Extras = {}): string {
    const id = 'page-' + makeId();
    // Creation order is the order of the sidebar; the first page of each set is also the most recent one.
    const position = this.pages.length;
    this.pages.push(withoutCalendarType({
      // Without one of their own, pages would all repeat the icon of their folder.
      ...(type === 'calendar' || type === 'code' ? { icon: type } : {}),
      id, title, type, parentId, content: '', favorite: false, entries: [],
      createdAt: this.now.getTime() + position, updatedAt: this.now.getTime() - position, ...extras,
    }) as WorkspacePage);
    if (view) {
      this.databaseViewStates[id] = { view, query: '', filter: 'Todas', sort: 'manual', properties: show ?? [...DEFAULT_DATABASE_PROPERTIES], collapsedEntryIds: [] };
    }
    return id;
  }
  today(group: string, ...titles: string[]): void {
    this.todayTasks.push(...titles.map((title) => ({ id: makeId(), title, done: false, group })));
  }
  finish(mainId: string): StarterContent {
    return { pages: this.pages, todayTasks: this.todayTasks, databaseViewStates: this.databaseViewStates, mainId };
  }
}

type EntryExtras = Omit<Partial<PageEntry>, 'id' | 'title' | 'subtasks'> & { steps?: [title: string, done: boolean][] };
function entry(title: string, status: BoardStatus = 'Por hacer', { steps, ...extras }: EntryExtras = {}): PageEntry {
  return {
    id: makeId(), title, status, done: status === 'Hecho', ...extras, ...(extras.tags ? { tag: extras.tags[0] } : {}),
    ...(steps ? { subtasks: steps.map(([name, done]) => ({ id: makeId(), title: name, status: done ? 'Hecho' as const : 'Por hacer' as const, done })) } : {}),
  };
}

function personal(draft: Draft): string {
  const root = draft.page('folder', 'Mi día a día', null, { icon: 'coffee' });
  const main = draft.page('doc', 'Mi semana', root, {
    favorite: true, icon: 'sun',
    content: `Empieza la semana con tres cosas, no con treinta. El resto puede esperar.

## Lo importante
- [ ] Pedir cita para la revisión médica
- [ ] Terminar el primer capítulo del curso
- [ ] Cenar con la familia el sábado

:::columns 2
### Para después
- Cambiar la bombilla del pasillo
- Buscar regalo para Marta
- Ordenar las fotos del verano
:::column
### Menú
- Lunes: lentejas
- Miércoles: pasta con verduras
- Viernes: pizza casera
:::

## Al terminar la semana
> ¿Qué ha salido bien? ¿Qué quitarías la próxima vez?`,
  });
  draft.page('calendar', 'Agenda', root, {
    content: 'Citas, cumpleaños y planes. Pulsa un día para añadir algo.',
    entries: [
      entry('Dentista a las 10:30', 'Por hacer', { due: draft.day(1), tags: ['Salud'] }),
      entry('Cumpleaños de Marta', 'Por hacer', { due: draft.day(4), tags: ['Familia'] }),
      entry('Renovar el abono de transporte', 'Por hacer', { due: draft.day(7), tags: ['Casa'] }),
      entry('Concierto en el centro', 'Por hacer', { due: draft.day(11), tags: ['Ocio'] }),
    ],
  });
  draft.page('tasks', 'Rutinas', root, {
    icon: 'checklist', content: 'Cosas pequeñas que se notan cuando se repiten.',
    entries: [entry('Leer veinte páginas'), entry('Caminar media hora'), entry('Dejar el móvil fuera del dormitorio'), entry('Preparar la comida del día siguiente')],
  });
  draft.page('database', 'Lecturas', root, {
    icon: 'book', view: 'table', show: ['status', 'tags'], fields: [{ id: 'field-autoria', name: 'Autoría', type: 'text' }, { id: 'field-prestado', name: 'De la biblioteca', type: 'checkbox' }],
    content: 'Lo que estás leyendo y lo que viene después.',
    entries: [
      entry('La psicología de los objetos cotidianos', 'En curso', { tags: ['Diseño'], fields: { 'field-autoria': 'Donald A. Norman', 'field-prestado': false } }),
      entry('El infinito en un junco', 'Por hacer', { tags: ['Ensayo'], fields: { 'field-autoria': 'Irene Vallejo', 'field-prestado': true } }),
      entry('Nada', 'Hecho', { tags: ['Novela'], fields: { 'field-autoria': 'Carmen Laforet', 'field-prestado': false } }),
    ],
  });
  draft.today('Mi día a día', 'Elegir las tres cosas de la semana', 'Preparar la bolsa para mañana');
  return main;
}

function estudios(draft: Draft): string {
  const root = draft.page('folder', 'Estudios', null, { icon: 'award' });
  const main = draft.page('doc', 'Apuntes: el sistema solar', root, {
    favorite: true, icon: 'atom',
    content: `Una hoja por tema: a un lado las preguntas, al otro las respuestas. Tapa la derecha para repasar.

:::columns 2
### Preguntas
¿Qué separa los planetas rocosos de los gaseosos?

¿Por qué hay estaciones?

¿Por qué la Luna se ve roja en un eclipse?
:::column
### Respuestas
El cinturón de asteroides, entre Marte y Júpiter.

Por la inclinación del eje de la Tierra, no por la distancia al Sol.

La atmósfera desvía hacia ella la luz rojiza del Sol.
:::

## Ideas clave
- La Tierra tarda **365,25 días** en dar una vuelta al Sol.
- Su eje está inclinado **23,4 grados**.
- La luz del Sol tarda unos **8 minutos** en llegar.

## Resumen con tus palabras
> Escribe tres frases como si se lo contaras a alguien que no ha ido a clase.

## Antes del examen
- [x] Leer el tema completo
- [ ] Contestar las preguntas sin mirar
- [ ] Hacer dos ejercicios de años anteriores`,
  });
  draft.page('board', 'Entregas', root, {
    icon: 'clipboard', view: 'board', content: 'Mueve cada trabajo según avance.',
    entries: [
      entry('Comentario de texto', 'Por hacer', { due: draft.day(9), tags: ['Lengua'], priority: 'Media' }),
      entry('Problemas del tema 4', 'Por hacer', { due: draft.day(6), tags: ['Matemáticas'], priority: 'Alta' }),
      entry('Maqueta del sistema solar', 'En curso', { due: draft.day(3), tags: ['Física'], priority: 'Alta', steps: [['Calcular las escalas', true], ['Comprar los materiales', true], ['Montar la base', false]] }),
      entry('Presentación de la Ilustración', 'Hecho', { due: draft.day(-2), tags: ['Historia'], priority: 'Media' }),
    ],
  });
  draft.page('calendar', 'Exámenes', root, {
    content: 'Las fechas que no se pueden mover.',
    entries: [
      entry('Examen de Física', 'Por hacer', { due: draft.day(8), tags: ['Física'] }),
      entry('Examen de Matemáticas', 'Por hacer', { due: draft.day(13), tags: ['Matemáticas'] }),
      entry('Recuperación de Historia', 'Por hacer', { due: draft.day(20), tags: ['Historia'] }),
    ],
  });
  draft.page('code', 'Calcular la nota media', root, {
    content: `# Cambia las notas y el peso de cada parte.
partes = {
    "Examen": (7.5, 0.6),
    "Trabajos": (8.0, 0.3),
    "Participación": (9.0, 0.1),
}

media = sum(nota * peso for nota, peso in partes.values())

for nombre, (nota, peso) in partes.items():
    print(f"{nombre}: {nota} ({peso:.0%})")
print(f"Nota final: {media:.2f}")`,
  });
  draft.today('Estudios', 'Repasar las preguntas del sistema solar', 'Empezar los problemas del tema 4');
  return main;
}

function proyecto(draft: Draft): string {
  const root = draft.page('folder', 'Festival de cortos', null, { icon: 'video' });
  const main = draft.page('doc', 'Plan del proyecto', root, {
    favorite: true, icon: 'target',
    content: `Una noche, una sala y doce cortos. El estreno es el **${draft.say(45)}**.

## Qué queremos conseguir
- Llenar la sala: 180 butacas.
- Dar a conocer a quienes empiezan.
- Repetir el año que viene con más tiempo.

:::columns 3
### Sala
Reservada hasta las 23:00, con técnico de sonido.
:::column
### Programa
Doce cortos de menos de diez minutos y un descanso.
:::column
### Difusión
Cartel, redes y las escuelas de cine de la ciudad.
:::

## Decisiones tomadas
- La entrada cuesta 6 €.
- El público vota el premio final.

## Última reunión
> Primero cerrar los cortos; el cartel sale en cuanto haya programa.

- [x] Reservar la sala
- [ ] Confirmar a los doce directores
- [ ] Enviar el cartel a imprenta`,
  });
  draft.page('board', 'Preparativos', root, {
    icon: 'board', view: 'board', content: 'Todo lo que falta antes de la primera sesión.',
    entries: [
      entry('Encargar el cartel', 'Por hacer', { due: draft.day(12), tags: ['Diseño'], priority: 'Alta' }),
      entry('Vender las entradas', 'Por hacer', { due: draft.day(30), tags: ['Público'], priority: 'Media' }),
      entry('Cerrar los doce cortos', 'En curso', { due: draft.day(5), tags: ['Programa'], priority: 'Urgente', steps: [['Ver los 48 recibidos', true], ['Elegir los finalistas', true], ['Avisar a los directores', false]] }),
      entry('Probar el proyector', 'En curso', { due: draft.day(18), tags: ['Sala'], priority: 'Media' }),
      entry('Reservar la sala', 'Hecho', { due: draft.day(-6), tags: ['Sala'], priority: 'Alta' }),
    ],
  });
  draft.page('database', 'Presupuesto', root, {
    icon: 'wallet', view: 'table', show: ['status', 'tags'], fields: [{ id: 'field-importe', name: 'Importe (€)', type: 'number' }, { id: 'field-pagado', name: 'Pagado', type: 'checkbox' }],
    content: 'Lo previsto y lo que ya está pagado.',
    entries: [
      entry('Alquiler de la sala', 'Hecho', { tags: ['Sala'], fields: { 'field-importe': '640', 'field-pagado': true } }),
      entry('Equipo de sonido', 'En curso', { tags: ['Sala'], fields: { 'field-importe': '350', 'field-pagado': false } }),
      entry('Diseño e impresión del cartel', 'Por hacer', { tags: ['Diseño'], fields: { 'field-importe': '280', 'field-pagado': false } }),
      entry('Premio del público', 'Por hacer', { tags: ['Programa'], fields: { 'field-importe': '300', 'field-pagado': false } }),
    ],
  });
  draft.page('calendar', 'Fechas clave', root, {
    content: 'Del cierre del programa al estreno.',
    entries: [
      entry('Se cierra el programa', 'Por hacer', { due: draft.day(5), tags: ['Programa'] }),
      entry('Cartel en imprenta', 'Por hacer', { due: draft.day(14), tags: ['Diseño'] }),
      entry('Prueba de sala', 'Por hacer', { due: draft.day(43), tags: ['Sala'] }),
      entry('Noche del estreno', 'Por hacer', { due: draft.day(45), tags: ['Festival'] }),
    ],
  });
  draft.today('Festival de cortos', 'Avisar a los directores elegidos', 'Pedir presupuesto del cartel');
  return main;
}

function viaje(draft: Draft): string {
  const start = 60;
  const root = draft.page('folder', 'Viaje a Japón', null, { icon: 'plane' });
  const main = draft.page('doc', 'Itinerario', root, {
    favorite: true, icon: 'map',
    content: `Diez días para perderse sin prisa. Salida el **${draft.say(start)}** y vuelta el **${draft.say(start + 9)}**.

## Tokio, días 1 a 4
- Shibuya y Harajuku a pie
- Mercado de Tsukiji a primera hora
- teamLab, con entrada reservada

## Hakone, día 5
- Noche en un ryokan con aguas termales
- Si está despejado, vistas al monte Fuji

## Kioto, días 6 a 9
- Fushimi Inari antes de las ocho
- Bosque de bambú de Arashiyama
- Una tarde sin plan en Gion

## Vuelta, día 10
- Tren a Osaka y vuelo de tarde

:::toggle Papeles que conviene tener a mano
- Pasaporte en vigor
- Seguro de viaje
- Reservas de hoteles y trenes
:::

> Deja libre al menos una tarde de cada tres.`,
  });
  draft.page('board', 'Preparativos', root, {
    icon: 'board', view: 'board', content: 'Todo lo que falta antes de despegar.',
    entries: [
      entry('Reservar el tren bala', 'Por hacer', { due: draft.day(30), tags: ['Transporte'], priority: 'Alta' }),
      entry('Elegir ryokan en Hakone', 'Por hacer', { due: draft.day(12), tags: ['Hotel'], priority: 'Media' }),
      entry('Entradas para teamLab', 'En curso', { due: draft.day(8), tags: ['Tokio'], priority: 'Media' }),
      entry('Ruta por Kioto', 'En curso', { due: draft.day(20), tags: ['Kioto'], priority: 'Baja', steps: [['Marcar los templos', true], ['Agruparlos por barrio', false]] }),
      entry('Comprar los vuelos', 'Hecho', { due: draft.day(-9), tags: ['Transporte'], priority: 'Alta' }),
      entry('Seguro de viaje', 'Hecho', { due: draft.day(-3), tags: ['Papeles'], priority: 'Alta' }),
    ],
  });
  draft.page('database', 'Presupuesto', root, {
    icon: 'wallet', view: 'table', show: ['status', 'tags'], fields: [{ id: 'field-importe', name: 'Importe (€)', type: 'number' }],
    content: 'Previsto por persona. Cambia los importes por los tuyos.',
    entries: [
      entry('Vuelos', 'Hecho', { tags: ['Transporte'], fields: { 'field-importe': '640' } }),
      entry('Hoteles', 'En curso', { tags: ['Alojamiento'], fields: { 'field-importe': '720' } }),
      entry('Trenes', 'Por hacer', { tags: ['Transporte'], fields: { 'field-importe': '290' } }),
      entry('Comida', 'Por hacer', { tags: ['Día a día'], fields: { 'field-importe': '350' } }),
    ],
  });
  draft.page('tasks', 'Maleta', root, {
    icon: 'package', content: 'Lo justo para que quepa la vuelta.',
    entries: [entry('Pasaporte', 'Hecho'), entry('Adaptador de enchufe', 'Hecho'), entry('Cámara y cargador'), entry('Zapatillas cómodas'), entry('Paraguas plegable')],
  });
  draft.page('calendar', 'Calendario', root, {
    entries: [
      entry('Vuelo a Tokio', 'Por hacer', { due: draft.day(start), tags: ['Transporte'] }),
      entry('Noche en Hakone', 'Por hacer', { due: draft.day(start + 4), tags: ['Hotel'] }),
      entry('Tren a Kioto', 'Por hacer', { due: draft.day(start + 5), tags: ['Transporte'] }),
      entry('Vuelo de vuelta', 'Por hacer', { due: draft.day(start + 9), tags: ['Transporte'] }),
    ],
  });
  draft.page('code', 'Repartir los gastos', root, {
    content: `# Quién ha pagado cada cosa. Cambia los nombres y los importes.
gastos = {"Lucía": 640, "Marcos": 410, "Inés": 290}

media = sum(gastos.values()) / len(gastos)
print(f"Cada persona pone {media:.2f} €")

for nombre, pagado in gastos.items():
    saldo = pagado - media
    accion = "recibe" if saldo > 0 else "debe"
    print(f"{nombre} {accion} {abs(saldo):.2f} €")`,
  });
  draft.today('Viaje a Japón', 'Comparar tres ryokan en Hakone', 'Comprar las entradas de teamLab');
  return main;
}

const BUILDERS: Record<StarterId, (draft: Draft) => string> = { personal, estudios, proyecto, viaje };

export function buildStarter(id: StarterId, now = new Date()): StarterContent {
  const draft = new Draft(now);
  return draft.finish(BUILDERS[id](draft));
}

const STARTER_STORAGE_KEY = 'knote.starter.v1';
/** Whether someone has already said how they want to start, on this device. */
export function readStarterDone(): boolean {
  try { return localStorage.getItem(STARTER_STORAGE_KEY) !== null; } catch { return false; }
}
export function saveStarterDone(): void {
  try { localStorage.setItem(STARTER_STORAGE_KEY, 'done'); } catch { /* It will be asked again, nothing is lost. */ }
}
