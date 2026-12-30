import { randomUUID } from 'node:crypto';
import { BOARD_STATUSES } from '../../src/domain/workspace/constants.js';
import { taskPath, walkTasks } from '../../src/domain/workspace/task-tree.js';
import type { BoardStatus, DatabaseField, PageEntry, PageSubtask, WorkspacePage } from '../../src/domain/workspace/types.js';
import { contentMarkdown, contentText, markdownToContent } from './markdown.js';
import { applyStage, entryStage, fold, kindOfField, optionIds, pagePriorities, pageProperties, pageStages, parseNumber, propertyText, propertyValue, safeLink, type Property } from '../../src/domain/database/properties.js';
import { toDay } from '../../src/domain/database/schema.js';
import { ALIASES, ensureOption, findField, resolveColumn, resolvePriority } from './database.js';
import { ToolError } from './errors.js';

export const ENTRY_PAGES: ReadonlySet<string> = new Set(['board', 'database', 'calendar', 'tasks']);
const SUBTASK_LIMIT = 100;

export type FieldInput = string | number | boolean | string[] | null;
export interface EntryInput {
  title?: string; /** The name of a status of the page, or what it means. */ status?: string; done?: boolean; priority?: string | null; due?: string | null; tags?: string[];
  fields?: Record<string, FieldInput>; column?: string; content?: string; icon?: string | null; iconColor?: string | null;
}
export interface NewEntry extends EntryInput { title: string; subtasks?: (EntryInput & { title: string })[] }

export function requireEntries(page: WorkspacePage): void {
  if (!ENTRY_PAGES.has(page.type)) throw new ToolError(`«${page.title}» es de tipo ${page.type} y no contiene tareas ni filas.`);
}
export function entryTags(entry: PageEntry): string[] {
  const tags = entry.tags?.filter((tag) => tag.trim()) ?? [];
  return tags.length ? tags : entry.tag?.trim() ? [entry.tag.trim()] : [];
}
export function findEntry(page: WorkspacePage, id: string): { entry: PageEntry; siblings: PageEntry[]; path: PageEntry[] } {
  const path = taskPath(page.entries, id);
  const entry = path.at(-1);
  if (!entry) throw new ToolError(`No hay ninguna tarea o fila ${id} en «${page.title}».`);
  return { entry, path, siblings: path.length > 1 ? path.at(-2)!.subtasks! : page.entries };
}

/** What people and assistants also call each status and priority. */
const STATUS_WORDS: Record<string, BoardStatus> = {
  pendiente: 'Por hacer', todo: 'Por hacer', 'to do': 'Por hacer', 'not started': 'Por hacer', backlog: 'Por hacer', 'sin empezar': 'Por hacer',
  'en progreso': 'En curso', 'en proceso': 'En curso', haciendo: 'En curso', 'in progress': 'En curso', doing: 'En curso',
  completado: 'Hecho', completada: 'Hecho', terminado: 'Hecho', terminada: 'Hecho', finalizado: 'Hecho', hecha: 'Hecho', done: 'Hecho', completed: 'Hecho',
};
/** «120 ms» in a property in milliseconds is 120. Another unit is not guessed. */
function withoutUnit(field: DatabaseField, text: string): string {
  const units = [field.unit, field.currency, ...(field.type === 'currency' ? [{ EUR: 'euros', USD: 'US$', GBP: '£' }[field.currency ?? 'EUR']] : []), ...(field.type === 'rating' ? ['/ 5', '/5', 'estrellas'] : [])];
  const unit = units.find((item) => item && text.length > item.length && fold(text).endsWith(fold(item)));
  return unit ? text.slice(0, -unit.length).trim() : text;
}
/** Built-in properties are also understood among the custom ones, by any of their names. */
function builtInInput(page: WorkspacePage, name: string, value: FieldInput): EntryInput | null {
  const property = pageProperties(page).find((item) => !item.field && fold(item.name) === fold(name)) ?? pageProperties(page).find((item) => !item.field && item.id === (ALIASES[fold(name)] ?? name));
  if (!property) return null;
  const text = Array.isArray(value) ? value.join(', ') : value === null ? '' : String(value).trim();
  switch (property.type) {
    case 'title': return { title: text };
    case 'content': return { content: text };
    case 'status': return { status: text };
    case 'priority': return { priority: text || null };
    case 'tags': return { tags: Array.isArray(value) ? value : text.split(',') };
    default: { const day = text ? toDay(text) : null; if (text && !day) throw new ToolError(`«${property.name}» es una fecha (AAAA-MM-DD), y «${text.slice(0, 80)}» no lo es.`); return { due: day }; }
  }
}

