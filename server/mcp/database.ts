import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { hasFormulaCycle } from '../../src/domain/database/formula.js';
import { BUILT_IN_LABELS, CURRENCIES, FIELD_TYPES, findProperty, fold, pageProperties, pageStages, propertyChoices, TONES, type Property } from '../../src/domain/database/properties.js';
import { convertField, ensureOption, formulaText, nextTone, readFormula, removeField, setStages, stagesProblem } from '../../src/domain/database/schema.js';
import {
  defaultViews, FILTER_OPERATORS, groupEntries, matchesView, newView, operatorNeedsValue, operatorsFor, sortEntries, SUMMARY_KINDS, summariesFor, summarize, VIEW_TYPES,
} from '../../src/domain/database/views.js';
import { BOARD_STATUSES } from '../../src/domain/workspace/constants.js';
import { walkTasks } from '../../src/domain/workspace/task-tree.js';
import type {
  BoardStage, BoardStatus, DatabaseField, DatabaseProperty, DatabaseView, DatabaseViewState, FieldType, FilterOperator, FilterRule, PageEntry, SortRule, SummaryKind, Tone, WorkspacePage,
} from '../../src/domain/workspace/types.js';
import { ToolError } from './store.js';

// ---- What the tools accept. Everything is said by name: ids stay inside KNote.

const name = z.string().trim().min(1).max(120);
const property = z.string().trim().min(1).max(160);
const color = z.enum(TONES as [Tone, ...Tone[]]);
const kind = z.enum(SUMMARY_KINDS as [SummaryKind, ...SummaryKind[]]);
const option = z.union([name, z.strictObject({ name, color: color.optional() })]);
const fieldSettings = {
  options: z.array(option).max(200).optional().describe('select and multiselect: the complete list, in order'), currency: z.enum(CURRENCIES as [string, ...string[]]).optional().describe('currency, or a formula shown as one. Default EUR'),
  decimals: z.number().int().min(0).max(6).optional(), formula: z.string().max(1_000).optional().describe('With other properties in braces: {Precio} * (1 + {IVA}). See the tables topic of read_guide'),
  format: z.enum(['number', 'currency', 'percent']).optional().describe('How a formula is shown'),
};
const fieldType = z.enum(FIELD_TYPES as [FieldType, ...FieldType[]]);
export const fieldShape = z.strictObject({ name, type: fieldType, ...fieldSettings });
export const fieldChange = z.strictObject({ name: property, newName: name.optional(), type: fieldType.optional().describe('Converts the values that make sense in the new type'), ...fieldSettings, renameOptions: z.array(z.strictObject({ name, newName: name })).max(200).optional() });
export const columnShape = z.strictObject({
  name, formerName: name.optional().describe('To rename a column and keep its cards'), color: color.optional(), status: z.enum(BOARD_STATUSES as unknown as [BoardStatus, ...BoardStatus[]]).optional().describe('What being there means. Default: first Por hacer, last Hecho, the rest En curso'),
  limit: z.number().int().min(1).max(999).nullable().optional().describe('Warns when there are more cards'),
});
export const filterShape = z.strictObject({ property, operator: z.enum(FILTER_OPERATORS as [FilterOperator, ...FilterOperator[]]).default('is'), value: z.union([z.string().max(500), z.number(), z.boolean()]).optional() });
export const sortShape = z.strictObject({ property, direction: z.enum(['asc', 'desc']).default('asc') });
export const measureShape = z.strictObject({ property, kind });
const labelsShape = z.strictObject(Object.fromEntries(Object.keys(BUILT_IN_LABELS).map((id) => [id, name.nullable().optional()])) as Record<'title' | DatabaseProperty, z.ZodOptional<z.ZodNullable<z.ZodString>>>);
const viewSettings = {
  filters: z.array(filterShape).max(30).optional(), match: z.enum(['all', 'any']).optional(), sorts: z.array(sortShape).max(10).optional(),
  properties: z.array(property).max(200).optional().describe('What is shown, in order. The rest is hidden'),
  groupBy: property.nullable().optional().describe('Columns of a board, groups of a table, gallery or list, bars of a chart'), colorBy: property.nullable().optional().describe('Colours cards and rows with the colour of this value'),
  dateBy: property.nullable().optional().describe('calendar: which date'), cover: property.nullable().optional().describe('board and gallery: an image property, or content for the first image inside'), size: z.enum(['small', 'medium', 'large']).optional(),
  hideEmpty: z.boolean().optional().describe('Hide empty groups'), measure: measureShape.nullable().optional().describe('chart: what is added up. board: the total of each column'),
  summaries: z.record(z.string(), kind).optional().describe('table: totals at the foot, by property'),
};
export const viewShape = z.strictObject({ name, type: z.enum(VIEW_TYPES as [DatabaseView['type'], ...DatabaseView['type'][]]), ...viewSettings });
export const viewChange = z.strictObject({ name: property, newName: name.optional(), type: viewShape.shape.type.optional(), ...viewSettings });
export const labels = labelsShape.describe('Other names for the built-in properties, such as {"title": "Producto"}; null = the original');
type FieldInput = z.infer<typeof fieldShape>;
type FieldChange = z.infer<typeof fieldChange>;
type ViewInput = Omit<z.infer<typeof viewChange>, 'name' | 'newName'>;

