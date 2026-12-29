import type { ChartPeriod, ChartSettings, ChartStyle, DatabaseField, DatabaseView, Measure, PageEntry, Tone, WorkspacePage } from '../workspace/types';
import { findProperty, fold, formatDay, formatNumber, propertyValue, type Property } from './properties.js';
import { entryTone, groupEntries, summarize, SUMMARY_LABELS } from './views.js';

/**
 * Turns a view into something that can be drawn. It decides here, away from the screen, what is compared with what,
 * so that the page, a published copy and an assistant that asks for the figures always say the same.
 */
export type Look = Pick<DatabaseField, 'type' | 'currency' | 'decimals' | 'format' | 'unit'> | undefined;
export interface ChartValue { value: number | null; text: string; count: number; best?: boolean; change?: { text: string; good?: boolean } }
export interface ChartSeries { id: string; name: string; color?: Tone; /** Place in the fixed order of colours, for series without one of their own. */ slot: number; look: Look; better?: 'higher' | 'lower'; values: ChartValue[] }
export interface ChartGroup { id: string; name: string; color?: Tone; entries: PageEntry[] }
export interface ChartPanel { id: string; name: string; look: Look; better?: 'higher' | 'lower'; series: ChartSeries[]; low: number; high: number }
export interface ChartDot { id: string; name: string; group?: string; x: number; y: number; xText: string; yText: string; color?: Tone; front?: boolean }
export interface ChartAxis { name: string; look: Look; better?: 'higher' | 'lower' }
export interface ChartTile { label: string; text: string; note?: string; progress?: number }
export interface Chart {
  style: ChartStyle; name: string; by: string; groups: ChartGroup[]; panels: ChartPanel[]; tiles: ChartTile[];
  stack?: 'stacked' | 'percent'; target?: number; baseline?: string; /** Groups that did not fit. */ hidden: number;
  dots?: { x: ChartAxis; y: ChartAxis; list: ChartDot[]; legend: { name: string; color?: Tone }[] };
  /** What the colours of the groups stand for, when they are those of another property. */ legend?: { name: string; color?: Tone }[];
  /** Why there is nothing to draw. */ problem?: string;
}

export const SERIES_LIMIT = 8;
/** Colours of the series that have none, always in this order: neighbours stay apart also for those who confuse some of them. */
export const SERIES_TONES: readonly Tone[] = ['blue', 'orange', 'teal', 'yellow', 'pink', 'green', 'purple', 'red'];
const ADDITIVE = new Set(['sum', 'count', 'filled', 'empty', 'checked']);
const LIMITS: Partial<Record<ChartStyle, number>> = { bars: 24, dots: 24, columns: 24, donut: 7, matrix: 60, line: 400, area: 400 };

// ---- Dates in periods

