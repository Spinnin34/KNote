import type {
  BoardStatus, ChartSettings, ChartSize, DatabaseView, DatabaseViewState, DatabaseViewType, FilterOperator, FilterRule, Measure, PageEntry, SortRule, SummaryKind, Tone, WorkspacePage,
} from '../workspace/types';
import {
  applyStage, entryStage, entryText, findProperty, fold, formatDay, formatNumber, isNumericField, pageProperties, propertyChoices, propertyText, propertyValue, setPropertyValue, toNumber,
  type Property, type PropertyKind, type PropertyValue,
} from './properties.js';
import { today } from './formula.js';

export const VIEW_TYPE_LABELS: Record<DatabaseViewType, string> = { table: 'Tabla', board: 'Tablero', gallery: 'Galería', list: 'Lista', calendar: 'Calendario', chart: 'Gráfico', dashboard: 'Panel' };
export const VIEW_TYPES = Object.keys(VIEW_TYPE_LABELS) as DatabaseViewType[];
export const CHART_STYLE_LABELS: Record<NonNullable<ChartSettings['style']>, string> = {
  bars: 'Barras', columns: 'Columnas', line: 'Líneas', area: 'Áreas', donut: 'Anillo', dots: 'Puntos', matrix: 'Matriz', scatter: 'Dispersión', number: 'Cifra',
};
export const CHART_STYLES = Object.keys(CHART_STYLE_LABELS) as NonNullable<ChartSettings['style']>[];
export const CHART_ORDERS = ['auto', 'best', 'high', 'low', 'name', 'natural'] as const;
export const CHART_PERIODS = ['day', 'week', 'month', 'quarter', 'year'] as const;
export const SUMMARY_LABELS: Record<SummaryKind, string> = {
  count: 'Contar', sum: 'Suma', average: 'Media', min: 'Mínimo', max: 'Máximo', median: 'Mediana', filled: 'Con valor', empty: 'Vacíos', unique: 'Distintos', checked: 'Marcadas', percent_checked: '% marcadas',
};
export const SUMMARY_KINDS = Object.keys(SUMMARY_LABELS) as SummaryKind[];
export const OPERATOR_LABELS: Record<FilterOperator, string> = {
  is: 'es', is_not: 'no es', contains: 'contiene', not_contains: 'no contiene', gt: 'mayor que', gte: 'mayor o igual', lt: 'menor que', lte: 'menor o igual',
  empty: 'está vacío', not_empty: 'no está vacío', today: 'es hoy', this_week: 'es esta semana', this_month: 'es este mes', next_7_days: 'en los próximos 7 días', past: 'ya ha pasado',
};
export const FILTER_OPERATORS = Object.keys(OPERATOR_LABELS) as FilterOperator[];
const DATE_WORDS: Partial<Record<FilterOperator, string>> = { gt: 'después del', gte: 'desde el', lt: 'antes del', lte: 'hasta el' };
export const operatorLabel = (operator: FilterOperator, kind: PropertyKind): string => (kind === 'date' && DATE_WORDS[operator]) || OPERATOR_LABELS[operator];
export const operatorNeedsValue = (operator: FilterOperator): boolean => !['empty', 'not_empty', 'today', 'this_week', 'this_month', 'next_7_days', 'past'].includes(operator);