// ---- Names

const ALIASES: Record<string, string> = { name: 'title', nombre: 'title', titulo: 'title', column: 'status', columna: 'status', estado: 'status', prioridad: 'priority', date: 'due', fecha: 'due', etiquetas: 'tags', tag: 'tags', descripcion: 'content', description: 'content' };
export function resolveProperty(page: WorkspacePage, wanted: string): Property {
  const all = pageProperties(page);
  const key = fold(wanted);
  const found = all.find((item) => item.id === wanted) ?? all.find((item) => item.field && fold(item.name) === key) ?? all.find((item) => fold(item.name) === key) ?? all.find((item) => item.id === ALIASES[key]);
  if (!found) throw new ToolError(`«${page.title}» no tiene la propiedad «${wanted}». Propiedades: ${all.map((item) => item.name).join(', ')}. Créala con update_database.`);
  return found;
}
function resolveChoice(page: WorkspacePage, owner: Property, wanted: string): string {
  const choices = propertyChoices(page, owner);
  const found = choices.find((item) => item.id === wanted) ?? choices.find((item) => fold(item.name) === fold(wanted));
  if (found) return found.id;
  // The meaning of a column also filters boards with columns of their own.
  if (owner.type === 'status' && BOARD_STATUSES.includes(wanted as BoardStatus)) return wanted;
  if (owner.type === 'tags') return wanted;
  throw new ToolError(`«${owner.name}» no tiene la opción «${wanted}». Opciones: ${choices.map((item) => item.name).join(', ') || 'ninguna'}.`);
}
export function resolveColumn(page: WorkspacePage, wanted: string): string {
  const stage = pageStages(page).find((item) => item.id === wanted || fold(item.name) === fold(wanted));
  if (!stage) throw new ToolError(`«${page.title}» no tiene la columna «${wanted}». Columnas: ${pageStages(page).map((item) => item.name).join(', ')}. Cámbialas con update_database.`);
  return stage.id;
}

// ---- Properties