const iso = (date: Date) => date.toISOString().slice(0, 10);
const utc = (day: string) => new Date(day + 'T00:00:00Z');
function periodStart(day: string, period: ChartPeriod): string {
  if (period === 'day') return day;
  const date = utc(day);
  if (period === 'week') date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  else {
    date.setUTCDate(1);
    if (period === 'quarter') date.setUTCMonth(Math.floor(date.getUTCMonth() / 3) * 3);
    if (period === 'year') date.setUTCMonth(0);
  }
  return iso(date);
}
function nextStart(start: string, period: ChartPeriod): string {
  const date = utc(start);
  if (period === 'day' || period === 'week') date.setUTCDate(date.getUTCDate() + (period === 'day' ? 1 : 7));
  else date.setUTCMonth(date.getUTCMonth() + (period === 'month' ? 1 : period === 'quarter' ? 3 : 12));
  return iso(date);
}
const MONTH = new Intl.DateTimeFormat('es-ES', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const WEEK = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
function periodName(start: string, period: ChartPeriod): string {
  if (period === 'day') return formatDay(start);
  if (period === 'week') return 'Sem. ' + WEEK.format(utc(start));
  if (period === 'month') return MONTH.format(utc(start));
  return period === 'year' ? start.slice(0, 4) : `T${Math.floor(utc(start).getUTCMonth() / 3) + 1} ${start.slice(0, 4)}`;
}
/** The period that gives a readable number of points. */
function fittingPeriod(days: readonly string[]): ChartPeriod {
  const span = days.length ? (utc(days.at(-1)!).getTime() - utc(days[0]).getTime()) / 86_400_000 : 0;
  return span <= 45 ? 'day' : span <= 1_200 ? 'month' : 'year';
}

// ---- Groups

function groupsOf(page: WorkspacePage, entries: readonly PageEntry[], property: Property, settings: ChartSettings, hideEmpty: boolean, fill: boolean): ChartGroup[] {
  if (property.kind === 'date') {
    const dated = entries.flatMap((entry) => { const day = String(propertyValue(page, entry, property) ?? ''); return /^\d{4}-\d{2}-\d{2}$/.test(day) ? [{ entry, day }] : []; }).sort((left, right) => left.day.localeCompare(right.day));
    const period = settings.period ?? fittingPeriod(dated.map((item) => item.day));
    const groups = new Map<string, ChartGroup>();
    const place = (start: string) => { let group = groups.get(start); if (!group) groups.set(start, group = { id: start, name: periodName(start, period), entries: [] }); return group; };
    if (fill && dated.length) {
      const last = periodStart(dated.at(-1)!.day, period);
      for (let start = periodStart(dated[0].day, period), turn = 0; start <= last && turn < 400; start = nextStart(start, period), turn += 1) place(start);
    }
    for (const { entry, day } of dated) place(periodStart(day, period)).entries.push(entry);
    return [...groups.values()].sort((left, right) => left.id.localeCompare(right.id));
  }
  const groups = groupEntries(page, entries, property.id, hideEmpty).map(({ id, name, color, entries: inside }): ChartGroup => ({ id, name, color, entries: inside }));
  if (property.kind !== 'text') return groups;
  // Texts have no order of their own: they keep the one the rows have.
  const places = new Map(entries.map((entry, index) => [entry.id, index]));
  return groups.sort((left, right) => Number(!left.id) - Number(!right.id) || (places.get(left.entries[0]?.id) ?? 0) - (places.get(right.entries[0]?.id) ?? 0));
}

// ---- Measures

export function chartMeasures(page: WorkspacePage, view: Pick<DatabaseView, 'measure' | 'chart'>): Measure[] {
  const asked = view.chart?.measures?.length ? view.chart.measures : view.measure ? [view.measure] : [];
  const known = asked.filter((measure) => measure.kind === 'count' || findProperty(page, measure.property));
  return known.length ? known : [{ property: 'title', kind: 'count' }];
}
function lookOf(page: WorkspacePage, measure: Measure): Look {
  if (['count', 'filled', 'empty', 'unique', 'checked'].includes(measure.kind)) return undefined;
  if (measure.kind === 'percent_checked') return { type: 'percent', decimals: 0 };
  const property = findProperty(page, measure.property);
  return property?.type === 'rating' ? undefined : property?.field;
}
const unitOf = (look: Look): string => {
  const type = look?.type === 'formula' ? look.format ?? 'number' : look?.type;
  return type === 'currency' ? 'currency ' + (look?.currency ?? 'EUR') : type === 'percent' || type === 'progress' ? 'percent' : 'number ' + (look?.unit ?? '');
};
const isPercent = (look: Look) => unitOf(look) === 'percent';
function measureName(page: WorkspacePage, measure: Measure, plain: boolean): string {
  if (measure.kind === 'count') return 'Elementos';
  const name = findProperty(page, measure.property)?.name ?? '';
  return plain && ['sum', 'average', 'median', 'min', 'max'].includes(measure.kind) ? name : `${SUMMARY_LABELS[measure.kind]} de ${name}`;
}
const betterOf = (page: WorkspacePage, measure: Measure) => measure.kind === 'count' ? undefined : findProperty(page, measure.property)?.field?.better;

function changeFrom(value: number | null, base: number | null, look: Look, better?: 'higher' | 'lower'): ChartValue['change'] {
  if (value === null || base === null) return undefined;
  const difference = value - base;
  const good = !difference || !better ? undefined : (difference > 0) === (better === 'higher');
  const sign = difference > 0 ? '+' : '−';
  if (!difference) return { text: '=' };
  if (isPercent(look)) return { text: `${sign}${formatNumber(Math.abs(difference), { type: 'number', decimals: Math.abs(difference) < 10 ? 1 : 0 })}\u00a0p.`, good };
  if (!base) return undefined;
  const ratio = value / base;
  if (ratio >= 2) return { text: '×' + formatNumber(ratio, { type: 'number', decimals: ratio < 10 ? 1 : 0 }), good };
  const part = Math.abs(difference / base * 100);
  return { text: sign + formatNumber(part, { type: 'percent', decimals: part < 10 ? 1 : 0 }), good };
}
/** Marks the winner of a list. When all are equal nobody wins. */
function crown(values: readonly (ChartValue | undefined)[], better: 'higher' | 'lower'): void {
  const known = values.filter((item): item is ChartValue & { value: number } => typeof item?.value === 'number');
  const numbers = known.map((item) => item.value);
  const best = better === 'lower' ? Math.min(...numbers) : Math.max(...numbers);
  if (known.length < 2 || numbers.every((value) => value === best)) return;
  for (const item of known) if (item.value === best) item.best = true;
}

// ---- The chart

export function chartStyle(page: WorkspacePage, view: DatabaseView): ChartStyle {
  const style = view.chart?.style ?? 'bars';
  if (style !== 'donut') return style;
  // Only what adds up can be shared out.
  return ADDITIVE.has(chartMeasures(page, view)[0].kind) ? 'donut' : 'bars';
}
export function buildChart(page: WorkspacePage, view: DatabaseView, entries: readonly PageEntry[]): Chart {
  const settings = view.chart ?? {};
  const style = chartStyle(page, view);
  const measures = style === 'donut' ? chartMeasures(page, view).slice(0, 1) : chartMeasures(page, view);
  const by = findProperty(page, view.groupBy) ?? findProperty(page, 'status')!;
  const empty = { style, by: by.name, groups: [], panels: [], tiles: [], hidden: 0 };
  if (style === 'scatter') return scatter(page, view, entries, empty);
  const overall = (measure: Measure) => summarize(page, entries, measure);
  if (style === 'number') {
    const tiles = measures.map((measure): ChartTile => {
      const { value, text } = overall(measure);
      return { label: measureName(page, measure, false), text, ...(settings.target && typeof value === 'number' ? { note: `Objetivo ${formatNumber(settings.target, lookOf(page, measure))}`, progress: Math.max(0, Math.min(1, value / settings.target)) } : {}) };
    });
    return { ...empty, name: measures.map((measure) => measureName(page, measure, false)).join(', '), tiles, ...(entries.length ? {} : { problem: 'Todavía no hay datos.' }) };
  }

  const timeline = by.kind === 'date' && ['line', 'area', 'columns'].includes(style);
  let groups = groupsOf(page, entries, by, settings, view.hideEmpty ?? true, timeline);
  const plain = groups.every((group) => group.entries.length < 2);
  const first = measures[0];
  const order = settings.order ?? 'auto';
  const sorting = order !== 'auto' ? order : ['date', 'number'].includes(by.kind) || ['status', 'priority'].includes(by.type) || ['line', 'area'].includes(style) || (by.kind === 'text' && view.sorts.length) ? 'natural' : 'best';
  if (sorting === 'name') groups = [...groups].sort((left, right) => left.name.localeCompare(right.name, 'es', { numeric: true }));
  else if (sorting !== 'natural') {
    const up = sorting === 'low' || (sorting === 'best' && betterOf(page, first) === 'lower');
    const size = new Map(groups.map((group) => { const { value } = summarize(page, group.entries, first); return [group, typeof value === 'number' ? value : null]; }));
    groups = [...groups].sort((left, right) => { const [a, b] = [size.get(left)!, size.get(right)!]; return a === null || b === null ? Number(a === null) - Number(b === null) : up ? a - b : b - a; });
  }
  const adds = measures.every((measure) => ADDITIVE.has(measure.kind));
  const limit = Math.min(settings.limit ?? LIMITS[style] ?? 24, style === 'donut' ? 7 : 400);
  let hidden = Math.max(0, groups.length - limit);
  if (hidden && timeline) groups = groups.slice(-limit);
  else if (hidden && style === 'donut') {
    const rest = groups.slice(limit - 1);
    groups = [...groups.slice(0, limit - 1), { id: '-rest', name: `Otros (${rest.length})`, color: 'gray', entries: rest.flatMap((group) => group.entries) }];
    hidden = 0;
  } else groups = groups.slice(0, limit);

  const split = style === 'donut' ? undefined : findProperty(page, settings.splitBy);
  // Bars of one series can wear the colour of another property, such as the maker of each thing compared.
  const colorBy = !split && measures.length === 1 && ['bars', 'columns', 'dots'].includes(style) ? findProperty(page, view.colorBy) : undefined;
  if (colorBy) groups = groups.map((group) => { const tones = new Set(group.entries.map((entry) => entryTone(page, entry, colorBy.id))); return { ...group, color: tones.size === 1 ? [...tones][0] : undefined }; });
  const legend = colorBy && colorBy.id !== by.id ? groupEntries(page, groups.flatMap((group) => group.entries), colorBy.id, true).filter((group) => group.color).map(({ name, color }) => ({ name, color })) : [];
  const point = (inside: readonly PageEntry[], measure: Measure): ChartValue => {
    const { value, text } = summarize(page, inside, measure);
    // An average of nothing is unknown, not zero.
    return typeof value === 'number' && (inside.length || ADDITIVE.has(measure.kind)) ? { value, text, count: inside.length } : { value: null, text: '—', count: inside.length };
  };
  let panels: ChartPanel[];
  const panel = (id: string, name: string, series: ChartSeries[]): ChartPanel => ({ id, name, look: series[0]?.look, better: series[0]?.better, series, low: 0, high: 0 });
  if (split) {
    // Places come from the whole page, so that a filter never changes the colour of what stays.
    const every = groupsOf(page, page.entries, split, settings, true, false);
    const present = new Set(groupsOf(page, entries, split, settings, true, false).map((group) => group.id));
    const own = new Set(every.map((group) => group.color ?? group.id)).size === every.length && every.every((group) => group.color);
    const shown = every.map((group, slot) => ({ ...group, slot })).filter((group) => present.has(group.id));
    const kept = shown.slice(0, shown.length > SERIES_LIMIT ? SERIES_LIMIT - 1 : SERIES_LIMIT);
    const rest = shown.slice(kept.length);
    const members = [...kept.map((group) => ({ ...group, ids: new Set(group.entries.map((entry) => entry.id)) })), ...(rest.length ? [{ id: '-rest', name: `Otros (${rest.length})`, color: 'gray' as Tone, slot: 99, ids: new Set(rest.flatMap((group) => group.entries.map((entry) => entry.id))) }] : [])];
    panels = measures.map((measure, index) => panel('panel-' + index, measureName(page, measure, false), members.map((member): ChartSeries => ({
      id: member.id, name: member.name, slot: member.slot, ...(own || member.id === '-rest' ? { color: member.color } : {}), look: lookOf(page, measure), better: betterOf(page, measure),
      values: groups.map((group) => point(group.entries.filter((entry) => member.ids.has(entry.id)), measure)),
    }))));
  } else {
    const series = measures.map((measure, slot): ChartSeries => ({ id: `${measure.property}-${measure.kind}`, name: measureName(page, measure, plain), slot, look: lookOf(page, measure), better: betterOf(page, measure), values: groups.map((group) => point(group.entries, measure)) }));
    if (style === 'matrix') panels = [panel('panel-0', '', series)];
    else {
      const sets: ChartSeries[][] = [];
      const top = (item: ChartSeries) => Math.max(0, ...item.values.map((value) => Math.abs(value.value ?? 0)));
      for (const item of series) {
        const mate = settings.panels === 'apart' ? undefined : sets.find(([other]) => unitOf(other.look) === unitOf(item.look) && (settings.panels === 'together'
          || (other.better === item.better && Math.max(top(other), top(item)) <= 20 * Math.max(Math.min(top(other), top(item)), Number.MIN_VALUE))));
        if (mate) mate.push(item); else sets.push([item]);
      }
      panels = sets.map((list, index) => panel('panel-' + index, list.map((item) => item.name).join(', '), list));
    }
  }

  const stack = settings.stack && adds && ['bars', 'columns', 'area'].includes(style) ? settings.stack : undefined;
  const wanted = settings.baseline ? fold(settings.baseline) : '';
  const matches = (item: { id: string; name: string }) => Boolean(wanted) && (item.id === settings.baseline || fold(item.name) === wanted);
  const base = groups.findIndex(matches);
  let baseline = groups[base]?.name;
  for (const item of panels) {
    const rival = split ? item.series.find(matches) : undefined;
    if (rival) baseline = rival.name;
    for (const series of item.series) series.values.forEach((value, index) => {
      if (rival ? series !== rival : base >= 0 && index !== base) value.change = changeFrom(value.value, (rival ? rival.values[index] : series.values[base]).value, series.look, series.better);
    });
    if (settings.highlight !== false && !stack && style !== 'donut') {
      if (split && item.series.length > 1) { const better = item.better ?? (settings.highlight ? 'higher' : undefined); if (better) groups.forEach((_, index) => crown(item.series.map((series) => series.values[index]), better)); }
      else for (const series of item.series) { const better = series.better ?? (settings.highlight ? 'higher' : undefined); if (better) crown(series.values, better); }
    }
    const values = stack ? groups.map((_, index) => item.series.reduce((sum, series) => sum + Math.max(0, series.values[index].value ?? 0), 0)) : item.series.flatMap((series) => series.values.flatMap((value) => value.value ?? []));
    if (settings.target !== undefined && panels.length === 1) values.push(settings.target);
    [item.low, item.high] = values.length ? [Math.min(...values), Math.max(...values)] : [0, 0];
  }

  const drawn = panels.some((item) => item.series.some((series) => series.values.some((value) => value.value !== null)));
  const negative = panels.some((item) => item.low < 0);
  return {
    ...empty, style: style === 'donut' && negative ? 'bars' : style, name: measures.map((measure) => measureName(page, measure, plain)).join(', '), groups, panels, hidden,
    ...(stack ? { stack } : {}), ...(settings.target !== undefined && panels.length === 1 ? { target: settings.target } : {}), ...(baseline ? { baseline } : {}),
    ...(legend.length ? { legend } : {}),
    tiles: drawn && (style !== 'donut' || negative) ? tilesOf(page, entries, measures, groups, panels, Boolean(split)) : [],
    ...(drawn ? {} : { problem: entries.length ? 'Los elementos todavía no tienen valores que dibujar.' : 'Todavía no hay datos que dibujar.' }),
  };
}

function tilesOf(page: WorkspacePage, entries: readonly PageEntry[], measures: readonly Measure[], groups: readonly ChartGroup[], panels: readonly ChartPanel[], split: boolean): ChartTile[] {
  // Where there is a good end of the scale, what matters is who is at it.
  const winners = split ? [] : panels.flatMap((panel) => panel.series).flatMap((series): ChartTile[] => {
    const at = series.better ? series.values.findIndex((value) => value.best) : -1;
    return at < 0 ? [] : [{ label: `Mejor en ${series.name}`, text: series.values[at].text, note: groups[at].name }];
  });
  if (winners.length) return winners.slice(0, 4);
  if (measures.length > 1) return measures.slice(0, 4).map((measure) => ({ label: measureName(page, measure, false), text: summarize(page, entries, measure).text }));
  const [measure] = measures;
  const total = { label: measureName(page, measure, false), text: summarize(page, entries, measure).text };
  const property = findProperty(page, measure.property);
  if (measure.kind === 'count' || property?.kind !== 'number') return [total];
  const other = (kind: 'sum' | 'average' | 'max') => ({ label: SUMMARY_LABELS[kind], text: summarize(page, entries, { property: property.id, kind }).text });
  return [total, ...(['sum', 'average', 'max'] as const).filter((kind) => kind !== measure.kind).slice(0, 2).map(other), { label: 'Elementos', text: formatNumber(entries.length) }];
}

/** Two figures of each entry, one against the other. When both have a good end, `front` marks those that no other beats at once in both. */
function scatter(page: WorkspacePage, view: DatabaseView, entries: readonly PageEntry[], empty: Pick<Chart, 'style' | 'by' | 'groups' | 'panels' | 'tiles' | 'hidden'>): Chart {
  const numbers = (page.fields ?? []).flatMap((field) => { const property = findProperty(page, field.id)!; return property.kind === 'number' ? [property] : []; });
  const [x, y] = [findProperty(page, view.chart?.x) ?? numbers.find((item) => item.id !== view.chart?.y), findProperty(page, view.chart?.y)];
  const other = y ?? numbers.find((item) => item.id !== x?.id);
  if (!x || !other) return { ...empty, name: 'Dispersión', problem: 'Hacen falta dos propiedades numéricas: una para cada eje.' };
  const colorBy = findProperty(page, view.colorBy);
  const kinds = colorBy ? groupEntries(page, entries, colorBy.id, true) : [];
  const list = entries.flatMap((entry): ChartDot[] => {
    const [a, b] = [propertyValue(page, entry, x), propertyValue(page, entry, other)];
    if (typeof a !== 'number' || typeof b !== 'number') return [];
    const kind = kinds.find((group) => group.entries.includes(entry));
    return [{ id: entry.id, name: entry.title || 'Sin título', x: a, y: b, xText: formatNumber(a, x.field), yText: formatNumber(b, other.field), ...(kind ? { group: kind.name, color: kind.color } : {}) }];
  }).slice(0, 1_000);
  const [goodX, goodY] = [x.field?.better, other.field?.better];
  if (goodX && goodY && view.chart?.highlight !== false) {
    const beats = (left: ChartDot, right: ChartDot) => {
      const [dx, dy] = [(left.x - right.x) * (goodX === 'higher' ? 1 : -1), (left.y - right.y) * (goodY === 'higher' ? 1 : -1)];
      return dx >= 0 && dy >= 0 && dx + dy > 0;
    };
    for (const dot of list) dot.front = !list.some((rival) => beats(rival, dot));
  }
  const axis = (property: Property): ChartAxis => ({ name: property.name, look: property.type === 'rating' ? undefined : property.field, better: property.field?.better });
  return {
    ...empty, name: `${other.name} frente a ${x.name}`, by: x.name, dots: { x: axis(x), y: axis(other), list, legend: kinds.map(({ name, color }) => ({ name, color })) },
    ...(list.length ? {} : { problem: `Ningún elemento tiene a la vez «${x.name}» y «${other.name}».` }),
  };
}

// ---- Axes

/** Round marks that cover the values. `zero` keeps the start of the scale at nothing, as bars need. */
export function axisOf(low: number, high: number, zero: boolean, wanted = 5): { min: number; max: number; ticks: number[] } {
  // Lines and dots may start further up when the values are all far from zero.
  let [min, max] = [zero || (low >= 0 && low <= high * .5) ? Math.min(0, low) : low, zero || (high <= 0 && high >= low * .5) ? Math.max(0, high) : high];
  if (min === max) { max = max === 0 ? 1 : max + Math.abs(max) * .1; if (!zero && min !== 0) min -= Math.abs(min) * .1; }
  const rough = (max - min) / Math.max(1, wanted);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((unit) => unit * power).find((unit) => unit >= rough * .999)!;
  const [start, end] = [Math.floor(min / step + 1e-9), Math.ceil(max / step - 1e-9)];
  const ticks = Array.from({ length: end - start + 1 }, (_, index) => Number(((start + index) * step).toPrecision(12)));
  return { min: ticks[0], max: ticks.at(-1)!, ticks };
}
const shortFormats = new Map<string, Intl.NumberFormat>();
/** «120 mil», «45 %» or «1,5 M €»: figures for the side of a chart. */
export function tickText(value: number, look: Look): string {
  const unit = unitOf(look);
  const key = unit + (Math.abs(value) >= 10_000);
  let format = shortFormats.get(key);
  if (!format) {
    const options: Intl.NumberFormatOptions = { maximumFractionDigits: 2, ...(Math.abs(value) >= 10_000 ? { notation: 'compact', maximumFractionDigits: 1 } : {}), ...(unit.startsWith('currency') ? { style: 'currency', currency: unit.slice(9), minimumFractionDigits: 0 } : unit === 'percent' ? { style: 'percent' } : {}) };
    shortFormats.set(key, format = new Intl.NumberFormat('es-ES', options));
  }
  // Browsers disagree on the space between «M» and the currency.
  const text = format.formatToParts(unit === 'percent' ? value / 100 : value).map((part, index, all) => part.type === 'currency' && all[index - 1]?.type === 'compact' ? '\u00a0' + part.value : part.value).join('');
  return text + (unit.startsWith('number ') && look?.unit ? '\u00a0' + look.unit : '');
}

/** What the chart says, as figures. */
export function chartFigures(chart: Chart): Record<string, unknown> {
  if (chart.problem) return { style: chart.style, problem: chart.problem };
  if (chart.dots) return { style: chart.style, x: chart.dots.x.name, y: chart.dots.y.name, points: chart.dots.list.slice(0, 200).map(({ name, group, x, y, front }) => ({ name, ...(group ? { group } : {}), x, y, ...(front ? { best: true } : {}) })) };
  return {
    style: chart.style, ...(chart.tiles.length ? { summary: chart.tiles.map(({ label, text, note }) => ({ label, text, ...(note ? { note } : {}) })) } : {}),
    ...(chart.panels.length ? { by: chart.by, ...(chart.baseline ? { baseline: chart.baseline } : {}), ...(chart.hidden ? { groupsNotShown: chart.hidden } : {}), panels: chart.panels.map((panel) => ({
      ...(chart.panels.length > 1 ? { name: panel.name } : {}), series: panel.series.map((series) => ({ name: series.name, values: Object.fromEntries(series.values.map((value, index) => [chart.groups[index].name, value.text + (value.change ? ` (${value.change.text})` : '') + (value.best ? ' ★' : '')])) })),
    })) } : {}),
  };
}