/** Reads a value the way a person would write it, and says what is wrong instead of saving something the page cannot show. */
function fieldValue(field: DatabaseField, value: Exclude<FieldInput, null>): string | boolean | null {
  const wrong = (reason: string) => new ToolError(`«${field.name}» ${reason}, y «${String(value).slice(0, 80)}» no lo es.`);
  if (field.type === 'formula') throw new ToolError(`«${field.name}» se calcula sola: cambia las propiedades que usa, o su fórmula con update_database.`);
  if (field.type === 'checkbox') {
    if (typeof value !== 'boolean') throw new ToolError(`«${field.name}» es una casilla: usa true o false.`);
    return value;
  }
  if (field.type === 'multiselect') return [...new Set((Array.isArray(value) ? value : String(value).split(',')).map((item) => item.trim()).filter(Boolean).map((item) => ensureOption(field, item, randomUUID)))].join(',') || null;
  if (Array.isArray(value) && value.length < 2) return value.length ? fieldValue(field, value[0]) : null;
  if (Array.isArray(value)) throw new ToolError(`«${field.name}» admite un solo valor.`);
  if (typeof value === 'boolean') throw new ToolError(`«${field.name}» no es una casilla.`);
  const text = String(value).trim();
  if (!text) return null;
  if (kindOfField(field.type) === 'number') {
    const bare = withoutUnit(field, text);
    // Written as a text, «1.200» is 1200 for some and 1,2 for others.
    if (typeof value === 'string' && /^-?[1-9]\d{0,2}\.\d{3}$/.test(bare)) throw new ToolError(`«${field.name}»: «${bare}» puede ser ${bare.replace('.', '')} o ${Number(bare)}. Pásalo como número, sin comillas.`);
    const number = Number.isFinite(Number(bare)) ? Number(bare) : /^[-+\d.,\s€$£%]+$/.test(bare) ? parseNumber(bare) : null;
    if (number === null) throw wrong(field.unit ? `es un número en ${field.unit}` : 'es un número');
    if (field.type === 'rating' && (number < 0 || number > 5)) throw new ToolError(`«${field.name}» va de 0 a 5.`);
    if (field.type === 'progress' && (number < 0 || number > 100)) throw new ToolError(`«${field.name}» va de 0 a 100.`);
    return String(field.type === 'rating' ? Math.round(number) : number);
  }
  if (field.type === 'select') return ensureOption(field, text, randomUUID);
  if (field.type === 'date') { const date = toDay(text); if (!date) throw wrong('es una fecha (AAAA-MM-DD)'); return date; }
  if (field.type === 'url' && !safeLink(text)) throw wrong('es un enlace');
  if (field.type === 'image' && !/^(https:\/\/\S+|knote-asset:[\da-fA-F-]{20,64})$/.test(text)) throw wrong('es una imagen (dirección https o knote-asset:<id> de upload_image)');
  return String(value);
}

