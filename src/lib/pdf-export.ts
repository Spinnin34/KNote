import type { Content, DynamicContent, TDocumentDefinitions } from 'pdfmake/interfaces';
import { ListChecks, Folder, Kanban, FileText, Code, Table2, type LucideIcon } from '@lucide/vue';
import { walkTasks } from '@/domain/workspace/task-tree';
import type { PageEntry, PageType, WorkspacePage } from '@/domain/workspace/types';
import { codeBlock, documentContent, titlesOf, type Writer } from './pdf/blocks';
import { FAINT, INK, KNOTE_RED, LINE, MUTED, NIGHT, isColor } from './pdf/colors';
import { databaseContent, entryContent, entryFields, entryPills, isWide, taskContent } from './pdf/database';
import type { ReadFont } from './pdf/fonts';
import { at, Paper, type Margins } from './pdf/paper';
import { glass, shadedPicture } from './pdf/pictures';
import { brand, iconOf, line, pills, tile } from './pdf/shapes';
import { packSource, SOURCE_NAME } from './pdf/source';

export type PdfCover = 'band' | 'full' | 'plain';
export type PdfSize = 'A4' | 'LETTER';
export interface PdfOptions {
  cover?: PdfCover; size?: PdfSize; accent?: string;
  /** A table of contents at the beginning, when there are titles to list. */
  outline?: boolean;
  /** The text inside each entry of a table or board, after the table. */
  details?: boolean;
  /** Carries the page inside, to be able to edit it again in KNote. */
  source?: boolean;
  /** Names of the pages in a folder. */
  children?: string[];
}
export interface PagePdf { data: Uint8Array; name: string; /** The page was too heavy to go inside. */ withoutSource: boolean; /** Pictures that could not be opened. */ missing: number }

const SIZES: Record<PdfSize, [number, number]> = { A4: [595.28, 841.89], LETTER: [612, 792] };
const MARGINS: Margins = [54, 58, 54, 60];
const NOUNS: Record<PageType, [name: string, icon: LucideIcon]> = { doc: ['Documento', FileText], code: ['Código', Code], board: ['Tablero', Kanban], database: ['Tabla', Table2], tasks: ['Lista de tareas', ListChecks], folder: ['Carpeta', Folder], whiteboard: ['Pizarra', FileText] };
const day = (time: number) => new Date(time).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });

export const pdfAccent = (page: WorkspacePage): string => isColor(page.iconColor) ? page.iconColor : KNOTE_RED;
export function pdfHas(page: WorkspacePage, entry?: PageEntry): { titles: boolean; details: boolean } {
  const table = !entry && (page.type === 'database' || page.type === 'board');
  const text = (entry ?? page).content ?? '';
  // A document that already shows its table of contents does not need another one.
  return { titles: (Boolean(entry) || page.type === 'doc') && !text.includes('knote-toc') && titlesOf(text) > 1, details: table && Array.from(walkTasks(page.entries)).some((item) => item.content?.trim()) };
}

/** What is under the name of the page. */
function facts(page: WorkspacePage, entry?: PageEntry): string {
  if (entry) return page.title || 'Sin título';
  const count = page.entries.length;
  return [NOUNS[page.type][0], page.type === 'tasks' ? `${page.entries.filter((item) => item.done).length} de ${count} hechas` : (page.type === 'database' || page.type === 'board') && count ? `${count} ${count === 1 ? 'entrada' : 'entradas'}` : '', day(page.updatedAt)].filter(Boolean).join('  ·  ');
}

interface Opening { writer: Writer; title: string; facts: string; icon?: LucideIcon; iconColor: string; banner?: string; width: number; sheet: { width: number; height: number } }
const titleSize = (title: string, large: number) => title.length > 90 ? large * .62 : title.length > 45 ? large * .78 : large;

