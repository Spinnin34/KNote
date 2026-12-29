import { randomUUID } from 'node:crypto';
import { BOARD_STATUSES } from '../../src/domain/workspace/constants.js';
import { taskPath, walkTasks } from '../../src/domain/workspace/task-tree.js';
import type { BoardStatus, DatabaseField, PageEntry, PageSubtask, TaskPriority, WorkspacePage } from '../../src/domain/workspace/types.js';
import { contentMarkdown, contentText, markdownToContent } from './markdown.js';
import { ToolError } from './store.js';

export const ENTRY_PAGES: ReadonlySet<string> = new Set(['board', 'database', 'calendar', 'tasks']);
const SUBTASK_LIMIT = 100;

export interface EntryInput {
  title?: string; status?: BoardStatus; done?: boolean; priority?: TaskPriority | null; due?: string | null; tags?: string[];
  fields?: Record<string, string | number | boolean | null>; content?: string; icon?: string | null; iconColor?: string | null;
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

export function findField(page: WorkspacePage, name: string): DatabaseField {
  const wanted = name.trim().toLocaleLowerCase('es');
  const field = page.fields?.find((item) => item.id === name) ?? page.fields?.find((item) => item.name.trim().toLocaleLowerCase('es') === wanted);
  if (!field) throw new ToolError(`«${page.title}» no tiene la propiedad «${name}». Propiedades: ${page.fields?.map((item) => item.name).join(', ') || 'ninguna'}. Créala con update_database.`);
  return field;
}

function applyInput(page: WorkspacePage, entry: PageEntry, input: EntryInput): void {
  if (input.title !== undefined) entry.title = input.title.trim();
  // Checklists read `done` and boards read `status`; both describe the same thing.
  const status = input.status ?? (input.done === undefined ? undefined : input.done ? 'Hecho' : entry.status === 'Hecho' ? 'Por hacer' : entry.status);
  if (status) { entry.status = status; entry.done = status === 'Hecho'; }
  if (input.priority !== undefined) { if (input.priority) entry.priority = input.priority; else delete entry.priority; }
  if (input.due !== undefined) { if (input.due) entry.due = input.due; else delete entry.due; }
  if (input.icon !== undefined) { if (input.icon) entry.icon = input.icon; else delete entry.icon; }
  if (input.iconColor !== undefined) { if (input.iconColor) entry.iconColor = input.iconColor; else delete entry.iconColor; }
  if (input.content !== undefined) entry.content = markdownToContent(input.content);
  if (input.tags) {
    entry.tags = [...new Set(input.tags.map((tag) => tag.trim()).filter(Boolean))].slice(0, 12);
    if (entry.tags.length) entry.tag = entry.tags[0]; else delete entry.tag;
  }
  for (const [name, value] of Object.entries(input.fields ?? {})) {
    const field = findField(page, name);
    const values = { ...entry.fields };
    if (value === null) delete values[field.id];
    else if (field.type === 'checkbox') {
      if (typeof value !== 'boolean') throw new ToolError(`«${field.name}» es una casilla: usa true o false.`);
      values[field.id] = value;
    } else {
      if (field.type === 'number' && (typeof value === 'boolean' || String(value).trim() === '' || !Number.isFinite(Number(value)))) throw new ToolError(`«${field.name}» es un número y «${value}» no lo es.`);
      values[field.id] = String(value);
    }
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
/** Keeps the values of the properties that exist, by name, on both pages. */
export function adoptEntry(entry: PageEntry, from: WorkspacePage, to: WorkspacePage): void {
  for (const item of walkTasks([entry])) {
    if (!item.fields) continue;
    const values: Record<string, string | boolean> = {};
    for (const [id, value] of Object.entries(item.fields)) {
      const field = from.fields?.find((candidate) => candidate.id === id);
      const same = field && to.fields?.find((candidate) => candidate.type === field.type && candidate.name.trim().toLocaleLowerCase('es') === field.name.trim().toLocaleLowerCase('es'));
      if (same) values[same.id] = value;
    }
    item.fields = values;
  }
}

export function describeEntry(page: WorkspacePage, entry: PageEntry, full = false): Record<string, unknown> {
  const fields = Object.fromEntries((page.fields ?? []).flatMap((field) => {
    const value = entry.fields?.[field.id];
    return value === undefined || value === '' ? [] : [[field.name, field.type === 'number' && typeof value === 'string' && Number.isFinite(Number(value)) ? Number(value) : value]];
  }));
  const words = entry.content ? contentText(entry.content).replace(/\s+/g, ' ') : '';
  const tags = entryTags(entry);
  return {
    id: entry.id, title: entry.title, status: BOARD_STATUSES.includes(entry.status) ? entry.status : 'Por hacer',
    ...(entry.priority ? { priority: entry.priority } : {}), ...(entry.due ? { due: entry.due } : {}), ...(tags.length ? { tags } : {}),
    ...(Object.keys(fields).length ? { fields } : {}),
    ...(words ? full ? { content: contentMarkdown(entry.content!) } : { summary: words.length > 160 ? words.slice(0, 160) + '…' : words } : {}),
    ...(entry.subtasks?.length ? { subtasks: entry.subtasks.map((subtask) => describeEntry(page, subtask)) } : {}),
  };
}