function configure(field: DatabaseField, input: Omit<FieldChange, 'name' | 'newName' | 'type'>): void {
  const isChoice = field.type === 'select' || field.type === 'multiselect';
  if ((input.options || input.renameOptions) && !isChoice) throw new ToolError(`«${field.name}» es de tipo ${field.type}: solo select y multiselect tienen opciones.`);
  if (input.formula !== undefined && field.type !== 'formula') throw new ToolError(`«${field.name}» no es de tipo formula.`);
  if (isChoice) field.options ??= [];
  for (const { name: former, newName } of input.renameOptions ?? []) {
    const known = field.options!.find((item) => fold(item.name) === fold(former));
    if (!known) throw new ToolError(`«${field.name}» no tiene la opción «${former}».`);
    if (field.options!.some((item) => item !== known && fold(item.name) === fold(newName))) throw new ToolError(`«${field.name}» ya tiene la opción «${newName}».`);
    known.name = newName;
  }
  if (input.options) {
    const before = field.options!;
    const next: NonNullable<DatabaseField['options']> = [];
    for (const raw of input.options) {
      const wanted = typeof raw === 'string' ? { name: raw } : raw;
      if (next.some((item) => fold(item.name) === fold(wanted.name))) continue;
      const known = before.find((item) => fold(item.name) === fold(wanted.name));
      next.push({ id: known?.id ?? 'option-' + randomUUID(), name: wanted.name, color: ('color' in wanted ? wanted.color : undefined) ?? known?.color ?? nextTone([...before, ...next]) });
    }
    field.options = next;
  }
  if (input.currency && ['currency', 'formula'].includes(field.type)) field.currency = input.currency;
  if (field.type === 'currency') field.currency ??= 'EUR';
  if (input.decimals !== undefined) field.decimals = input.decimals;
  if (input.format && field.type === 'formula') field.format = input.format;
}
function writeFormula(page: WorkspacePage, field: DatabaseField, text: string): void {
  let compiled: string;
  try { compiled = readFormula(page, text); } catch (error) { throw new ToolError(`Fórmula de «${field.name}»: ${error instanceof Error ? error.message : 'no se entiende.'}`); }
  if (hasFormulaCycle(field.id, compiled, page.fields ?? [])) throw new ToolError(`La fórmula de «${field.name}» depende de sí misma.`);
  field.formula = compiled;
}
export function addFields(page: WorkspacePage, inputs: readonly FieldInput[]): void {
  const added = inputs.map((input) => {
    if (page.fields?.some((field) => fold(field.name) === fold(input.name))) throw new ToolError(`Ya existe la propiedad «${input.name}».`);
    const field: DatabaseField = { id: 'field-' + randomUUID(), name: input.name, type: input.type };
    configure(field, input);
    page.fields = [...page.fields ?? [], field];
    return { field, input };
  });
  // Written at the end, so that they can use each other whatever the order.
  for (const { field, input } of added) {
    if (field.type !== 'formula') continue;
    if (!input.formula) throw new ToolError(`A «${field.name}» le falta «formula».`);
    writeFormula(page, field, input.formula);
  }
}
export function findField(page: WorkspacePage, wanted: string): DatabaseField {
  const found = page.fields?.find((item) => item.id === wanted) ?? page.fields?.find((item) => fold(item.name) === fold(wanted));
  if (!found) throw new ToolError(`«${page.title}» no tiene la propiedad «${wanted}». Propiedades: ${page.fields?.map((item) => item.name).join(', ') || 'ninguna'}. Créala con update_database.`);
  return found;
}
export function changeFields(page: WorkspacePage, inputs: readonly FieldChange[]): void {
  const formulas: [DatabaseField, string][] = [];
  for (const { name: wanted, newName, type, formula, ...settings } of inputs) {
    const field = findField(page, wanted);
    if (newName) {
      if (page.fields!.some((item) => item !== field && fold(item.name) === fold(newName))) throw new ToolError(`Ya existe la propiedad «${newName}».`);
      field.name = newName;
    }
    if (type && type !== field.type) {
      convertField(page, field, type, randomUUID);
      if (type === 'formula' && !formula) throw new ToolError(`A «${field.name}» le falta «formula».`);
    }
    configure(field, { ...settings, ...(formula === undefined ? {} : { formula }) });
    if (formula !== undefined) formulas.push([field, formula]);
  }
  for (const [field, text] of formulas) writeFormula(page, field, text);
}
export function deleteFields(page: WorkspacePage, names: readonly string[]): void {
  for (const wanted of names) {
    const field = findField(page, wanted);
    const user = page.fields!.find((item) => item !== field && item.formula?.includes(`{${field.id}}`) && !names.some((other) => fold(other) === fold(item.name)));
    if (user) throw new ToolError(`La fórmula de «${user.name}» usa «${field.name}». Cámbiala o elimínala también.`);
    removeField(page, field.id);
  }
}

