import type { BoardStage, BoardStatus, DatabaseField, DatabaseProperty, FieldOption, FieldType, PageEntry, NamedTone, Tone, WorkspacePage } from '../workspace/types';
import { evaluateFormula, type FormulaValue } from './formula.js';

/** What a board or table knows about its properties: built-in ones and those made by the user are read in the same way. */
export type PropertyKind = 'text' | 'number' | 'choice' | 'choices' | 'date' | 'checkbox' | 'image';
export type PropertyId = 'title' | DatabaseProperty | (string & {});
export interface Property { id: PropertyId; name: string; kind: PropertyKind; type: FieldType | 'title' | DatabaseProperty; field?: DatabaseField }
export interface Choice { id: string; name: string; color?: Tone }

export const TONES: readonly NamedTone[] = ['gray', 'brown', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'red'];
const TONE_LABELS: Record<NamedTone, string> = {
  gray: 'Gris', brown: 'Marrón', orange: 'Naranja', yellow: 'Amarillo', green: 'Verde', teal: 'Turquesa', blue: 'Azul', purple: 'Morado', pink: 'Rosa', red: 'Rojo',
};
/** In this order neighbours stay apart, also for those who confuse some colours. */
export const STRONG_TONES: readonly Tone[] = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263', '#12b5d6', '#8bbf1f'];
export const PASTEL_TONES: readonly Tone[] = ['#a9d3ff', '#ffc9a3', '#a0e7dc', '#ffe08a', '#ffb3d1', '#b5ecb5', '#d3c2ff', '#ffb0b0', '#a8ecf7', '#d9ee9c'];
/** Colours by name come from earlier versions. This is the strong tone each one looks like, so that a new choice does not repeat it. */
const NAMED_AS: Partial<Record<Tone, Tone>> = { blue: '#338ced', orange: '#e76624', teal: '#00a888', yellow: '#d28e05', pink: '#e24d8b', green: '#0aac23', purple: '#9887ef', red: '#eb6263', brown: '#ad8156', gray: '#85858c' };
export const hexTone = (tone: Tone): Tone => NAMED_AS[tone] ?? tone;
export const isTone = (value: unknown): value is Tone => TONES.includes(value as NamedTone) || (typeof value === 'string' && /^#[\da-f]{6}$/.test(value));
export function readTone(value: unknown): Tone { const color = typeof value === 'string' ? value.trim().toLowerCase() : value; return isTone(color) ? color : 'gray'; }
export const toneLabel = (tone: Tone): string => TONE_LABELS[tone as NamedTone] ?? tone;
export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Texto', number: 'Número', currency: 'Precio', percent: 'Porcentaje', progress: 'Progreso', rating: 'Valoración', checkbox: 'Casilla', select: 'Selección',
  multiselect: 'Selección múltiple', date: 'Fecha', url: 'Enlace', email: 'Correo', phone: 'Teléfono', image: 'Imagen', formula: 'Fórmula',
};
export const FIELD_TYPES = Object.keys(FIELD_TYPE_LABELS) as FieldType[];
export const CURRENCIES = ['EUR', 'USD', 'GBP', 'MXN', 'ARS', 'COP', 'CLP', 'PEN', 'UYU', 'BRL', 'MAD', 'CHF', 'JPY', 'CNY', 'CAD', 'AUD'];
export const BUILT_IN_LABELS: Record<'title' | DatabaseProperty, string> = {
  title: 'Nombre', content: 'Descripción', status: 'Estado', priority: 'Prioridad', due: 'Fecha', tags: 'Etiquetas',
};
const BUILT_IN_KINDS: Record<'title' | DatabaseProperty, PropertyKind> = { title: 'text', content: 'text', status: 'choice', priority: 'choice', due: 'date', tags: 'choices' };
export const BUILT_IN_IDS = Object.keys(BUILT_IN_LABELS) as ('title' | DatabaseProperty)[];
const NUMERIC: ReadonlySet<string> = new Set(['number', 'currency', 'percent', 'progress', 'rating', 'formula']);

