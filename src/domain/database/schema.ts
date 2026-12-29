import type { BoardStage, BoardStatus, DatabaseField, DatabaseSettings, FieldOption, FieldType, Tone, WorkspacePage } from '../workspace/types';
import { walkTasks } from '../workspace/task-tree.js';
import { compileFormula, displayFormula } from './formula.js';
import { BUILT_IN_IDS, FIELD_TYPES, fold, optionIds, pageProperties, pageStages, parseNumber, TONES } from './properties.js';
import { forgetProperty } from './views.js';

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const STATUSES: readonly BoardStatus[] = ['Por hacer', 'En curso', 'Hecho'];
const tone = (value: unknown): Tone => TONES.includes(value as Tone) ? value as Tone : 'gray';

/** Reads the properties stored by this or another version. */
export function normalizeFields(value: unknown): DatabaseField[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.flatMap((raw: unknown): DatabaseField[] => {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !/^field-[\w-]+$/.test(raw.id) || typeof raw.name !== 'string' || !FIELD_TYPES.includes(raw.type as FieldType)) return [];
    const type = raw.type as FieldType;
    const options = Array.isArray(raw.options) ? raw.options.flatMap((option: unknown): FieldOption[] => isRecord(option) && typeof option.id === 'string' && /^[\w-]+$/.test(option.id) && typeof option.name === 'string'
      ? [{ id: option.id, name: option.name, color: tone(option.color) }] : []) : undefined;
    return [{
      id: raw.id, name: raw.name, type, ...(options ? { options } : {}),
      ...(typeof raw.currency === 'string' && /^[A-Z]{3}$/.test(raw.currency) ? { currency: raw.currency } : {}),
      ...(Number.isInteger(raw.decimals) && Number(raw.decimals) >= 0 && Number(raw.decimals) <= 6 ? { decimals: Number(raw.decimals) } : {}),
      ...(typeof raw.formula === 'string' ? { formula: raw.formula } : {}),
      ...(['number', 'currency', 'percent'].includes(String(raw.format)) ? { format: raw.format as DatabaseField['format'] } : {}),
    }];
  });
}
export function normalizeSettings(value: unknown): DatabaseSettings | undefined {
  if (!isRecord(value)) return undefined;
  const seen = new Set<string>();
  const stages = (Array.isArray(value.stages) ? value.stages : []).flatMap((raw: unknown): BoardStage[] => {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id || seen.has(raw.id) || typeof raw.name !== 'string' || !STATUSES.includes(raw.status as BoardStatus)) return [];
    seen.add(raw.id);
    return [{ id: raw.id, name: raw.name, color: tone(raw.color), status: raw.status as BoardStatus, ...(Number.isInteger(raw.limit) && Number(raw.limit) > 0 ? { limit: Number(raw.limit) } : {}) }];
  }).slice(0, 30);
  const labels = isRecord(value.labels) ? Object.fromEntries(BUILT_IN_IDS.flatMap((id) => { const label = (value.labels as Record<string, unknown>)[id]; return typeof label === 'string' && label.trim() ? [[id, label.slice(0, 120)]] : []; })) : {};
  const tagColors = (Array.isArray(value.tagColors) ? value.tagColors : []).flatMap((raw: unknown) => isRecord(raw) && typeof raw.name === 'string' ? [{ name: raw.name, color: tone(raw.color) }] : []);
  return { ...(stages.length ? { stages } : {}), ...(Object.keys(labels).length ? { labels } : {}), ...(tagColors.length ? { tagColors } : {}) };
}