export function setColumns(page: WorkspacePage, inputs: readonly z.infer<typeof columnShape>[]): void {
  const before = pageStages(page);
  const used = new Set<string>();
  const stages: BoardStage[] = [];
  inputs.forEach((input, index) => {
    const former = before.find((stage) => fold(stage.name) === fold(input.formerName ?? input.name) && !used.has(stage.id));
    if (input.formerName && !former) throw new ToolError(`No hay ninguna columna «${input.formerName}».`);
    if (former) used.add(former.id);
    const limit = input.limit === undefined ? former?.limit : input.limit;
    stages.push({
      id: former?.id ?? 'stage-' + randomUUID(), name: input.name, color: input.color ?? former?.color ?? nextTone(stages),
      status: input.status ?? former?.status ?? (index === 0 ? 'Por hacer' : index === inputs.length - 1 ? 'Hecho' : 'En curso'), ...(limit ? { limit } : {}),
    });
  });
  const problem = stagesProblem(stages);
  if (problem) throw new ToolError(problem);
  setStages(page, stages);
}
export function setLabels(page: WorkspacePage, input: z.infer<typeof labels>): void {
  const next = { ...page.database?.labels };
  for (const [id, label] of Object.entries(input) as ['title' | DatabaseProperty, string | null | undefined][]) { if (label) next[id] = label; else if (label === null) delete next[id]; }
  page.database = { ...page.database, labels: next };
}
export function setTagColors(page: WorkspacePage, colors: Record<string, Tone>): void {
  const known = new Map((page.database?.tagColors ?? []).map((item) => [item.name, item.color]));
  for (const [tag, value] of Object.entries(colors)) known.set(tag, value);
  page.database = { ...page.database, tagColors: [...known].map(([tag, value]) => ({ name: tag, color: value })) };
  page.tagOptions = [...new Set([...page.tagOptions ?? [], ...Object.keys(colors)])];
}

// ---- Views