const DEFAULT_STAGES: readonly BoardStage[] = [
  { id: 'Por hacer', name: 'Por hacer', color: 'orange', status: 'Por hacer' },
  { id: 'En curso', name: 'En curso', color: 'blue', status: 'En curso' },
  { id: 'Hecho', name: 'Hecho', color: 'green', status: 'Hecho' },
];
const PRIORITIES: readonly FieldOption[] = [
  { id: 'Baja', name: 'Baja', color: 'teal' }, { id: 'Media', name: 'Media', color: 'blue' }, { id: 'Alta', name: 'Alta', color: 'orange' }, { id: 'Urgente', name: 'Urgente', color: 'red' },
];

export const fold = (value: string): string => value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
export const isNumericField = (field: Pick<DatabaseField, 'type'> | undefined): boolean => Boolean(field && NUMERIC.has(field.type));

/** Percentages are kept out of a hundred, as they are typed. */
const isPercentage = (field: DatabaseField | undefined): boolean => field?.type === 'percent' || field?.type === 'progress' || (field?.type === 'formula' && field.format === 'percent');

export function kindOfField(type: FieldType): PropertyKind {
  if (NUMERIC.has(type)) return 'number';
  if (type === 'select') return 'choice';
  if (type === 'multiselect') return 'choices';
  if (type === 'date' || type === 'checkbox' || type === 'image') return type;
  return 'text';
}
export function pageProperties(page: Pick<WorkspacePage, 'fields' | 'database'>): Property[] {
  return [
    ...BUILT_IN_IDS.map((id): Property => ({ id, name: page.database?.labels?.[id] || BUILT_IN_LABELS[id], kind: BUILT_IN_KINDS[id], type: id })),
    ...(page.fields ?? []).map((field): Property => ({ id: field.id, name: field.name, kind: kindOfField(field.type), type: field.type, field })),
  ];
}
export function findProperty(page: Pick<WorkspacePage, 'fields' | 'database'>, id: string | undefined): Property | undefined {
  return id === undefined ? undefined : pageProperties(page).find((property) => property.id === id);
}

export function pageStages(page: Pick<WorkspacePage, 'database'>): readonly BoardStage[] {
  return page.database?.stages?.length ? page.database.stages : DEFAULT_STAGES;
}
/** An entry whose status changed elsewhere falls into the first column with that meaning. */
export function entryStage(page: Pick<WorkspacePage, 'database'>, entry: Pick<PageEntry, 'status' | 'stage'>): BoardStage {
  const stages = pageStages(page);
  return stages.find((stage) => stage.id === entry.stage && stage.status === entry.status) ?? stages.find((stage) => stage.status === entry.status) ?? stages[0];
}
export function applyStage(page: Pick<WorkspacePage, 'database'>, entry: PageEntry, id: string): boolean {
  const stage = pageStages(page).find((item) => item.id === id);
  if (!stage) return false;
  applyStatus(entry, stage.status);
  if (page.database?.stages?.length) entry.stage = stage.id;
  return true;
}
export function pagePriorities(page: Pick<WorkspacePage, 'database'>): readonly FieldOption[] {
  return page.database?.priorities?.length ? page.database.priorities : PRIORITIES;
}
/** Checklists read `done` and boards read `status`; both describe the same thing. */
export function applyStatus(entry: PageEntry, status: BoardStatus): void {
  entry.status = status;
  entry.done = status === 'Hecho';
}

export function tagsOf(entry: Pick<PageEntry, 'tags' | 'tag'>): string[] {
  const tags = entry.tags?.filter((tag) => tag.trim()) ?? [];
  return tags.length ? tags : entry.tag?.trim() ? [entry.tag.trim()] : [];
}
export function tagTone(page: Pick<WorkspacePage, 'database'>, tag: string): Tone | undefined {
  return page.database?.tagColors?.find((item) => item.name === tag)?.color;
}
export function optionIds(value: unknown): string[] {
  return typeof value === 'string' ? value.split(',').filter(Boolean) : [];
}

