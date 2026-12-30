import type { Content } from 'pdfmake/interfaces';
import { entryStage, hexTone, pagePriorities, pageProperties, pageStages, propertyChoices, propertyText, propertyValue, safeLink, tagsOf, tagTone, type Property } from '@/domain/database/properties';
import { walkTasks } from '@/domain/workspace/task-tree';
import type { PageEntry, Tone, WorkspacePage } from '@/domain/workspace/types';
import { documentContent, insideColumns, table, type Writer } from './blocks';
import { INK, LINE, MUTED, inkOf } from './colors';
import { textWidth } from './fonts';
import type { Margins } from './paper';
import { tryPicture } from './pictures';
import { bar, choiceMark, iconOf, line, pills, stars, tile, type Pill } from './shapes';

const color = (tone: Tone | undefined) => tone && tone !== 'gray' ? hexTone(tone) : undefined;
const isEmpty = (value: unknown) => value === null || value === '' || value === false || Array.isArray(value) && !value.length;

/** The properties worth a column: a table on paper cannot be scrolled, and empty columns only take room. */
export function tableColumns(page: WorkspacePage): Property[] {
  const entries = Array.from(walkTasks(page.entries));
  return pageProperties(page).filter((property) => property.id !== 'title' && property.id !== 'content' && !(page.type === 'board' && property.id === 'status')
    && entries.some((entry) => !isEmpty(propertyValue(page, entry, property))));
}
/** Many columns are read better on a page lying down. */
export const isWide = (page: WorkspacePage): boolean => (page.type === 'database' || page.type === 'board') && tableColumns(page).length > 5;

/** How much of the table a column asks for, from the longest it has to say. */
function need(page: WorkspacePage, entries: readonly PageEntry[], property: Property, size: number): number {
  if (property.type === 'rating') return 56;
  if (property.kind === 'image') return 46;
  if (property.type === 'progress') return 72;
  const head = Math.min(90, textWidth(property.name, size, true));
  if (property.kind === 'checkbox') return Math.max(22, head);
  const widest = Math.max(0, ...entries.map((entry) => {
    const text = propertyText(page, entry, property);
    return property.kind === 'choices' ? text.split(', ').reduce((sum, part) => sum + textWidth(part, size, true) + 17, 0) : textWidth(text, size) + (property.kind === 'choice' ? 16 : 2);
  }));
  return Math.max(head, Math.min(widest, property.kind === 'text' ? 150 : 120), 24);
}

const pillsOf = (page: WorkspacePage, entry: PageEntry, property: Property): Pill[] => {
  const value = propertyValue(page, entry, property), choices = propertyChoices(page, property);
  return (Array.isArray(value) ? value : value === null ? [] : [String(value)]).map((id) => { const choice = choices.find((item) => item.id === id); return { text: choice?.name ?? id, color: color(choice?.color) }; });
};
export async function valueContent(writer: Writer, page: WorkspacePage, entry: PageEntry, property: Property, width: number, size = 8.8): Promise<Content> {
  const value = propertyValue(page, entry, property);
  if (property.kind === 'checkbox') return choiceMark(value === true, size * 1.3, { color: inkOf(writer.accent) });
  if (isEmpty(value)) return { text: '' };
  if (property.kind === 'choice' || property.kind === 'choices') return pills(writer.paper, pillsOf(page, entry, property), width, { size: size - .8, gap: 3, margin: [0, -2.6, 0, -.6] });
  if (property.type === 'rating') return stars(Number(value), size * 1.15, [0, 1, 0, 0]);
  const text = propertyText(page, entry, property);
  if (property.type === 'progress') return line([{ width: Math.max(20, width - 34), content: bar(Math.max(20, width - 34), Number(value) / 100, writer.accent, 5, [0, size * .42, 0, 0]) }, { width: 30, content: { text, fontSize: size - .6, alignment: 'right' } }], 4);
  if (property.kind === 'image') {
    const image = await tryPicture(value, { width: Math.min(width, 46), ratio: 4 / 3, radius: 4 });
    return image ? { ...image } : { text: 'Imagen', fontSize: size, color: MUTED };
  }
  const link = property.type === 'url' ? safeLink(text) ?? undefined : property.type === 'email' ? `mailto:${text}` : undefined;
  return { text: writer.paper.text(property.type === 'url' ? text.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '') : text, link ? { link, color: inkOf(writer.accent) } : {}), fontSize: size };
}