/** Every meaning needs a column: without one, finished entries would have nowhere to be. */
export function stagesProblem(stages: readonly BoardStage[]): string | null {
  if (stages.some((stage) => !stage.name.trim())) return 'Todas las columnas necesitan un nombre.';
  if (new Set(stages.map((stage) => fold(stage.name))).size !== stages.length) return 'Hay dos columnas con el mismo nombre.';
  if (!stages.some((stage) => stage.status !== 'Hecho')) return 'Hace falta al menos una columna para lo pendiente.';
  if (!stages.some((stage) => stage.status === 'Hecho')) return 'Hace falta al menos una columna para lo terminado.';
  return null;
}
/** Saves the columns and keeps every entry in the one it was, or in the nearest with the same meaning. */
export function setStages(page: WorkspacePage, stages: BoardStage[]): void {
  const before = pageStages(page);
  const places = new Map([...walkTasks(page.entries)].map((entry) => [entry, before.find((stage) => stage.id === entry.stage && stage.status === entry.status) ?? before.find((stage) => stage.status === entry.status)]));
  page.database = { ...page.database, stages };
  for (const [entry, former] of places) {
    const kept = stages.find((stage) => stage.id === former?.id) ?? stages.find((stage) => stage.status === entry.status) ?? stages.find((stage) => stage.status !== 'Hecho') ?? stages[0];
    entry.stage = kept.id;
    entry.status = kept.status;
    entry.done = kept.status === 'Hecho';
  }
}

export function nextTone(options: readonly { color?: Tone }[]): Tone {
  const cycle: Tone[] = ['blue', 'green', 'orange', 'purple', 'pink', 'yellow', 'teal', 'red', 'brown', 'gray'];
  return cycle.find((color) => !options.some((option) => option.color === color)) ?? cycle[options.length % cycle.length];
}
/** Finds an option by id or name, and creates it when it is new. */
export function ensureOption(field: DatabaseField, name: string, makeId: () => string): string {
  const options = field.options ??= [];
  const known = options.find((option) => option.id === name) ?? options.find((option) => fold(option.name) === fold(name));
  if (known) return known.id;
  const option: FieldOption = { id: 'option-' + makeId(), name: name.trim().slice(0, 120), color: nextTone(options) };
  options.push(option);
  return option.id;
}

/** Changes the type of a property and converts the values that make sense in the new one. */
export function convertField(page: WorkspacePage, field: DatabaseField, type: FieldType, makeId: () => string): void {
  if (field.type === type) return;
  const former = { ...field };
  const isChoice = (value: FieldType) => value === 'select' || value === 'multiselect';
  field.type = type;
  if (!isChoice(type)) delete field.options;
  if (type !== 'formula') { delete field.formula; delete field.format; }
  if (!['currency', 'formula'].includes(type)) delete field.currency;
  if (isChoice(type)) field.options ??= [];
  for (const entry of walkTasks(page.entries)) {
    const raw = entry.fields?.[field.id];
    if (raw === undefined) continue;
    const values = { ...entry.fields };
    const text = isChoice(former.type) ? optionIds(raw).map((id) => former.options?.find((option) => option.id === id)?.name ?? '').filter(Boolean).join(', ') : typeof raw === 'boolean' ? (raw ? 'Sí' : '') : raw;
    let next: string | boolean | null = text || null;
    if (isChoice(former.type) && isChoice(type)) next = type === 'select' ? optionIds(raw)[0] ?? null : raw as string;
    else if (type === 'formula') next = null;
    else if (type === 'checkbox') next = /^(sí|si|true|x|1|yes|verdadero)$/i.test(text.trim());
    else if (['number', 'currency', 'percent', 'progress', 'rating'].includes(type)) {
      const number = former.type === 'text' ? parseNumber(text) : Number.isFinite(Number(text)) && text.trim() ? Number(text) : null;
      next = number === null ? null : String(type === 'rating' ? Math.max(0, Math.min(5, Math.round(number))) : type === 'progress' ? Math.max(0, Math.min(100, number)) : number);
    } else if (isChoice(type)) next = text ? (type === 'select' ? [text] : text.split(',')).map((name) => name.trim()).filter(Boolean).map((name) => ensureOption(field, name, makeId)).join(',') : null;
    else if (type === 'date') next = toDay(text);
    if (next === null || next === '') delete values[field.id];
    else values[field.id] = next;
    entry.fields = values;
  }
}
/** Accepts 2027-03-01, 1/3/2027 and 01-03-27. */
export function toDay(text: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text.trim());
  const local = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(text.trim());
  const [year, month, day] = iso ? [iso[1], iso[2], iso[3]].map(Number) : local ? [Number(local[3].length === 2 ? '20' + local[3] : local[3]), Number(local[2]), Number(local[1])] : [0, 0, 0];
  const date = new Date(Date.UTC(year, month - 1, day));
  return year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : null;
}