/** The dark glass of KNote across the top of the first page. */
async function band({ writer, title, facts: under, icon, iconColor, banner, sheet }: Opening): Promise<Content> {
  const edge = 18, width = sheet.width - edge * 2, radius = 18;
  const photo = banner ? await shadedPicture(banner, width, 232, { radius }) : null;
  // A page lying down has little height to spare: the icon goes next to the name.
  const low = sheet.width > sheet.height;
  const name: Content[] = [
    { text: writer.paper.text(title, { font: 'Display' }), fontSize: titleSize(title, low ? 26 : 30), lineHeight: 1.08, characterSpacing: -.7, color: '#ffffff' },
    { text: writer.paper.text(under), fontSize: 9.5, color: '#c9c9ce', lineHeight: 1.2, margin: [0, low ? 3 : 9, 0, 0] },
  ];
  return writer.paper.box([
    line([{ width: 17, content: brand(17, true) }, { width: '*', content: { text: 'KNote', font: 'Display', fontSize: 11, color: '#ffffff', margin: [0, 1.6, 0, 0], lineHeight: 1 } }], 6, [0, 0, 0, photo ? low ? 30 : 66 : low ? 18 : 30]),
    ...(low && icon ? [line([{ width: 40, content: tile(icon, 40, iconColor, [0, 1, 0, 0], true) }, { width: '*', content: name }], 13)] : [...(icon ? [tile(icon, 34, iconColor, [0, 0, 0, 12], true)] : []), ...name]),
  ], width, {
    fill: NIGHT, radius, pad: [36, 24, 36, photo ? 24 : low ? 72 : 84], margin: [edge - MARGINS[0], edge - MARGINS[1], edge - MARGINS[2], 24],
    draw: ({ x, y, w, h }) => {
      if (photo) return [at({ image: photo, width: w, height: h }, x, y)];
      const ribs = glass(w, h, writer.accent, { radius, tall: Math.min(h * .7, 150) });
      return ribs ? [at({ image: ribs, width: w, height: h }, x, y)] : [];
    },
  });
}
function plain({ writer, title, facts: under, icon, iconColor }: Opening): Content {
  return { margin: [0, 0, 0, 16], stack: [
    ...(icon ? [tile(icon, 34, iconColor, [0, 0, 0, 12])] : []),
    { text: writer.paper.text(title, { font: 'Display' }), fontSize: titleSize(title, 29), lineHeight: 1.1, characterSpacing: -.6 },
    { text: writer.paper.text(under), fontSize: 9.5, color: MUTED, margin: [0, 6, 0, 0] },
  ] };
}
/** A page of its own, dark from edge to edge. */
async function full({ writer, title, facts: under, icon, iconColor, banner, width, sheet }: Opening): Promise<Content> {
  const photo = banner ? await shadedPicture(banner, sheet.width, sheet.height) : null;
  const tall = sheet.height * .56, ribs = photo ? null : glass(sheet.width, tall, writer.accent, { rib: 50 });
  return { pageBreak: 'after', stack: [
    writer.paper.box([], 1, { pad: [0, 0, 0, 1], draw: () => [
      at({ canvas: [{ type: 'rect', x: 0, y: 0, w: sheet.width, h: sheet.height, color: NIGHT }] }, 0, 0),
      ...(photo ? [at({ image: photo, width: sheet.width, height: sheet.height }, 0, 0)] : ribs ? [at({ image: ribs, width: sheet.width, height: tall }, 0, sheet.height - tall)] : []),
    ] }),
    line([{ width: 24, content: brand(24, true) }, { width: '*', content: { text: 'KNote', font: 'Display', fontSize: 15, color: '#ffffff', margin: [0, 2.6, 0, 0], lineHeight: 1 } }], 8),
    { margin: [0, sheet.height * (photo ? .4 : .14), 0, 0], stack: [
      ...(icon ? [tile(icon, 46, iconColor, [0, 0, 0, 18], true)] : []),
      { text: writer.paper.text(title, { font: 'Display' }), fontSize: titleSize(title, 46), lineHeight: 1.03, characterSpacing: -1.4, color: '#ffffff', margin: [0, 0, width * .06, 0] },
      { text: writer.paper.text(under), fontSize: 11, color: '#c9c9ce', margin: [0, 14, 0, 0] },
    ] },
  ] };
}