async function entriesTable(writer: Writer, page: WorkspacePage, entries: readonly PageEntry[], columns: readonly Property[], width: number, head?: Content): Promise<Content[]> {
  const flat: { entry: PageEntry; depth: number; child: boolean }[] = [];
  const walk = (list: readonly PageEntry[], depth: number) => { for (const entry of list) { flat.push({ entry, depth, child: depth > 0 }); walk(entry.subtasks ?? [], depth + 1); } };
  walk(entries, 0);
  const every = flat.map((item) => item.entry), title = pageProperties(page)[0];
  const size = columns.length > 8 ? 7.8 : 8.8;
  const own = Math.max(86, Math.min(width * .4, Math.max(...flat.map(({ entry, depth, child }) => textWidth(entry.title, size + .4, true) + depth * 10 + (child ? 14 : 0) + (entry.icon ? 16 : 0)))));
  const needs = columns.map((property) => need(page, every, property, size));
  // Columns that do not fit go in another table below, which starts again with the names.
  const groups: number[][] = [[]];
  let taken = own + 14;
  needs.forEach((value, index) => {
    if (groups.at(-1)!.length && taken + value + 14 > width * 1.12) { groups.push([]); taken = own + 14; }
    groups.at(-1)!.push(index);
    taken += value + 14;
  });
  const result: Content[] = [];
  for (const group of groups) {
    const widths = insideColumns(width, [own, ...group.map((index) => needs[index])]);
    const right = (property: Property) => property.kind === 'number' && !['progress', 'rating'].includes(property.type);
    const rows: Content[][] = [];
    for (const { entry, depth, child } of flat) {
      const icon = iconOf(entry.icon);
      rows.push([
        line([...(child ? [{ width: 9, content: choiceMark(Boolean(entry.done), 9, { color: inkOf(writer.accent), margin: [0, 1.4, 0, 0] }) }] : []), ...(icon ? [{ width: 12, content: tile(icon, 12, entry.iconColor ?? writer.accent) }] : []),
          { width: '*', content: { text: writer.paper.text(entry.title || 'Sin título', { bold: !child, color: child && entry.done ? MUTED : INK }), fontSize: size + (child ? 0 : .2) } }], 5, [Math.min(depth, 5) * 10, 0, 0, 0]),
        ...await Promise.all(group.map(async (index): Promise<Content> => ({ stack: [await valueContent(writer, page, entry, columns[index], widths[group.indexOf(index) + 1], size)], alignment: right(columns[index]) ? 'right' : undefined }))),
      ]);
    }
    result.push(table({ widths, margin: [0, 4, 0, 14], rows, title: group === groups[0] ? head : undefined, head: [title, ...group.map((index) => columns[index])].map((property) => ({ text: writer.paper.text(property.name, { bold: true }), fontSize: size - .5, color: MUTED, alignment: right(property) ? 'right' : undefined })) }));
  }
  return result;
}

/** The table, or a table for each column of a board. */
export async function databaseContent(writer: Writer, page: WorkspacePage, width: number): Promise<Content[]> {
  if (!page.entries.length) return [{ text: 'Todavía no hay nada en esta página.', color: MUTED }];
  const columns = tableColumns(page);
  if (page.type !== 'board') return entriesTable(writer, page, page.entries, columns, width);
  const result: Content[] = [];
  for (const stage of pageStages(page)) {
    const entries = page.entries.filter((entry) => entryStage(page, entry).id === stage.id);
    if (!entries.length) continue;
    const head = pills(writer.paper, [{ text: stage.name, color: color(stage.color), strong: String(entries.length) }], width, { size: 9, margin: [-7, 0, 0, 0] });
    result.push(...await entriesTable(writer, page, entries, columns, width, head));
  }
  return result;
}