function applyInput(page: WorkspacePage, entry: PageEntry, input: EntryInput): void {
  if (input.title !== undefined) entry.title = input.title.trim();
  // Checklists read `done` and boards read `status`; both describe the same thing.
  const named = input.status === undefined ? undefined : pageStages(page).find((stage) => fold(stage.name) === fold(input.status!));
  const meant = named ? undefined : BOARD_STATUSES.find((item) => fold(item) === fold(input.status ?? '')) ?? STATUS_WORDS[fold(input.status ?? '')];
  if (input.status !== undefined && !named && !meant) throw new ToolError(`«${page.title}» no tiene el estado «${input.status}». Estados: ${pageStages(page).map((stage) => stage.name).join(', ')}. Cámbialos con update_database, en choices.`);
  if (named) applyStage(page, entry, named.id);
  const status = meant ?? (named || input.done === undefined ? undefined : input.done ? 'Hecho' : entry.status === 'Hecho' ? 'Por hacer' : entry.status);
  if (status) { entry.status = status; entry.done = status === 'Hecho'; }
  if (input.column !== undefined) applyStage(page, entry, resolveColumn(page, input.column));
  if (input.priority !== undefined) { if (input.priority) entry.priority = resolvePriority(page, input.priority); else delete entry.priority; }
  if (input.due !== undefined) { if (input.due) entry.due = input.due; else delete entry.due; }
  if (input.icon !== undefined) { if (input.icon) entry.icon = input.icon; else delete entry.icon; }
  if (input.iconColor !== undefined) { if (input.iconColor) entry.iconColor = input.iconColor; else delete entry.iconColor; }
  if (input.content !== undefined) entry.content = markdownToContent(input.content);
  if (input.tags) {
    entry.tags = [...new Set(input.tags.map((tag) => tag.trim()).filter(Boolean))].slice(0, 12);
    if (entry.tags.length) entry.tag = entry.tags[0]; else delete entry.tag;
  }
  for (const [name, value] of Object.entries(input.fields ?? {})) {
    const own = page.fields?.some((item) => item.id === name || fold(item.name) === fold(name));
    const builtIn = own ? null : builtInInput(page, name, value);
    if (builtIn) { applyInput(page, entry, builtIn); continue; }
    const field = findField(page, name);
    const values = { ...entry.fields };
    const stored = value === null || value === '' ? null : fieldValue(field, value);
    if (stored === null) delete values[field.id]; else values[field.id] = stored;
    entry.fields = values;
  }
}

export function buildEntry(page: WorkspacePage, input: NewEntry): PageEntry {
  const entry: PageEntry = { id: randomUUID(), title: '', status: 'Por hacer', done: false, content: '', tags: [], subtasks: [] };
  applyInput(page, entry, input);
  entry.subtasks = (input.subtasks ?? []).map((subtask) => buildEntry(page, subtask) as PageSubtask);
  return entry;
}

function place(siblings: PageEntry[], entries: PageEntry[], position: number | undefined, nested: boolean): void {
  if (nested && siblings.length + entries.length > SUBTASK_LIMIT) throw new ToolError(`Cada tarea admite hasta ${SUBTASK_LIMIT} subtareas directas.`);
  siblings.splice(Math.min(position ?? siblings.length, siblings.length), 0, ...entries);
}