/** What a rule compares with: one value, or several choices of which any will do. */
export const ruleValues = (rule: Pick<FilterRule, 'value' | 'values'>): string[] => rule.values?.length ? rule.values : rule.value ? [rule.value] : [];
export function withValues(rule: FilterRule, values: readonly string[]): FilterRule {
  const { values: _several, ...rest } = rule;
  const next = [...new Set(values)];
  return { ...rest, value: next[0] ?? '', ...(next.length > 1 ? { values: next } : {}) };
}
export function operatorsFor(kind: PropertyKind): FilterOperator[] {
  if (kind === 'number') return ['is', 'is_not', 'gt', 'gte', 'lt', 'lte', 'empty', 'not_empty'];
  if (kind === 'choice') return ['is', 'is_not', 'empty', 'not_empty'];
  if (kind === 'choices') return ['contains', 'not_contains', 'empty', 'not_empty'];
  if (kind === 'date') return ['is', 'lt', 'lte', 'gt', 'gte', 'today', 'this_week', 'this_month', 'next_7_days', 'past', 'empty', 'not_empty'];
  if (kind === 'checkbox') return ['is'];
  if (kind === 'image') return ['empty', 'not_empty'];
  return ['contains', 'not_contains', 'is', 'is_not', 'empty', 'not_empty'];
}
export function summariesFor(property: Property): SummaryKind[] {
  if (property.kind === 'number') return ['sum', 'average', 'median', 'min', 'max', 'filled', 'empty', 'unique'];
  if (property.kind === 'checkbox') return ['checked', 'percent_checked', 'count'];
  if (property.kind === 'date') return ['min', 'max', 'filled', 'empty', 'unique'];
  return ['count', 'filled', 'empty', 'unique'];
}

