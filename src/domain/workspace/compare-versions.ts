import { sequenceEdits } from '../live/text-merge';
import type { DatabaseField, PageEntry, TodayTask, WorkspacePage } from './types';

export interface VersionLine { text: string; kind: 'same' | 'changed' | 'skipped' }
export interface ComparedVersions { cloud: VersionLine[]; local: VersionLine[] }

const CONTEXT = 1;
const MAX_LINES = 400;
const MAX_LENGTH = 400;
const entities: Record<string, string> = { '&nbsp;': ' ', '&#160;': ' ', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#039;': "'", '&amp;': '&' };
const decode = (text: string) => text.replace(/&(?:nbsp|lt|gt|quot|amp|#0?39|#160);/g, (entity) => entities[entity]);
const attribute = (tag: string, name: string) => decode(new RegExp(`${name}="([^"]*)"`).exec(tag)?.[1] ?? '');

function readJson(text: string): Record<string, unknown> | null {
  try { const value: unknown = JSON.parse(text); return value && typeof value === 'object' ? value as Record<string, unknown> : null; }
  catch { return null; }
}

/** The text inside the data of a component, without its settings. */
function words(value: unknown): string[] {
  if (typeof value === 'string') return /[\p{L}\p{N}]/u.test(value) && !/^(?:#[\da-f]{3,8}|[\da-f-]{20,}|https?:\S+|knote-asset:\S+)$/i.test(value) ? [value.replace(/<[^>]*>/g, ' ')] : [];
  if (typeof value === 'number') return [String(value)];
  return value && typeof value === 'object' ? Object.entries(value).filter(([key]) => !['id', 'icon', 'color', 'type'].includes(key)).flatMap(([, item]) => words(item)) : [];
}

function documentLines(content: string): string[] {
  return content.replace(/^knote-rich-v1:/, '')
    .replace(/<div class="knote-table-block"[^>]*>/g, (tag) => {
      const table = readJson(attribute(tag, 'data-knote-table'));
      const rows = [table?.headerless ? null : table?.headers, ...(Array.isArray(table?.rows) ? table.rows : [])].filter(Array.isArray);
      return '\n' + rows.map((row) => row.map((cell) => String(cell).replace(/\s+/g, ' ')).join(' | ').replace(/</g, '&lt;')).join('\n') + '\n';
    })
    .replace(/<div class="knote-component"[^>]*>/g, (tag) => `\n${words(readJson(attribute(tag, 'data-knote-data'))).join(' · ').replace(/</g, '&lt;')}\n`)
    .replace(/<img[^>]*>/g, (tag) => `\n[Imagen${attribute(tag, 'alt') ? `: ${attribute(tag, 'alt')}` : ''}]\n`)
    .replace(/<input[^>]*>/g, (tag) => (/\schecked/.test(tag) ? '☑ ' : '☐ '))
    .replace(/<hr[^>]*>/g, '\n———\n')
    .replace(/<br\s*\/?>|<\/?(?:p|div|li|ul|ol|dl|dt|dd|h[1-6]|blockquote|pre|details|summary|figure|figcaption)\b[^>]*>/g, '\n')
    .replace(/<[^>]*>/g, '').split('\n').map((line) => decode(line).replace(/\s+/g, ' ').trim());
}

function boardLines(content: string): string[] {
  const elements = readJson(content)?.elements;
  if (!Array.isArray(elements)) return [];
  const present = (elements as { type?: string; text?: string; isDeleted?: boolean }[]).filter((element) => !element.isDeleted);
  const drawn = present.filter((element) => element.type !== 'text').length;
  return [`${drawn} ${drawn === 1 ? 'figura' : 'figuras'} en la pizarra`, ...present.flatMap((element) => element.text?.trim() ? [element.text.replace(/\s+/g, ' ').trim()] : [])];
}

function fieldValue(field: DatabaseField, value: string | boolean): string {
  if (typeof value === 'boolean') return value ? 'sí' : 'no';
  if (field.type === 'image') return value ? 'imagen' : '';
  return field.options ? value.split(',').map((id) => field.options!.find((option) => option.id === id)?.name ?? id).join(', ') : value;
}
function entryLines(page: WorkspacePage, entry: PageEntry, depth = 0): string[] {
  const stage = page.database?.stages?.find((item) => item.id === entry.stage)?.name ?? entry.status;
  const priority = page.database?.priorities?.find((item) => item.id === entry.priority)?.name ?? entry.priority;
  const fields = (page.fields ?? []).flatMap((field) => {
    const value = entry.fields?.[field.id];
    const text = value === undefined ? '' : fieldValue(field, value);
    return text ? [`${field.name}: ${text}`] : [];
  });
  const facts = [page.type === 'tasks' || depth ? '' : stage, priority, entry.due, ...(entry.tags ?? []).map((tag) => `#${tag}`), ...fields].filter(Boolean);
  const indent = '   '.repeat(depth);
  return [
    `${indent}${entry.done ? '☑' : '☐'} ${[entry.title || 'Sin título', ...facts].join(' · ')}`,
    ...documentLines(entry.content ?? '').filter(Boolean).map((line) => `${indent}   ${line}`),
    ...(entry.subtasks ?? []).flatMap((item) => entryLines(page, item, depth + 1)),
  ];
}

/** A page in lines anyone can read, to put two versions side by side. */
export function pageLines(page: WorkspacePage): string[] {
  const content = page.type === 'code' ? page.content.split('\n') : page.type === 'whiteboard' ? boardLines(page.content) : documentLines(page.content).filter(Boolean);
  return [`Título: ${page.title || 'Sin título'}`, ...(page.banner ? ['Con portada'] : []), ...content, ...(page.entries ?? []).flatMap((entry) => entryLines(page, entry))];
}
export function taskLines(tasks: readonly TodayTask[]): string[] {
  return tasks.map((task) => `${task.done ? '☑' : '☐'} ${task.title}${task.group ? ` · ${task.group}` : ''}`);
}

/** What is different on each side, with a line around it to know where it is. */
export function compareLines(cloud: readonly string[], local: readonly string[]): ComparedVersions {
  const edits = sequenceEdits(cloud, local);
  const side = (lines: readonly string[], ranges: { from: number; to: number }[]): VersionLine[] => {
    const result: VersionLine[] = [];
    let shown = 0;
    const add = (start: number, end: number, kind: VersionLine['kind']) => lines.slice(start, end).forEach((text) => result.push({ text: text.length > MAX_LENGTH ? text.slice(0, MAX_LENGTH) + '…' : text, kind }));
    // A single line takes the same room as saying that it is there.
    const skip = (start: number, end: number) => { if (end - start > 1) result.push({ text: `${end - start} líneas iguales`, kind: 'skipped' }); else add(start, end, 'same'); };
    ranges.forEach(({ from, to }, index) => {
      const lead = Math.max(shown, from - CONTEXT);
      skip(shown, lead);
      add(lead, from, 'same');
      add(from, to, 'changed');
      shown = Math.min(to + CONTEXT, ranges[index + 1]?.from ?? lines.length, lines.length);
      add(to, shown, 'same');
    });
    skip(shown, lines.length);
    return result.length > MAX_LINES ? [...result.slice(0, MAX_LINES), { text: `${result.length - MAX_LINES} líneas más`, kind: 'skipped' }] : result;
  };
  return { cloud: side(cloud, edits.map(({ start, end }) => ({ from: start, to: end }))), local: side(local, edits) };
}