/** The page of KNote as a PDF, and how to call it. */
export async function makePagePdf(page: WorkspacePage, entry?: PageEntry, options: PdfOptions = {}, reader?: ReadFont): Promise<PagePdf> {
  const { cover = 'band', size = 'A4', details = true, source = true, children = [] } = options;
  const accent = isColor(options.accent) ? options.accent : pdfAccent(page), title = ((entry ?? page).title || '').trim() || 'Sin título';
  const wide = !entry && isWide(page), [short, long] = SIZES[size];
  const sheet = wide ? { width: long, height: short } : { width: short, height: long }, width = sheet.width - MARGINS[0] - MARGINS[2];
  // Widths are measured with the letters of the app, which may not have been needed yet.
  await Promise.all(['400 16px "Inter Variable"', '650 16px "Inter Variable"'].map((font) => document.fonts?.load(font))).catch(() => undefined);
  const paper = new Paper(), writer: Writer = { paper, accent, outlines: options.outline && pdfHas(page, entry).titles ? ['contents'] : [], exam: { next: 0 }, missing: { count: 0 } };

  const own = entry?.icon ? { icon: entry.icon, iconColor: entry.iconColor } : page;
  const opening: Opening = { writer, title, facts: facts(page, entry), icon: iconOf(own.icon) ?? (cover === 'plain' ? undefined : NOUNS[page.type][1]), iconColor: isColor(own.iconColor) ? own.iconColor : accent, banner: entry ? undefined : page.banner, width, sheet };
  const content: Content[] = [cover === 'full' ? await full(opening) : cover === 'plain' ? plain(opening) : await band(opening)];
  if (writer.outlines.length) content.push({ toc: { id: 'contents', title: { text: 'Contenido', font: 'Display', fontSize: 15, margin: [0, 0, 0, 6] }, textStyle: { fontSize: 10 }, numberStyle: { fontSize: 10, color: MUTED } }, margin: [0, 0, 0, 20] });

  if (entry) {
    content.push(pills(paper, entryPills(page, entry), width, { size: 9, margin: [0, 0, 0, 12] }), ...await entryFields(writer, page, entry, width), ...await documentContent(writer, entry.content ?? '', width));
    if (entry.subtasks?.length) {
      content.push({ text: 'Subtareas', font: 'Display', fontSize: 14, margin: [0, 14, 0, 3] });
      for (const step of entry.subtasks) content.push(...await taskContent(writer, page, step, width));
    }
  } else if (page.type === 'code') content.push(codeBlock(writer, page.content, width, 'python'));
  else {
    content.push(...await documentContent(writer, page.content, width));
    if (children.length) content.push({ stack: children.map((name, index): Content => ({ unbreakable: true, stack: [
      line([{ width: 20, content: { text: String(index + 1), color: FAINT, fontSize: 9.5, margin: [0, 1, 0, 0] } }, { width: '*', content: { text: paper.text(name || 'Sin título', { bold: true }), fontSize: 11 } }], 6),
      { canvas: [{ type: 'line', x1: 0, x2: width, y1: 0, y2: 0, lineWidth: .6, lineColor: LINE }], margin: [0, 5, 0, 7] }] })) });
    if (page.type === 'tasks') for (const item of page.entries) content.push(...await taskContent(writer, page, item, width));
    if (page.type === 'database' || page.type === 'board') {
      content.push(...await databaseContent(writer, page, width));
      if (details) for (const item of walkTasks(page.entries)) if (item.content?.trim()) content.push(...await entryContent(writer, page, item, width));
    }
  }

  const packed = source && !entry && page.type !== 'folder' ? await packSource(page, { details }) : null;
  const first = cover === 'full' ? 2 : 1;
  const running = paper.text(title.length > 80 ? title.slice(0, 79) + '…' : title);
  const header: DynamicContent = (current) => current <= first ? null : { text: running.map((run) => ({ ...run })), fontSize: 8.3, color: FAINT, margin: [MARGINS[0], 28, MARGINS[2], 0], lineHeight: 1 };
  const footer: DynamicContent = (current, total) => cover === 'full' && current === 1 ? null : { margin: [MARGINS[0], 21, MARGINS[2], 0], columnGap: 5, columns: [
    { width: 12, stack: [brand(12)] }, { width: '*', text: 'KNote', fontSize: 8.3, font: 'Display', color: INK, lineHeight: 1, margin: [0, 1.6, 0, 0] },
    { width: 'auto', text: `${current} / ${total}`, fontSize: 8.3, color: MUTED, lineHeight: 1, margin: [0, 1.6, 0, 0] },
  ] };
  const definition: TDocumentDefinitions & { pageMargins: Margins; pageSize: { width: number; height: number } } = {
    info: { title, creator: 'KNote', producer: 'KNote' }, language: 'es', pageSize: sheet, pageMargins: MARGINS,
    defaultStyle: { font: 'Inter', fontSize: 10.5, lineHeight: 1.42, color: INK },
    styles: { caption: { fontSize: 8.6, color: MUTED, margin: [0, 3, 0, 7] } },
    header, footer, content,
    ...(packed ? { files: { knote: { src: 'data:application/json;base64,' + toBase64(packed), name: SOURCE_NAME, type: 'application/json', description: 'Página de KNote' } } } : {}),
  } as never;
  const name = title.replace(/[<>:"/\\|?*]/g, '-').slice(0, 120).trim() || 'Documento';
  return { data: await paper.print(definition, reader), name: name + '.pdf', withoutSource: source && !entry && page.type !== 'folder' && !packed, missing: writer.missing.count };
}
function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(binary);
}

export function savePdf({ data, name }: Pick<PagePdf, 'data' | 'name'>): void {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