/** What a page without saved views shows: a board and a table with the settings it has always had. */
export function defaultViews(page: Pick<WorkspacePage, 'type' | 'fields'>, state?: DatabaseViewState | null): DatabaseView[] {
  const [sort, direction] = (state?.sort ?? 'manual').split('-');
  // Priorities have always been listed with the most urgent first.
  const sorts: SortRule[] = sort === 'manual' ? [] : [{ property: sort, direction: direction || sort === 'priority' ? 'desc' : 'asc' }];
  const filters: FilterRule[] = state && state.filter !== 'Todas' ? [{ id: 'filter-status', property: 'status', operator: 'is', value: state.filter }] : [];
  const hidden = [...(state ? ['content', 'status', 'priority', 'due', 'tags'].filter((id) => !(state.properties as string[]).includes(id)) : []), ...(state?.hiddenFields ?? [])];
  const base = { filters, sorts, match: 'all' as const, hidden };
  const board: DatabaseView = { ...base, id: 'view-board', name: 'Tablero', type: 'board', groupBy: 'status' };
  const table: DatabaseView = {
    ...base, id: 'view-table', name: 'Tabla', type: 'table',
    ...(state?.columnOrder ? { columnOrder: state.columnOrder } : {}), ...(state?.columnWidths ? { columnWidths: state.columnWidths } : {}),
  };
  return page.type === 'database' ? [table, board] : [board, table];
}
/** The charts a dashboard shows: the ones chosen, or all of them. */
export function dashboardPanels(page: Pick<WorkspacePage, 'views'>, view: Pick<DatabaseView, 'panels'>): DatabaseView[] {
  const charts = (page.views ?? []).filter((item) => item.type === 'chart');
  return view.panels ? view.panels.flatMap((id) => charts.find((item) => item.id === id) ?? []) : charts;
}
/** A line of a dashboard has six parts. */
export const CHART_SPANS: Record<ChartSize, number> = { small: 2, medium: 3, wide: 4, large: 6 };
export const CHART_SIZE_LABELS: Record<ChartSize, string> = { small: 'Un tercio', medium: 'La mitad', wide: 'Dos tercios', large: 'Todo el ancho' };
export const sizeOfSpan = (span: number): ChartSize => (Object.keys(CHART_SPANS) as ChartSize[]).reduce((best, size) => Math.abs(CHART_SPANS[size] - span) < Math.abs(CHART_SPANS[best] - span) ? size : best);
/** How many parts each chart takes. A width somebody chose is kept as it is; the others share the room left in their line. */
export function dashboardSpans(charts: readonly Pick<DatabaseView, 'size' | 'chart'>[]): number[] {
  const spans = charts.map((item) => CHART_SPANS[item.size ?? (item.chart?.style === 'number' ? 'small' : 'medium')]);
  for (let start = 0; start < spans.length;) {
    let end = start;
    let line = 0;
    while (end < spans.length && line + spans[end] <= 6) { line += spans[end]; end += 1; }
    for (let index = end - 1; index >= start && line < 6; index -= 1) if (!charts[index].size) { spans[index] += 6 - line; line = 6; }
    start = end;
  }
  return spans;
}
/** The ones with a tab. There is always one, even when all were put away. */
export function tabViews(views: readonly DatabaseView[], active?: string): DatabaseView[] {
  const shown = views.filter((view) => !view.tucked || view.id === active);
  return shown.length ? shown : views.slice(0, 1);
}
/** The row of figures at the foot of a table is there when somebody asked for it. */
export const showsTotals = (view: Pick<DatabaseView, 'totals' | 'summaries'>): boolean => view.totals ?? Object.keys(view.summaries ?? {}).length > 0;
export function pageViews(page: WorkspacePage, state?: DatabaseViewState | null): DatabaseView[] {
  return page.views?.length ? page.views : defaultViews(page, state);
}
export function activeViewOf(page: WorkspacePage, state?: DatabaseViewState | null): DatabaseView {
  const views = pageViews(page, state);
  return views.find((view) => view.id === state?.activeViewId) ?? (page.views?.length ? undefined : views.find((view) => view.type === state?.view)) ?? views.find((view) => !view.tucked) ?? views[0];
}
/** Built-in properties that no view shows: to whoever looks at the page, it does not have them. */
export function unseenProperties(page: Pick<WorkspacePage, 'views'>): string[] {
  const lists = page.views?.filter((view) => view.type !== 'chart' && view.type !== 'dashboard') ?? [];
  return lists.length ? ['status', 'priority', 'due', 'tags', 'content'].filter((id) => lists.every((view) => view.hidden.includes(id))) : [];
}
/** What the other views have put away does not come back in a new one. */
export function newView(type: DatabaseViewType, id: string, page: WorkspacePage, name = VIEW_TYPE_LABELS[type]): DatabaseView {
  const properties = pageProperties(page);
  const firstOf = (...kinds: PropertyKind[]) => properties.find((property) => property.field && kinds.includes(property.kind));
  const view: DatabaseView = { id, name, type, filters: [], match: 'all', sorts: [], hidden: unseenProperties(page) };
  if (type === 'board') view.groupBy = 'status';
  if (type === 'calendar') view.dateBy = 'due';
  if (type === 'gallery') { view.cover = firstOf('image')?.id ?? 'content'; view.size = 'medium'; }
  if (type === 'chart') {
    const measured = firstOf('number');
    view.groupBy = firstOf('choice')?.id ?? 'status';
    view.measure = measured ? { property: measured.id, kind: 'sum' } : { property: 'title', kind: 'count' };
  }
  return view;
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const texts = (value: unknown, limit = 500): string[] => Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === 'string'))].slice(0, limit) : [];
const readMeasure = (raw: unknown): Measure | undefined => isRecord(raw) && typeof raw.property === 'string' && SUMMARY_KINDS.includes(raw.kind as SummaryKind) ? { property: raw.property, kind: raw.kind as SummaryKind } : undefined;
function readChart(raw: unknown): ChartSettings | undefined {
  if (!isRecord(raw)) return undefined;
  const one = <T extends string>(value: unknown, list: readonly T[]): T | undefined => list.includes(value as T) ? value as T : undefined;
  const text = (value: unknown) => typeof value === 'string' && value ? value.slice(0, 200) : undefined;
  const measures = (Array.isArray(raw.measures) ? raw.measures : []).flatMap((item: unknown) => readMeasure(item) ?? []).slice(0, 12);
  const chart: ChartSettings = {
    style: one(raw.style, CHART_STYLES), measures: measures.length ? measures : undefined, splitBy: text(raw.splitBy), stack: one(raw.stack, ['stacked', 'percent']), panels: one(raw.panels, ['together', 'apart']),
    order: one(raw.order, CHART_ORDERS), limit: Number.isInteger(raw.limit) && Number(raw.limit) > 0 ? Math.min(200, Number(raw.limit)) : undefined, period: one(raw.period, CHART_PERIODS), baseline: text(raw.baseline),
    target: typeof raw.target === 'number' && Number.isFinite(raw.target) ? raw.target : undefined, highlight: typeof raw.highlight === 'boolean' ? raw.highlight : undefined, values: typeof raw.values === 'boolean' ? raw.values : undefined, x: text(raw.x), y: text(raw.y),
  };
  const filled = Object.fromEntries(Object.entries(chart).filter(([, value]) => value !== undefined)) as ChartSettings;
  return Object.keys(filled).length ? filled : undefined;
}
/** Reads views that were stored by this or another version, leaving out what it does not understand. */
export function normalizeViews(value: unknown): DatabaseView[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const views = value.flatMap((raw): DatabaseView[] => {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id || seen.has(raw.id) || !VIEW_TYPES.includes(raw.type as DatabaseViewType)) return [];
    seen.add(raw.id);
    const type = raw.type as DatabaseViewType;
    const measure = readMeasure(raw.measure);
    const chart = readChart(raw.chart);
    return [{
      id: raw.id, name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.slice(0, 120) : VIEW_TYPE_LABELS[type], type,
      filters: (Array.isArray(raw.filters) ? raw.filters : []).flatMap((rule: unknown, index): FilterRule[] => isRecord(rule) && typeof rule.property === 'string' && FILTER_OPERATORS.includes(rule.operator as FilterOperator)
        ? [{ id: typeof rule.id === 'string' ? rule.id : `filter-${index}`, property: rule.property, operator: rule.operator as FilterOperator, ...(typeof rule.value === 'string' ? { value: rule.value.slice(0, 500) } : {}), ...(Array.isArray(rule.values) && texts(rule.values).length > 1 ? { values: texts(rule.values, 200) } : {}) }] : []).slice(0, 30),
      match: raw.match === 'any' ? 'any' : 'all',
      sorts: (Array.isArray(raw.sorts) ? raw.sorts : []).flatMap((rule: unknown): SortRule[] => isRecord(rule) && typeof rule.property === 'string' ? [{ property: rule.property, direction: rule.direction === 'desc' ? 'desc' : 'asc' }] : []).slice(0, 10),
      hidden: texts(raw.hidden),
      ...Object.fromEntries((['groupBy', 'colorBy', 'dateBy', 'cover'] as const).flatMap((key) => typeof raw[key] === 'string' && raw[key] ? [[key, raw[key]]] : [])),
      ...(Object.hasOwn(CHART_SPANS, String(raw.size)) ? { size: raw.size as DatabaseView['size'] } : {}), ...(raw.hideEmpty === true ? { hideEmpty: true } : {}),
      ...(measure ? { measure } : {}), ...(chart ? { chart } : {}), ...(Array.isArray(raw.panels) ? { panels: texts(raw.panels, 50) } : {}), ...(raw.tucked === true ? { tucked: true } : {}), ...(typeof raw.totals === 'boolean' ? { totals: raw.totals } : {}),
      ...(typeof raw.icon === 'string' && raw.icon ? { icon: raw.icon.slice(0, 60) } : {}), ...(typeof raw.note === 'string' && raw.note.trim() ? { note: raw.note.slice(0, 500) } : {}),
      ...(isRecord(raw.summaries) ? { summaries: Object.fromEntries(Object.entries(raw.summaries).filter(([, kind]) => SUMMARY_KINDS.includes(kind as SummaryKind))) as Record<string, SummaryKind> } : {}),
      ...(Array.isArray(raw.columnOrder) ? { columnOrder: texts(raw.columnOrder) } : {}),
      ...(isRecord(raw.columnWidths) ? { columnWidths: Object.fromEntries(Object.entries(raw.columnWidths).filter((item): item is [string, number] => typeof item[1] === 'number' && item[1] >= 96 && item[1] <= 700)) } : {}),
    }];
  }).slice(0, 50);
  return views.length ? views : undefined;
}