export function readFilters(page: WorkspacePage, inputs: readonly z.infer<typeof filterShape>[]): FilterRule[] {
  return inputs.map(({ property: wanted, operator, value }) => {
    const target = resolveProperty(page, wanted);
    // «is» on several choices and «contains» on one mean the same to whoever asks.
    const real: FilterOperator = target.kind === 'choices' ? operator === 'is' ? 'contains' : operator === 'is_not' ? 'not_contains' : operator
      : target.kind === 'choice' ? operator === 'contains' ? 'is' : operator === 'not_contains' ? 'is_not' : operator : operator;
    if (!operatorsFor(target.kind).includes(real)) throw new ToolError(`«${target.name}» no admite «${operator}». Admite: ${operatorsFor(target.kind).join(', ')}.`);
    if (!operatorNeedsValue(real)) return { id: 'filter-' + randomUUID(), property: target.id, operator: real };
    if (value === undefined || value === '') throw new ToolError(`Al filtro de «${target.name}» le falta «value».`);
    let text = String(value);
    if (target.kind === 'number' && !Number.isFinite(Number(text))) throw new ToolError(`«${target.name}» es un número y «${text}» no lo es.`);
    if (target.kind === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new ToolError(`«${target.name}» es una fecha: escríbela como AAAA-MM-DD, o usa today, this_week, this_month, next_7_days o past.`);
    if (target.kind === 'checkbox' && !['true', 'false'].includes(text)) throw new ToolError(`«${target.name}» es una casilla: usa true o false.`);
    if (target.kind === 'choice' || target.kind === 'choices') text = resolveChoice(page, target, text);
    return { id: 'filter-' + randomUUID(), property: target.id, operator: real, value: text };
  });
}
export const readSorts = (page: WorkspacePage, inputs: readonly z.infer<typeof sortShape>[]): SortRule[] => inputs.map((rule) => ({ property: resolveProperty(page, rule.property).id, direction: rule.direction }));
export function readMeasure(page: WorkspacePage, input: z.infer<typeof measureShape>) {
  const target = resolveProperty(page, input.property);
  if (input.kind !== 'count' && !summariesFor(target).includes(input.kind)) throw new ToolError(`«${target.name}» no admite ${input.kind}. Admite: ${summariesFor(target).join(', ')}.`);
  return { property: target.id, kind: input.kind };
}
function shapeView(page: WorkspacePage, view: DatabaseView, input: ViewInput): void {
  if (input.type && input.type !== view.type) { const fresh = newView(input.type, view.id, page, view.name); Object.assign(view, { ...fresh, ...view, type: input.type }); }
  if (input.filters) view.filters = readFilters(page, input.filters);
  if (input.match) view.match = input.match;
  if (input.sorts) view.sorts = readSorts(page, input.sorts);
  if (input.properties) {
    const shown = input.properties.map((wanted) => resolveProperty(page, wanted).id);
    view.hidden = pageProperties(page).map((item) => item.id).filter((id) => id !== 'title' && !shown.includes(id));
    view.columnOrder = ['title', ...shown.filter((id) => id !== 'title')];
  }
  for (const key of ['groupBy', 'colorBy', 'dateBy', 'cover'] as const) {
    const wanted = input[key];
    if (wanted === undefined) continue;
    if (wanted === null) { delete view[key]; continue; }
    const target = resolveProperty(page, wanted);
    if (key === 'dateBy' && target.kind !== 'date') throw new ToolError(`«${target.name}» no es una fecha.`);
    if (key === 'cover' && target.kind !== 'image' && target.type !== 'content') throw new ToolError(`«${target.name}» no es una imagen.`);
    if (key === 'colorBy' && !['choice', 'choices', 'checkbox'].includes(target.kind)) throw new ToolError(`«${target.name}» no tiene colores: usa una selección, las etiquetas, la prioridad o la columna.`);
    view[key] = target.id;
  }
  if (view.type === 'board' && !view.groupBy) view.groupBy = 'status';
  if (input.size) view.size = input.size;
  if (input.hideEmpty !== undefined) { if (input.hideEmpty) view.hideEmpty = true; else delete view.hideEmpty; }
  if (input.measure === null) delete view.measure; else if (input.measure) view.measure = readMeasure(page, input.measure);
  if (input.summaries) view.summaries = Object.fromEntries(Object.entries(input.summaries).map(([wanted, value]) => { const measure = readMeasure(page, { property: wanted, kind: value }); return [measure.property, measure.kind]; }));
}
export function findView(page: WorkspacePage, wanted: string, state?: DatabaseViewState | null): DatabaseView {
  const views = page.views?.length ? page.views : defaultViews(page, state);
  const found = views.find((view) => view.id === wanted) ?? views.find((view) => fold(view.name) === fold(wanted));
  if (!found) throw new ToolError(`«${page.title}» no tiene la vista «${wanted}». Vistas: ${views.map((view) => view.name).join(', ')}.`);
  return found;
}
/** From the first change on, the views are part of the page, starting with those it already showed. */
function ownViews(page: WorkspacePage, state?: DatabaseViewState | null): DatabaseView[] {
  if (!page.views?.length) page.views = defaultViews(page, state).map((view) => ({ ...view, filters: [...view.filters], sorts: [...view.sorts], hidden: [...view.hidden] }));
  return page.views;
}
export function addView(page: WorkspacePage, { name: label, type, ...settings }: z.infer<typeof viewShape>, state?: DatabaseViewState | null, only = false): DatabaseView {
  if (only) page.views ??= []; else ownViews(page, state);
  if (page.views!.some((view) => fold(view.name) === fold(label))) throw new ToolError(`Ya hay una vista «${label}». Cámbiala con updateViews.`);
  if (page.views!.length >= 50) throw new ToolError('Una página admite hasta 50 vistas.');
  const view = newView(type, 'view-' + randomUUID(), page, label);
  shapeView(page, view, settings);
  page.views!.push(view);
  return view;
}
export function changeView(page: WorkspacePage, { name: wanted, newName, ...settings }: z.infer<typeof viewChange>, state?: DatabaseViewState | null): void {
  ownViews(page, state);
  const view = findView(page, wanted);
  if (newName) {
    if (page.views!.some((item) => item !== view && fold(item.name) === fold(newName))) throw new ToolError(`Ya hay una vista «${newName}».`);
    view.name = newName;
  }
  shapeView(page, view, settings);
}
export function deleteViews(page: WorkspacePage, names: readonly string[], state?: DatabaseViewState | null): void {
  ownViews(page, state);
  for (const wanted of names) { const view = findView(page, wanted); page.views = page.views!.filter((item) => item !== view); if (!page.views.length) throw new ToolError('Tiene que quedar al menos una vista.'); }
}
export function orderViews(page: WorkspacePage, names: readonly string[], state?: DatabaseViewState | null): void {
  const views = ownViews(page, state);
  const first = names.map((wanted) => findView(page, wanted));
  page.views = [...new Set([...first, ...views])];
}

// ---- Reading

const nameOf = (page: WorkspacePage, id: string) => findProperty(page, id)?.name ?? id;
export function describeFields(page: WorkspacePage): Record<string, unknown>[] {
  return (page.fields ?? []).map((field) => ({
    name: field.name, type: field.type, ...(field.options ? { options: field.options.map(({ name: label, color: tone }) => ({ name: label, color: tone })) } : {}),
    ...(field.currency ? { currency: field.currency } : {}), ...(field.decimals === undefined ? {} : { decimals: field.decimals }),
    ...(field.type === 'formula' ? { formula: formulaText(page, field), ...(field.format ? { format: field.format } : {}) } : {}),
  }));
}
function describeView(page: WorkspacePage, view: DatabaseView): Record<string, unknown> {
  const choice = (rule: FilterRule) => {
    const target = findProperty(page, rule.property);
    return target && (target.kind === 'choice' || target.kind === 'choices') ? propertyChoices(page, target).find((item) => item.id === rule.value)?.name ?? rule.value : rule.value;
  };
  const shown = pageProperties(page).filter((item) => item.id !== 'title' && !view.hidden.includes(item.id));
  const place = (id: string) => { const at = view.columnOrder?.indexOf(id) ?? -1; return at < 0 ? 999 : at; };
  return {
    name: view.name, type: view.type, properties: shown.sort((left, right) => place(left.id) - place(right.id)).map((item) => item.name),
    ...(view.filters.length ? { filters: view.filters.map((rule) => ({ property: nameOf(page, rule.property), operator: rule.operator, ...(rule.value === undefined ? {} : { value: choice(rule) }) })), match: view.match } : {}),
    ...(view.sorts.length ? { sorts: view.sorts.map((rule) => ({ ...rule, property: nameOf(page, rule.property) })) } : {}),
    ...Object.fromEntries((['groupBy', 'colorBy', 'dateBy', 'cover'] as const).flatMap((key) => view[key] ? [[key, nameOf(page, view[key])]] : [])),
    ...(view.measure ? { measure: { ...view.measure, property: nameOf(page, view.measure.property) } } : {}),
    ...(view.summaries && Object.keys(view.summaries).length ? { summaries: Object.fromEntries(Object.entries(view.summaries).map(([id, value]) => [nameOf(page, id), value])) } : {}),
  };
}
/** How a board or table is set up, in the same words the tools accept. */
export function describeSetup(page: WorkspacePage): Record<string, unknown> {
  const { stages, labels: names, tagColors } = page.database ?? {};
  return {
    ...(page.fields?.length ? { fields: describeFields(page) } : {}),
    ...(stages?.length ? { columns: stages.map(({ id: _id, ...stage }) => stage) } : {}), ...(names && Object.keys(names).length ? { labels: names } : {}),
    ...(tagColors?.length ? { tagColors: Object.fromEntries(tagColors.map((item) => [item.name, item.color])) } : {}),
    ...(page.views?.length ? { views: page.views.map((view) => describeView(page, view)) } : {}),
  };
}

export interface Query {
  view?: DatabaseView; filters: readonly z.infer<typeof filterShape>[]; match: 'all' | 'any'; sorts: readonly z.infer<typeof sortShape>[];
  groupBy?: string; measures: readonly z.infer<typeof measureShape>[]; text: string; subtasks: boolean;
}
/** Answers with the same rules the screen uses, so both always show the same. */
export function query(page: WorkspacePage, input: Query) {
  const source: PageEntry[] = input.subtasks ? [...walkTasks(page.entries)] : page.entries;
  const asked = { filters: readFilters(page, input.filters), match: input.match };
  const sorts = input.sorts.length ? readSorts(page, input.sorts) : input.view?.sorts ?? [];
  const found = sortEntries(page, source.filter((entry) => matchesView(page, entry, asked, input.text) && (!input.view || matchesView(page, entry, input.view))), sorts);
  const measures = input.measures.map((measure) => readMeasure(page, measure));
  const totals = (entries: readonly PageEntry[]) => measures.map((measure) => { const { value, text } = summarize(page, entries, measure); return { property: nameOf(page, measure.property), kind: measure.kind, value, text }; });
  const by = input.groupBy ? resolveProperty(page, input.groupBy).id : undefined;
  const groups = by ? groupEntries(page, found, by, true).map((group) => ({ name: group.name, count: group.entries.length, ...(measures.length ? { measures: totals(group.entries) } : {}), ids: group.entries.map((entry) => entry.id) })) : undefined;
  return { entries: found, groups, measures: totals(found) };
}
export function arrange(page: WorkspacePage, sorts: readonly z.infer<typeof sortShape>[]): void { page.entries = sortEntries(page, page.entries, readSorts(page, sorts)); }
export { ensureOption };