/** The choices of a property, in the order the user gave them. */
export function propertyChoices(page: WorkspacePage, property: Property): Choice[] {
  if (property.type === 'status') return pageStages(page).map(({ id, name, color }) => ({ id, name, color }));
  if (property.type === 'priority') return [...pagePriorities(page)];
  if (property.type === 'tags') {
    const names = new Set(page.tagOptions ?? []);
    const collect = (entries: readonly PageEntry[]) => { for (const entry of entries) { tagsOf(entry).forEach((tag) => names.add(tag)); collect(entry.subtasks ?? []); } };
    collect(page.entries);
    return [...names].sort((left, right) => left.localeCompare(right, 'es')).map((name) => ({ id: name, name, color: tagTone(page, name) }));
  }
  return property.field?.options ?? [];
}

export type PropertyValue = string | number | boolean | string[] | null;
export function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || !value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** The value as data: numbers are numbers, choices are their ids and an empty property is null. */
export function propertyValue(page: WorkspacePage, entry: PageEntry, property: Property, visiting: readonly string[] = []): PropertyValue {
  switch (property.type) {
    case 'title': return entry.title || null;
    case 'content': return entry.content ? plainText(entry.content) || null : null;
    case 'status': return entryStage(page, entry).id;
    case 'priority': return pagePriorities(page).some((choice) => choice.id === entry.priority) ? entry.priority! : null;
    case 'due': return entry.due || null;
    case 'tags': return tagsOf(entry);
  }
  const field = property.field!;
  const raw = entry.fields?.[field.id];
  if (field.type === 'formula') return formulaValue(page, entry, field, visiting);
  if (property.kind === 'number') return toNumber(raw);
  if (field.type === 'checkbox') return raw === true;
  if (field.type === 'select') { const [id] = optionIds(raw); return field.options?.some((option) => option.id === id) ? id : null; }
  if (field.type === 'multiselect') return optionIds(raw).filter((id) => field.options?.some((option) => option.id === id));
  return typeof raw === 'string' && raw.trim() ? raw : null;
}

function formulaValue(page: WorkspacePage, entry: PageEntry, field: DatabaseField, visiting: readonly string[]): PropertyValue {
  if (!field.formula || visiting.includes(field.id)) return null;
  const properties = pageProperties(page);
  try {
    const result = evaluateFormula(field.formula, (id): FormulaValue => {
      const property = properties.find((item) => item.id === id);
      if (!property) throw new Error(`No existe la propiedad ${id}.`);
      const value = propertyValue(page, entry, property, [...visiting, field.id]);
      if (value === null) return null;
      // Writing price * (1 + tax) is only natural when 21 % counts as 0.21.
      if (typeof value === 'number') return isPercentage(property.field) ? value / 100 : value;
      if (typeof value === 'boolean') return value;
      const choices = property.kind === 'choice' || property.kind === 'choices' ? propertyChoices(page, property) : [];
      return (Array.isArray(value) ? value : [value]).map((item) => choices.find((choice) => choice.id === item)?.name ?? item).join(', ');
    });
    return typeof result === 'number' && isPercentage(field) ? Number((result * 100).toPrecision(14)) : result;
  } catch { return null; }
}

function plainText(content: string): string {
  return content.replace(/^knote-rich-v1:/, '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;/g, "'").replace(/&amp;/gi, '&').replace(/\s+/g, ' ').trim();
}

const formatters = new Map<string, Intl.NumberFormat>();
function numberFormat(options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = JSON.stringify(options);
  let formatter = formatters.get(key);
  if (!formatter) formatters.set(key, formatter = new Intl.NumberFormat('es-ES', { useGrouping: 'always' as never, ...options }));
  return formatter;
}
type NumberLook = Pick<DatabaseField, 'type' | 'currency' | 'decimals' | 'format' | 'unit'>;
export function formatNumber(value: number, field?: NumberLook): string {
  const type = field?.type === 'formula' ? field.format ?? 'number' : field?.type;
  const digits = field?.decimals === undefined ? undefined : { minimumFractionDigits: field.decimals, maximumFractionDigits: field.decimals };
  if (type === 'currency') {
    const options = { style: 'currency', currency: field?.currency ?? 'EUR', ...digits } as const;
    try { return numberFormat(options).format(value); } catch { return numberFormat({ ...options, currency: 'EUR' }).format(value); }
  }
  if (type === 'percent' || type === 'progress') return numberFormat({ style: 'percent', maximumFractionDigits: 2, ...digits }).format(value / 100);
  return numberFormat({ maximumFractionDigits: 2, ...digits }).format(value) + (field?.unit ? '\u00a0' + field.unit : '');
}
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const dayFormat = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
export function formatDay(value: string): string {
  const match = DAY.exec(value);
  return match ? dayFormat.format(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12)) : value;
}