/** A property that disappears leaves the views that used it. */
export function forgetProperty(view: DatabaseView, id: string): void {
  view.filters = view.filters.filter((rule) => rule.property !== id);
  view.sorts = view.sorts.filter((rule) => rule.property !== id);
  view.hidden = view.hidden.filter((item) => item !== id);
  if (view.columnOrder) view.columnOrder = view.columnOrder.filter((item) => item !== id);
  for (const key of ['groupBy', 'colorBy', 'dateBy', 'cover'] as const) if (view[key] === id) delete view[key];
  if (view.measure?.property === id) delete view.measure;
  if (view.chart) {
    if (view.chart.measures) view.chart.measures = view.chart.measures.filter((item) => item.property !== id);
    for (const key of ['splitBy', 'x', 'y'] as const) if (view.chart[key] === id) delete view.chart[key];
  }
  if (view.summaries) delete view.summaries[id];
  if (view.columnWidths) delete view.columnWidths[id];
}

function dayAfter(start: string, days: number): string {
  const date = new Date(start + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function weekStart(day: string): string {
  return dayAfter(day, -((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7));
}
/** Choices start with the first one, so that the filter is seen working from the start. */
export const newFilter = (page: WorkspacePage, property: Property, id: string): FilterRule => ({
  id, property: property.id, operator: operatorsFor(property.kind)[0],
  value: property.kind === 'choice' || property.kind === 'choices' ? propertyChoices(page, property)[0]?.id ?? '' : property.kind === 'checkbox' ? 'true' : '',
});
/** A rule about something that no longer exists, or not finished yet, does not hide anything. */
const isPending = (page: WorkspacePage, rule: FilterRule) => !findProperty(page, rule.property) || (operatorNeedsValue(rule.operator) && !rule.value?.trim());
export function matchesRule(page: WorkspacePage, entry: PageEntry, rule: FilterRule, now = today()): boolean {
  const property = findProperty(page, rule.property);
  if (!property || isPending(page, rule)) return true;
  const value = propertyValue(page, entry, property);
  const missing = value === null || (Array.isArray(value) && !value.length);
  if (rule.operator === 'empty') return missing;
  if (rule.operator === 'not_empty') return !missing;
  if (rule.values && rule.values.length > 1 && (property.kind === 'choice' || property.kind === 'choices')) {
    const each = rule.values.map((one) => matchesRule(page, entry, { ...rule, value: one, values: undefined }, now));
    return rule.operator.includes('not') ? each.every(Boolean) : each.some(Boolean);
  }
  const wanted = rule.value ?? '';
  if (property.kind === 'checkbox') return (value === true) === (wanted === 'true') === (rule.operator !== 'is_not');
  if (missing) return ['is_not', 'not_contains'].includes(rule.operator);
  if (property.kind === 'date') {
    const day = String(value);
    switch (rule.operator) {
      case 'today': return day === now;
      case 'past': return /^\d{4}-/.test(day) && day < now;
      case 'this_week': { const start = weekStart(now); return day >= start && day <= dayAfter(start, 6); }
      case 'this_month': return day.slice(0, 7) === now.slice(0, 7);
      case 'next_7_days': return day >= now && day <= dayAfter(now, 7);
    }
    return compareWith(rule.operator, day < wanted ? -1 : day > wanted ? 1 : 0);
  }
  if (typeof value === 'number') { const number = toNumber(wanted.replace(',', '.')); return number === null || compareWith(rule.operator, value - number); }
  if (Array.isArray(value)) return value.includes(wanted) === !rule.operator.includes('not');
  if (property.type === 'status') {
    const known = propertyChoices(page, property).some((choice) => choice.id === wanted);
    return (known ? value === wanted : entry.status === wanted) === (rule.operator !== 'is_not');
  }
  if (property.kind === 'choice') return (value === wanted) === (rule.operator !== 'is_not');
  const [text, part] = [fold(propertyText(page, entry, property)), fold(wanted)];
  if (rule.operator === 'contains' || rule.operator === 'not_contains') return text.includes(part) === (rule.operator === 'contains');
  if (rule.operator === 'is' || rule.operator === 'is_not') return (text === part) === (rule.operator === 'is');
  return compareWith(rule.operator, text.localeCompare(part, 'es', { numeric: true }));
}
function compareWith(operator: FilterOperator, order: number): boolean {
  switch (operator) {
    case 'is_not': return order !== 0;
    case 'gt': return order > 0;
    case 'gte': return order >= 0;
    case 'lt': return order < 0;
    case 'lte': return order <= 0;
    default: return order === 0;
  }
}
type Filtering = Pick<DatabaseView, 'filters' | 'match'>;
export function matchesView(page: WorkspacePage, entry: PageEntry, view: Filtering, query = '', now = today()): boolean {
  const words = fold(query);
  if (words && !entryText(page, entry).includes(words)) return false;
  if (!view.filters.length) return true;
  return view.match === 'any' ? (view.filters.every((rule) => isPending(page, rule)) || view.filters.some((rule) => !isPending(page, rule) && matchesRule(page, entry, rule, now))) : view.filters.every((rule) => matchesRule(page, entry, rule, now));
}

/** Position used to compare values: choices follow the order the user gave them. */
function rank(page: WorkspacePage, property: Property): (entry: PageEntry) => string | number | null {
  const places = property.kind === 'choice' || property.kind === 'choices' ? new Map(propertyChoices(page, property).map((choice, index) => [choice.id, index])) : null;
  return (entry) => {
    const value: PropertyValue = propertyValue(page, entry, property);
    if (value === null) return null;
    if (Array.isArray(value)) return value.length ? places?.get(value[0]) ?? null : null;
    if (typeof value === 'boolean') return Number(value);
    return places ? places.get(String(value)) ?? null : value;
  };
}
export function sortEntries<T extends PageEntry>(page: WorkspacePage, entries: readonly T[], sorts: readonly SortRule[]): T[] {
  const rules = sorts.flatMap((rule) => { const property = findProperty(page, rule.property); return property ? [{ read: rank(page, property), sign: rule.direction === 'desc' ? -1 : 1 }] : []; });
  if (!rules.length) return [...entries];
  return entries.map((entry) => ({ entry, keys: rules.map((rule) => rule.read(entry)) })).sort((left, right) => {
    for (let index = 0; index < rules.length; index += 1) {
      const [a, b] = [left.keys[index], right.keys[index]];
      if (a === b) continue;
      // What has no value goes last, whichever way the list is sorted.
      if (a === null) return 1;
      if (b === null) return -1;
      const order = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'es', { numeric: true });
      if (order) return order * rules[index].sign;
    }
    return 0;
  }).map((item) => item.entry);
}
export function viewEntries(page: WorkspacePage, view: Filtering & Pick<DatabaseView, 'sorts'>, query = ''): PageEntry[] {
  const now = today();
  return sortEntries(page, page.entries.filter((entry) => matchesView(page, entry, view, query, now)), view.sorts);
}

export interface EntryGroup { id: string; name: string; color?: Tone; status?: BoardStatus; limit?: number; entries: PageEntry[] }
const MONTH = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' });
/** Groups of a board, of a table or of a chart. An entry with several tags is in several of them. */
export function groupEntries(page: WorkspacePage, entries: readonly PageEntry[], by: string | undefined, hideEmpty = false): EntryGroup[] {
  const property = findProperty(page, by);
  if (!property) return [{ id: '', name: '', entries: [...entries] }];
  const none: EntryGroup = { id: '', name: `Sin ${property.name.toLocaleLowerCase('es')}`, entries: [] };
  const groups = new Map<string, EntryGroup>();
  if (property.type === 'status') for (const { id, name, color, status, limit } of (page.database?.stages?.length ? page.database.stages : propertyChoices(page, property).map((choice) => ({ ...choice, status: choice.id as BoardStatus, limit: undefined })))) groups.set(id, { id, name, color, status, limit, entries: [] });
  else if (property.kind === 'choice' || property.kind === 'choices') {
    const choices = propertyChoices(page, property);
    for (const { id, name, color } of property.type === 'priority' ? [...choices].reverse() : choices) groups.set(id, { id, name, color, entries: [] });
  } else if (property.kind === 'checkbox') {
    groups.set('false', { id: 'false', name: `${property.name}: no`, color: 'gray', entries: [] });
    groups.set('true', { id: 'true', name: `${property.name}: sí`, color: 'green', entries: [] });
  }
  for (const entry of entries) {
    const value = propertyValue(page, entry, property);
    const keys = value === null ? [] : Array.isArray(value) ? value : [property.kind === 'date' && /^\d{4}-\d{2}/.test(String(value)) ? String(value).slice(0, 7) : String(value)];
    if (!keys.length) none.entries.push(entry);
    for (const key of keys) {
      let group = groups.get(key);
      if (!group) {
        const name = property.kind === 'date' && key.length === 7 ? MONTH.format(new Date(key + '-15T12:00:00')) : property.kind === 'number' ? propertyText(page, entry, property) : key;
        groups.set(key, group = { id: key, name, entries: [] });
      }
      group.entries.push(entry);
    }
  }
  const list = [...groups.values()];
  if (['date', 'number', 'text', 'image'].includes(property.kind)) list.sort((left, right) => left.id.localeCompare(right.id, 'es', { numeric: true }));
  // An empty «Sin …» says nothing, except when there is no other group to show.
  if (none.entries.length || (!list.length && !hideEmpty)) list.push(none);
  return hideEmpty ? list.filter((group) => group.entries.length) : list;
}
export function canMoveBetweenGroups(property: Property | undefined): boolean {
  return Boolean(property && property.kind !== 'date' && property.kind !== 'image' && !['formula', 'title', 'content'].includes(property.type));
}
/** What dropping a card on another column means. */
export function moveToGroup(page: WorkspacePage, entry: PageEntry, by: string, to: string, from?: string): boolean {
  const property = findProperty(page, by);
  if (!property || !canMoveBetweenGroups(property)) return false;
  if (property.type === 'status') return applyStage(page, entry, to);
  if (property.kind === 'choices') {
    const current = propertyValue(page, entry, property) as string[];
    return setPropertyValue(page, entry, property, to ? [...new Set([...current.filter((id) => id !== from), to])] : []);
  }
  return setPropertyValue(page, entry, property, to);
}
export function entryTone(page: WorkspacePage, entry: PageEntry, by: string | undefined): Tone | undefined {
  const property = findProperty(page, by);
  if (!property) return undefined;
  if (property.type === 'status') return entryStage(page, entry).color;
  const value = propertyValue(page, entry, property);
  if (typeof value === 'boolean') return value ? 'green' : undefined;
  const [id] = Array.isArray(value) ? value : [value];
  return propertyChoices(page, property).find((choice) => choice.id === id)?.color;
}

export interface Summary { value: number | string | null; text: string }
export function summarize(page: WorkspacePage, entries: readonly PageEntry[], { property: id, kind }: Measure): Summary {
  const property = findProperty(page, id);
  const plain = (value: number): Summary => ({ value, text: formatNumber(value) });
  if (kind === 'count' || !property) return plain(entries.length);
  const values = entries.map((entry) => propertyValue(page, entry, property)).filter((value) => value !== null && !(Array.isArray(value) && !value.length));
  if (kind === 'filled') return plain(values.length);
  if (kind === 'empty') return plain(entries.length - values.length);
  if (kind === 'unique') return plain(new Set(values.flat()).size);
  const checked = values.filter((value) => value === true).length;
  if (kind === 'checked') return plain(checked);
  if (kind === 'percent_checked') { const value = entries.length ? checked / entries.length * 100 : 0; return { value, text: formatNumber(value, { type: 'percent', decimals: 0 }) }; }
  if (property.kind === 'date') {
    const days = values.map(String).filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)).sort();
    const day = kind === 'max' ? days.at(-1) : days[0];
    return { value: day ?? null, text: day ? formatDay(day) : '—' };
  }
  const numbers = values.filter((value): value is number => typeof value === 'number').sort((left, right) => left - right);
  if (!numbers.length) return kind === 'sum' && isNumericField(property.field) ? { value: 0, text: formatNumber(0, property.field) } : { value: null, text: '—' };
  const sum = numbers.reduce((total, value) => total + value, 0);
  const middle = Math.floor(numbers.length / 2);
  const result = kind === 'sum' ? sum : kind === 'average' ? sum / numbers.length : kind === 'min' ? numbers[0] : kind === 'max' ? numbers.at(-1)!
    : numbers.length % 2 ? numbers[middle] : (numbers[middle - 1] + numbers[middle]) / 2;
  const value = Number(result.toPrecision(14));
  return { value, text: property.type === 'rating' ? formatNumber(value) : formatNumber(value, property.field) };
}