export function addEntries(page: WorkspacePage, inputs: NewEntry[], parentId?: string, position?: number): PageEntry[] {
  requireEntries(page);
  const entries = inputs.map((input) => buildEntry(page, input));
  const parent = parentId === undefined ? null : findEntry(page, parentId).entry;
  if (parent) parent.subtasks ??= [];
  place(parent ? parent.subtasks! : page.entries, entries, position, Boolean(parent));
  return entries;
}
/** Adds what is new and updates what is already there, going by the value of one property. */
export function mergeEntries(page: WorkspacePage, inputs: NewEntry[], property: Property, parentId?: string, position?: number): { added: PageEntry[]; updated: PageEntry[] } {
  requireEntries(page);
  const siblings = parentId === undefined ? page.entries : findEntry(page, parentId).entry.subtasks ?? [];
  const keyOf = (entry: PageEntry) => fold(propertyText(page, entry, property));
  const known = new Map(siblings.flatMap((entry) => { const key = keyOf(entry); return key ? [[key, entry] as const] : []; }));
  const [fresh, updated]: [NewEntry[], Set<PageEntry>] = [[], new Set()];
  const later = new Map<string, NewEntry>();
  for (const input of inputs) {
    const key = keyOf(buildEntry(page, { ...input, subtasks: undefined }));
    const same = key ? known.get(key) : undefined;
    if (!same) {
      const twin = key ? later.get(key) : undefined;
      if (twin) Object.assign(twin, input, { fields: { ...twin.fields, ...input.fields } }); else { const copy = { ...input }; fresh.push(copy); if (key) later.set(key, copy); }
      continue;
    }
    const { subtasks, ...rest } = input;
    applyInput(page, same, rest);
    const inside = new Set((same.subtasks ?? []).map((item) => fold(item.title)));
    for (const subtask of subtasks ?? []) if (!inside.has(fold(subtask.title))) (same.subtasks ??= []).push(buildEntry(page, subtask) as PageSubtask);
    updated.add(same);
  }
  return { added: fresh.length ? addEntries(page, fresh, parentId, position) : [], updated: [...updated] };
}
export function updateEntry(page: WorkspacePage, id: string, input: EntryInput): PageEntry {
  requireEntries(page);
  const { entry } = findEntry(page, id);
  applyInput(page, entry, input);
  return entry;
}
export function removeEntry(page: WorkspacePage, id: string): PageEntry {
  requireEntries(page);
  const { entry, siblings } = findEntry(page, id);
  siblings.splice(siblings.indexOf(entry), 1);
  return entry;
}
export function moveEntry(page: WorkspacePage, id: string, parentId: string | null | undefined, position: number | undefined): void {
  const { entry, path } = findEntry(page, id);
  const targetId = parentId === undefined ? path.at(-2)?.id ?? null : parentId;
  if (targetId && [...walkTasks([entry])].some((item) => item.id === targetId)) throw new ToolError('Una tarea no puede ir dentro de sí misma.');
  const target = targetId ? findEntry(page, targetId).entry : null;
  removeEntry(page, id);
  if (target) target.subtasks ??= [];
  place(target ? target.subtasks! : page.entries, [entry], position, Boolean(target));
}
/** Keeps the values of the properties that exist, by name, on both pages; choices and columns are also matched by name. */
export function adoptEntry(entry: PageEntry, from: WorkspacePage, to: WorkspacePage): void {
  for (const item of walkTasks([entry])) {
    const column = entryStage(from, item);
    const same = to.database?.stages?.find((stage) => stage.status === item.status && fold(stage.name) === fold(column.name));
    if (same) item.stage = same.id; else delete item.stage;
    if (item.priority) {
      const [mine, theirs] = [pagePriorities(from), pagePriorities(to)];
      const at = mine.findIndex((one) => one.id === item.priority);
      // Without one of the same name, the one that is as urgent among its own.
      const next = theirs.find((one) => fold(one.name) === fold(mine[at]?.name ?? item.priority!)) ?? theirs[Math.round(Math.max(0, at) / Math.max(1, mine.length - 1) * (theirs.length - 1))];
      item.priority = next.id;
    }
    if (!item.fields) continue;
    const values: Record<string, string | boolean> = {};
    for (const [id, value] of Object.entries(item.fields)) {
      const field = from.fields?.find((candidate) => candidate.id === id);
      const target = field && to.fields?.find((candidate) => candidate.type === field.type && fold(candidate.name) === fold(field.name));
      if (!target || target.type === 'formula') continue;
      if (!field.options) { values[target.id] = value; continue; }
      const chosen = optionIds(value).flatMap((option) => field.options!.find((known) => known.id === option)?.name ?? []).map((name) => ensureOption(target, name, randomUUID));
      if (chosen.length) values[target.id] = chosen.join(',');
    }
    item.fields = values;
  }
}

/** Values as data and by name: choices are their names and formulas come calculated. */
function describeFields(page: WorkspacePage, entry: PageEntry): Record<string, unknown> {
  return Object.fromEntries(pageProperties(page).flatMap((property) => {
    if (!property.field || (property.type !== 'formula' && entry.fields?.[property.id] === undefined)) return [];
    const value = propertyValue(page, entry, property);
    if (value === null || (Array.isArray(value) && !value.length)) return [];
    const named = (id: string) => property.field!.options?.find((option) => option.id === id)?.name ?? id;
    return [[property.name, Array.isArray(value) ? value.map(named) : property.kind === 'choice' ? named(String(value)) : value]];
  }));
}

export function describeEntry(page: WorkspacePage, entry: PageEntry, full = false): Record<string, unknown> {
  const fields = describeFields(page, entry);
  const words = entry.content ? contentText(entry.content).replace(/\s+/g, ' ') : '';
  const tags = entryTags(entry);
  return {
    id: entry.id, title: entry.title, status: BOARD_STATUSES.includes(entry.status) ? entry.status : 'Por hacer',
    ...(page.database?.stages?.length ? { column: entryStage(page, entry).name } : {}),
    ...(entry.priority ? { priority: pagePriorities(page).find((item) => item.id === entry.priority)?.name ?? entry.priority } : {}), ...(entry.due ? { due: entry.due } : {}), ...(tags.length ? { tags } : {}),
    ...(Object.keys(fields).length ? { fields } : {}),
    ...(words ? full ? { content: contentMarkdown(entry.content!) } : { summary: words.length > 160 ? words.slice(0, 160) + '…' : words } : {}),
    ...(entry.subtasks?.length ? { subtasks: entry.subtasks.map((subtask) => describeEntry(page, subtask)) } : {}),
  };
}
