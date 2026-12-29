import type { BoardStage, ChartSettings, DatabaseField, DatabaseView, DatabaseViewType, FieldOption, Measure, WorkspacePage } from '../workspace/types';
import { compileFormula } from './formula.js';
import { walkTasks } from '../workspace/task-tree.js';
import { fold, pageProperties, pageStages } from './properties.js';
import { nextTone, setStages, stagesProblem } from './schema.js';
import { defaultViews, newView, unseenProperties } from './views.js';

/**
 * The parts any page of this kind is made of. Nothing here knows what the page is about: whoever builds it says which parts it has,
 * what their choices are called and which views it shows. The parts know each other, so a price and an amount bring their total.
 */
export const KIT_PIECE_IDS = ['estados', 'prioridad', 'fecha', 'responsable', 'categoria', 'etiquetas', 'foto', 'precio', 'coste', 'impuesto', 'cantidad', 'metricas', 'progreso', 'valoracion', 'contacto', 'enlace', 'notas'] as const;
export type KitPieceId = typeof KIT_PIECE_IDS[number];
export interface KitPiece { id: KitPieceId; name: string; description: string; icon: string; /** Asks for a list of names, and what to put when nobody says. */ asks?: { label: string; hint: string; start: string } }
export const KIT_PIECES: readonly KitPiece[] = [
  { id: 'estados', name: 'Estados', description: 'Las columnas del tablero', icon: 'board', asks: { label: 'Estados, en orden', hint: 'Separados por comas. El último es el terminado.', start: 'Por hacer, En curso, Hecho' } },
  { id: 'prioridad', name: 'Prioridad', description: 'Qué va antes', icon: 'flag', asks: { label: 'Prioridades', hint: 'De menos a más urgente.', start: 'Baja, Media, Alta, Urgente' } },
  { id: 'fecha', name: 'Fecha', description: 'Con su calendario', icon: 'calendar' },
  { id: 'responsable', name: 'Responsable', description: 'Quién se encarga', icon: 'person' },
  { id: 'categoria', name: 'Categoría', description: 'Para agrupar y dar color', icon: 'folder', asks: { label: 'Categorías', hint: 'Separadas por comas. Puedes añadir más después.', start: '' } },
  { id: 'etiquetas', name: 'Etiquetas', description: 'Varias por elemento', icon: 'tag' },
  { id: 'foto', name: 'Foto', description: 'Con su galería', icon: 'image' },
  { id: 'precio', name: 'Precio', description: 'Importe en euros', icon: 'wallet' },
  { id: 'coste', name: 'Coste', description: 'Con el precio, da el margen', icon: 'shopping' },
  { id: 'impuesto', name: 'IVA', description: 'Con el precio, da el final', icon: 'scale' },
  { id: 'cantidad', name: 'Cantidad', description: 'Con el precio, da el total', icon: 'package' },
  { id: 'metricas', name: 'Métricas', description: 'Cifras para comparar', icon: 'gauge', asks: { label: 'Métricas', hint: 'La unidad va entre paréntesis. Acaba en + si más es mejor, o en − si menos.', start: 'Puntuación (%) +, Tiempo (s) −' } },
  { id: 'progreso', name: 'Avance', description: 'De 0 a 100 %', icon: 'target' },
  { id: 'valoracion', name: 'Valoración', description: 'De una a cinco estrellas', icon: 'star' },
  { id: 'contacto', name: 'Contacto', description: 'Correo y teléfono', icon: 'mail' },
  { id: 'enlace', name: 'Enlace', description: 'Una dirección web', icon: 'link' },
  { id: 'notas', name: 'Notas', description: 'Un texto corto', icon: 'pencil' },
];
export const KIT_BASE_IDS = ['seguimiento', 'catalogo', 'registro', 'comparativa'] as const;
export type KitBaseId = typeof KIT_BASE_IDS[number];
export const KIT_BASES: readonly { id: KitBaseId; name: string; description: string; icon: string; pieces: readonly KitPieceId[] }[] = [
  { id: 'seguimiento', name: 'Seguimiento', description: 'Lo que avanza por fases', icon: 'tasks', pieces: ['estados', 'prioridad', 'fecha', 'responsable'] },
  { id: 'catalogo', name: 'Catálogo', description: 'Cosas con foto y precio', icon: 'package', pieces: ['foto', 'categoria', 'precio'] },
  { id: 'registro', name: 'Registro', description: 'Lo que pasa, con fecha e importe', icon: 'clipboard', pieces: ['fecha', 'categoria', 'precio'] },
  { id: 'comparativa', name: 'Comparativa', description: 'Resultados y benchmarks', icon: 'chart', pieces: ['categoria', 'metricas'] },
];
export interface Kit { pieces: readonly KitPieceId[]; /** What each entry is called, such as «Producto». */ item?: string; /** The names a piece asks for. */ choices?: Partial<Record<KitPieceId, readonly string[]>>; /** Kinds of view to leave out. */ without?: readonly DatabaseViewType[] }