export function removeField(page: WorkspacePage, id: string): void {
  page.fields = page.fields?.filter((field) => field.id !== id);
  for (const entry of walkTasks(page.entries)) if (entry.fields && id in entry.fields) { const { [id]: _gone, ...rest } = entry.fields; entry.fields = rest; }
  page.views?.forEach((view) => forgetProperty(view, id));
}
export function formulaText(page: WorkspacePage, field: DatabaseField): string {
  return displayFormula(field.formula ?? '', pageProperties(page));
}
export function readFormula(page: Pick<WorkspacePage, 'fields' | 'database'>, text: string): string {
  return compileFormula(text, pageProperties(page));
}

/** Tables that people keep in a spreadsheet: comma, semicolon or tab, with quoted texts. */
export function parseCsv(source: string): string[][] {
  const text = source.replace(/^\uFEFF/, '');
  const [first] = text.split(/\r?\n/, 1);
  const separator = [';', '\t', ','].map((mark) => ({ mark, count: first.split(mark).length })).sort((left, right) => right.count - left.count)[0].mark;
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) { if (char !== '"') cell += char; else if (text[index + 1] === '"') { cell += '"'; index += 1; } else quoted = false; }
    else if (char === '"' && !cell) quoted = true;
    else if (char === separator) { rows.at(-1)!.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') { if (char === '\r' && text[index + 1] === '\n') index += 1; rows.at(-1)!.push(cell); cell = ''; rows.push([]); }
    else cell += char;
  }
  rows.at(-1)!.push(cell);
  return rows.map((row) => row.map((value) => value.trim())).filter((row) => row.some(Boolean));
}
export function writeCsv(rows: readonly (readonly string[])[]): string {
  // A cell that starts like a formula would be run by the spreadsheet that opens it.
  const safe = (value: string) => /^[=+@\t\r]|^-(?!\d)/.test(value) ? "'" + value : value;
  return '\uFEFF' + rows.map((row) => row.map((value) => { const text = safe(value); return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; }).join(';')).join('\r\n');
}
/** The type that suits a column of a file. */
export function guessFieldType(values: readonly string[]): { type: FieldType; currency?: string } {
  const filled = values.filter(Boolean);
  if (!filled.length) return { type: 'text' };
  const every = (test: (value: string) => boolean) => filled.every(test);
  if (every((value) => /^(sí|si|no|true|false)$/i.test(value))) return { type: 'checkbox' };
  const number = (value: string) => /^[-+]?[\d.,\s]+$/.test(value) && parseNumber(value) !== null;
  if (every(number)) return { type: 'number' };
  for (const [mark, currency] of [['€', 'EUR'], ['$', 'USD'], ['£', 'GBP']]) if (every((value) => value.includes(mark) && number(value.replace(mark, '')))) return { type: 'currency', currency };
  if (every((value) => value.endsWith('%') && number(value.slice(0, -1)))) return { type: 'percent' };
  if (every((value) => toDay(value) !== null)) return { type: 'date' };
  if (every((value) => /^https?:\/\/\S+$/i.test(value))) return { type: 'url' };
  if (every((value) => /^\S+@\S+\.\S+$/.test(value))) return { type: 'email' };
  if (filled.length >= 4 && every((value) => value.length <= 40) && new Set(filled).size <= Math.min(12, filled.length / 2)) return { type: 'select' };
  return { type: 'text' };
}