/** The value as people read it. Empty properties give an empty text. */
export function propertyText(page: WorkspacePage, entry: PageEntry, property: Property): string {
  const value = propertyValue(page, entry, property);
  if (value === null) return '';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (typeof value === 'number') return property.type === 'rating' ? `${value} / 5` : formatNumber(value, property.field);
  if (property.kind === 'choice' || property.kind === 'choices') {
    const choices = propertyChoices(page, property);
    return (Array.isArray(value) ? value : [value]).map((id) => choices.find((choice) => choice.id === id)?.name ?? id).join(', ');
  }
  return property.kind === 'date' ? formatDay(String(value)) : String(value);
}
/** Everything that can be searched in an entry. */
export function entryText(page: WorkspacePage, entry: PageEntry): string {
  return fold(pageProperties(page).filter((property) => !['checkbox', 'image'].includes(property.kind)).map((property) => propertyText(page, entry, property)).join(' '));
}

/** Writes a value coming from a cell, a dragged card or a file. An empty text clears it. */
export function setPropertyValue(page: WorkspacePage, entry: PageEntry, property: Property, value: string | number | boolean | readonly string[]): boolean {
  const text = Array.isArray(value) ? value.join(',') : String(value).trim();
  switch (property.type) {
    case 'title': entry.title = text; return true;
    case 'content': entry.content = text; return true;
    case 'status': return applyStage(page, entry, text);
    case 'priority':
      if (text && !pagePriorities(page).some((choice) => choice.id === text)) return false;
      entry.priority = (text || undefined) as PageEntry['priority'];
      return true;
    case 'due': entry.due = text || undefined; return true;
    case 'tags': {
      const tags = [...new Set((Array.isArray(value) ? value as readonly string[] : text.split(',')).map((tag) => tag.trim()).filter(Boolean))].slice(0, 12);
      entry.tags = tags;
      entry.tag = tags[0];
      return true;
    }
  }
  const field = property.field;
  if (!field || field.type === 'formula') return false;
  const next: Record<string, string | boolean> = { ...entry.fields };
  if (field.type === 'checkbox') next[field.id] = value === true || value === 'true';
  else if (!text) delete next[field.id];
  else {
    if (property.kind === 'number' && toNumber(text) === null) return false;
    next[field.id] = field.type === 'rating' ? String(Math.max(0, Math.min(5, Math.round(Number(text))))) : field.type === 'progress' ? String(Math.max(0, Math.min(100, Number(text)))) : text;
  }
  entry.fields = next;
  return true;
}

/** Reads «1.234,50 €», «1,234.50» or «20 %» as a number. */
export function parseNumber(text: string): number | null {
  const clean = text.replace(/[^\d.,-]/g, '');
  if (!/\d/.test(clean)) return null;
  // 1.234 groups thousands, as it is written in Spanish; 0.125 and 3.75 cannot.
  if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(clean)) return toNumber(clean.replace(/\./g, ''));
  const comma = clean.lastIndexOf(',');
  const dot = clean.lastIndexOf('.');
  let plain: string;
  if (comma >= 0 && dot >= 0) plain = comma > dot ? clean.replace(/\./g, '').replace(',', '.') : clean.replace(/,/g, '');
  else if (comma >= 0) plain = clean.indexOf(',') === comma ? clean.replace(',', '.') : clean.replace(/,/g, '');
  else plain = clean.indexOf('.') === dot ? clean : clean.replace(/\./g, '');
  return toNumber(plain);
}
export const safeLink = (value: string): string | null => {
  const address = /^[a-z][a-z\d+.-]*:/i.test(value) ? value : 'https://' + value;
  try { const url = new URL(address); return ['http:', 'https:'].includes(url.protocol) ? url.href : null; } catch { return null; }
};