export const splitNames = (text: string): string[] => [...new Map(text.split(/[,;\n]/).map((item) => item.trim()).filter(Boolean).map((item) => [fold(item), item])).values()];
/** «Latencia (ms) −» is a figure in milliseconds where less is better. */
export function readMetric(text: string): Pick<DatabaseField, 'name' | 'type' | 'unit' | 'better' | 'currency'> {
  const [, body, sign] = /^(.*?)\s*([+\-−–]?)$/u.exec(text.trim())!;
  const [, name, unit] = /^(.*?)\s*(?:\(([^()]*)\))?$/u.exec(body)!;
  const better = sign === '+' ? 'higher' as const : sign ? 'lower' as const : undefined;
  const currency = { '€': 'EUR', $: 'USD', '£': 'GBP' }[unit?.trim() ?? ''];
  return { name: (name || body).slice(0, 120), type: currency ? 'currency' : unit?.trim() === '%' ? 'percent' : 'number', ...(currency ? { currency } : unit?.trim() && unit.trim() !== '%' ? { unit: unit.trim().slice(0, 12) } : {}), ...(better ? { better } : {}) };
}
const namesOf = (kit: Kit, id: KitPieceId): readonly string[] => { const names = kit.choices?.[id]?.map((name) => name.trim()).filter(Boolean); return names?.length ? names : splitNames(KIT_PIECES.find((piece) => piece.id === id)!.asks!.start); };
function optionsOf(names: readonly string[], known: readonly FieldOption[], makeId: () => string): FieldOption[] {
  const options: FieldOption[] = [];
  for (const name of names) options.push(known.find((item) => fold(item.name) === fold(name)) ?? { id: 'option-' + makeId(), name: name.slice(0, 120), color: nextTone(options) });
  return options;
}
function stagesOf(names: readonly string[], page: WorkspacePage, makeId: () => string): BoardStage[] {
  const stages: BoardStage[] = [];
  names.forEach((name, index) => {
    const known = pageStages(page).find((stage) => fold(stage.name) === fold(name));
    stages.push({ id: known?.id ?? 'stage-' + makeId(), name: name.slice(0, 120), color: known?.color ?? nextTone(stages), status: index === names.length - 1 && index ? 'Hecho' : index ? 'En curso' : 'Por hacer' });
  });
  return stages;
}
export function kitProblem(kit: Kit): string | null {
  if (!kit.pieces.length) return 'Elige al menos una pieza.';
  return kit.pieces.includes('estados') && namesOf(kit, 'estados').length < 2 ? 'Hacen falta al menos dos estados: uno para lo pendiente y otro para lo terminado.' : null;
}

const BUILT_IN_PIECES: Partial<Record<KitPieceId, string>> = { estados: 'status', prioridad: 'priority', fecha: 'due', etiquetas: 'tags' };