/** Status, priority, date and tags, together under the title. */
export function entryPills(page: WorkspacePage, entry: PageEntry, state = true): Pill[] {
  const stage = entryStage(page, entry), priority = pagePriorities(page).find((item) => item.id === entry.priority), due = pageProperties(page).find((item) => item.id === 'due')!;
  return [
    ...(state ? [page.type === 'tasks' ? { text: entry.done ? 'Hecho' : 'Pendiente', color: entry.done ? '#1fa35f' : undefined } : { text: stage.name, color: color(stage.color) }] : []),
    ...(priority ? [{ text: priority.name, color: color(priority.color) }] : []), ...(entry.due ? [{ text: propertyText(page, entry, due), outline: true }] : []),
    ...tagsOf(entry).map((tag) => ({ text: tag, color: color(tagTone(page, tag)) })),
  ];
}
/** The properties made by the user, with their name on the left. */
export async function entryFields(writer: Writer, page: WorkspacePage, entry: PageEntry, width: number): Promise<Content[]> {
  const rows: Content[] = [];
  for (const property of pageProperties(page)) {
    if (!property.field || isEmpty(propertyValue(page, entry, property)) && property.kind !== 'checkbox') continue;
    rows.push(line([{ width: Math.min(130, width * .3), content: { text: writer.paper.text(property.name), fontSize: 9.2, color: MUTED } }, { width: '*', content: await valueContent(writer, page, entry, property, property.type === 'progress' ? 150 : width * .65, 9.6) }], 12, [0, 0, 0, 5], true));
  }
  return rows.length ? [{ stack: rows, margin: [0, 2, 0, 9] }] : [];
}

/** A task with all it has inside, and its steps under it. */
export async function taskContent(writer: Writer, page: WorkspacePage, entry: PageEntry, width: number, depth = 0): Promise<Content[]> {
  const mark = depth ? 13 : 16, gap = 9, inner = width - mark - gap;
  const labels = entryPills(page, entry, false), body = [...await entryFields(writer, page, entry, inner), ...await documentContent(writer, entry.content ?? '', inner)];
  const title: Content = line([{ width: mark, content: choiceMark(Boolean(entry.done), mark, { color: inkOf(writer.accent), margin: [0, depth ? .6 : 1, 0, 0] }) }, { width: '*', content: [
    { text: writer.paper.text(entry.title || 'Sin título', { bold: !depth, color: entry.done ? MUTED : INK }), fontSize: depth ? 10.3 : 11.8, lineHeight: 1.3 },
    ...(labels.length ? [pills(writer.paper, labels, inner, { size: 7.8, margin: [0, 3, 0, 1] })] : []),
  ] }], gap, [0, depth ? 5 : 10, 0, body.length ? 4 : depth ? 1 : 4], true);
  const steps: Content[] = [];
  for (const child of entry.subtasks ?? []) steps.push(...await taskContent(writer, page, child, inner, depth + 1));
  return [title, ...(body.length || steps.length ? [{ stack: [...body, ...steps], margin: [mark + gap, 0, 0, 2] as Margins }] : []),
    ...(depth ? [] : [{ canvas: [{ type: 'line' as const, x1: 0, x2: width, y1: 0, y2: 0, lineWidth: .6, lineColor: LINE }], margin: [0, 5, 0, 0] as Margins }])];
}

/** The page of an entry inside its table: its name, what it is and what it says. */
export async function entryContent(writer: Writer, page: WorkspacePage, entry: PageEntry, width: number): Promise<Content[]> {
  const icon = iconOf(entry.icon);
  return [
    { unbreakable: true, margin: [0, 16, 0, 5], stack: [
      line([...(icon ? [{ width: 22, content: tile(icon, 22, entry.iconColor ?? writer.accent) }] : []), { width: '*', content: { text: writer.paper.text(entry.title || 'Sin título', { font: 'Display' }), fontSize: 15.5, lineHeight: 1.2, outline: true, outlineText: entry.title || 'Sin título', ...(writer.outlines.length ? { tocItem: writer.outlines, tocMargin: [0, 2.5, 0, 0], tocStyle: { bold: true } } : {}) } as Content }], 9),
      pills(writer.paper, entryPills(page, entry), width, { margin: [0, 6, 0, 3] }),
    ] },
    ...await documentContent(writer, entry.content ?? '', width),
  ];
}