/** Adds the pieces to the page and the views they call for. What the page already has stays as it is. Returns the views it added. */
export function applyKit(page: WorkspacePage, kit: Kit, makeId: () => string): DatabaseView[] {
  const has = (id: KitPieceId) => kit.pieces.includes(id);
  const blank = !page.views?.length && !page.fields?.length && !page.entries.length;
  if (!blank && !page.views?.length) page.views = defaultViews(page);
  const field = (plan: Omit<DatabaseField, 'id'>): string => {
    const known = page.fields?.find((item) => fold(item.name) === fold(plan.name));
    if (known) return known.id;
    const added = { id: 'field-' + makeId(), ...plan };
    page.fields = [...page.fields ?? [], added];
    return added.id;
  };
  const formula = (name: string, text: string, look: Partial<DatabaseField>) => field({ name, type: 'formula', ...look, formula: compileFormula(text, pageProperties(page)) });
  const euros = { type: 'currency', currency: 'EUR' } as const;

  // Statuses and priorities the page already made its own are left alone.
  if (has('estados') && (blank || (kit.choices?.estados && !page.database?.stages?.length))) {
    const stages = stagesOf(namesOf(kit, 'estados'), page, makeId);
    const same = stages.length === pageStages(page).length && stages.every((stage, index) => pageStages(page)[index].id === stage.id);
    if (!same && !stagesProblem(stages)) setStages(page, stages);
  }
  if (has('prioridad') && kit.choices?.prioridad && (blank || (!page.database?.priorities?.length && ![...walkTasks(page.entries)].some((entry) => entry.priority)))) {
    const names = namesOf(kit, 'prioridad');
    if (names.map(fold).join() !== 'baja,media,alta,urgente') page.database = { ...page.database, priorities: optionsOf(names, page.database?.priorities ?? [], makeId) };
  }
  if (kit.item?.trim()) page.database = { ...page.database, labels: { ...page.database?.labels, title: kit.item.trim().slice(0, 120) } };

  const photo = has('foto') ? field({ name: 'Foto', type: 'image' }) : undefined;
  const category = has('categoria') ? field({ name: 'Categoría', type: 'select', options: optionsOf(namesOf(kit, 'categoria'), [], makeId) }) : undefined;
  if (has('responsable')) field({ name: 'Responsable', type: 'text' });
  const metrics = has('metricas') ? namesOf(kit, 'metricas').map((text) => field(readMetric(text))) : [];
  const amount = has('cantidad') ? field({ name: 'Cantidad', type: 'number' }) : undefined;
  const price = has('precio') ? field({ name: 'Precio', ...euros }) : undefined;
  const cost = has('coste') ? field({ name: 'Coste', ...euros }) : undefined;
  if (has('impuesto')) field({ name: 'IVA', type: 'percent' });
  if (price && has('impuesto')) formula('Precio con IVA', '{Precio} * (1 + {IVA})', { format: 'currency', currency: 'EUR' });
  if (price && cost) formula('Margen', '({Precio} - {Coste}) / {Precio}', { format: 'percent', decimals: 0 });
  const total = price && amount ? formula('Total', '{Precio} * {Cantidad}', { format: 'currency', currency: 'EUR' }) : undefined;
  if (has('progreso')) field({ name: 'Avance', type: 'progress' });
  if (has('valoracion')) field({ name: 'Valoración', type: 'rating' });
  if (has('contacto')) { field({ name: 'Correo', type: 'email' }); field({ name: 'Teléfono', type: 'phone' }); }
  if (has('enlace')) field({ name: 'Enlace', type: 'url' });
  if (has('notas')) field({ name: 'Notas', type: 'text' });

  // Existing views only gain what is new; the ones that are added show the pieces and nothing else.
  const built = (Object.entries(BUILT_IN_PIECES) as [KitPieceId, string][]).map(([piece, id]) => ({ id, on: has(piece) }));
  if (!blank) { const shown = unseenProperties(page).filter((id) => built.some((item) => item.on && item.id === id)); for (const view of page.views!) if (shown.some((id) => view.hidden.includes(id))) view.hidden = view.hidden.filter((id) => !shown.includes(id)); }
  const hidden = blank ? ['content', ...built.filter((item) => !item.on).map((item) => item.id)] : unseenProperties(page);
  const views: DatabaseView[] = [];
  const add = (type: DatabaseViewType, name: string, settings: Partial<DatabaseView> = {}) => {
    if (kit.without?.includes(type) || page.views?.some((view) => fold(view.name) === fold(name)) || views.some((view) => fold(view.name) === fold(name))) return undefined;
    const view = { ...newView(type, 'view-' + makeId(), page, name), hidden: [...hidden], ...settings };
    views.push(view);
    return view;
  };
  const chart = (name: string, groupBy: string, measures: Measure[], settings: ChartSettings) => {
    const more = { ...settings, ...(measures.length > 1 ? { measures } : {}) };
    return add('chart', name, { groupBy, measure: measures[0], hidden: [], ...(Object.keys(more).length ? { chart: more } : {}) });
  };
  const table = () => { if (blank) add('table', 'Tabla', category ? { colorBy: category } : {}); };
  const board = () => { if (has('estados')) add('board', 'Tablero', { groupBy: 'status', ...(category ? { colorBy: category } : {}) }); };
  const gallery = () => { if (photo) add('gallery', 'Galería', { cover: photo }); };
  // The view that says most about the page goes first.
  const steps = has('estados') ? [board, table, gallery] : photo ? [gallery, table] : [table];
  for (const step of steps) step();
  if (!has('estados') && category) add('board', 'Por categoría', { groupBy: category });
  if (has('fecha')) add('calendar', 'Calendario', { dateBy: 'due', ...(category ? { colorBy: category } : has('estados') ? { colorBy: 'status' } : {}) });

  if (metrics.length) {
    const better = (id: string) => page.fields?.find((item) => item.id === id)?.better;
    const average = (property: string): Measure => ({ property, kind: 'average' });
    { const ranking = chart('Clasificación', 'title', [average(metrics[0])], { style: 'bars', order: 'best' }); if (ranking && category) ranking.colorBy = category; }
    if (metrics.length > 1) {
      chart('Todo a la vez', 'title', metrics.slice(0, 12).map(average), { style: 'matrix', order: 'best' });
      // Cost goes along and quality goes up, which is how this comparison is usually read.
      const y = metrics.find((id) => better(id) === 'higher') ?? metrics[0];
      const x = metrics.find((id) => id !== y && better(id) === 'lower') ?? metrics.find((id) => id !== y)!;
      add('chart', 'Una frente a otra', { hidden: [], ...(category ? { colorBy: category } : {}), chart: { style: 'scatter', x, y } });
    }
  }
  const money = total ?? price ?? cost;
  if (money && category) chart('Por categoría en cifras', category, [{ property: money, kind: 'sum' }], { style: 'bars' });
  if (money && has('fecha')) chart('Evolución', 'due', [{ property: money, kind: 'sum' }], { style: 'columns', period: 'month' });
  if (has('estados') && !metrics.length && !money) chart('Cómo va', 'status', [{ property: 'title', kind: 'count' }], { style: 'donut' });
  const charts = views.filter((view) => view.type === 'chart');
  if (charts.length > 1) {
    const summary = add('dashboard', 'Resumen', { hidden: [], panels: charts.map((view) => view.id) });
    // The dashboard already shows them: the tabs stay short.
    if (summary) for (const view of charts) view.tucked = true;
  }
  page.views = [...page.views ?? [], ...views];
  if (!page.views.length) page.views = [newView('table', 'view-' + makeId(), page)];
  return views;
}
