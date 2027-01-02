import { Lightbulb, Info, Pin, AlertTriangle, CheckCircle, FileText, LockKeyhole, Target, Paperclip, Bell, BookOpen, Compass, Settings, FlaskConical, Heart, Tag, MessageCircle, Rocket, Link2, Archive } from '@lucide/vue';

import { Lightbulb as LightbulbNode, Info as InfoNode, Pin as PinNode, AlertTriangle as AlertTriangleNode, CheckCircle as CheckCircleNode, FileText as FileTextNode, LockKeyhole as LockKeyholeNode, Target as TargetNode, Paperclip as PaperclipNode, Bell as BellNode, BookOpen as BookOpenNode, Compass as CompassNode, Settings as SettingsNode, FlaskConical as FlaskConicalNode, Heart as HeartNode, Tag as TagNode, MessageCircle as MessageCircleNode, Rocket as RocketNode, Link2 as Link2Node, Archive as ArchiveNode, type IconNode } from 'lucide';

import { componentHtml, readComponent } from '@/domain/components/block';
import { LINK, linkAddress, linkTag, readAddress, styleTag } from '@/domain/links';
import { normalizeTableStyle, type TableStyle } from '@/domain/components/table-style';

export const RICH_PREFIX = 'knote-rich-v1:';

export const LANGUAGES = [
  ['plaintext', 'Texto sin formato'], ['bash', 'Bash'], ['c', 'C'], ['cpp', 'C++'], ['csharp', 'C#'],
  ['css', 'CSS'], ['diff', 'Diff'], ['go', 'Go'], ['html', 'HTML'], ['java', 'Java'], ['javascript', 'JavaScript'],
  ['json', 'JSON'], ['jsx', 'JSX'], ['kotlin', 'Kotlin'], ['lua', 'Lua'], ['markdown', 'Markdown'], ['php', 'PHP'],
  ['python', 'Python'], ['r', 'R'], ['ruby', 'Ruby'], ['rust', 'Rust'], ['scss', 'SCSS'], ['shell', 'Shell'],
  ['sql', 'SQL'], ['swift', 'Swift'], ['toml', 'TOML'], ['typescript', 'TypeScript'], ['xml', 'XML'], ['yaml', 'YAML'],
] as const;
export const LANGUAGE_IDS = new Set<string>(LANGUAGES.map(([id]) => id));

export const CALL_OUT_ICONS = [
  { id: 'idea', label: 'Idea', icon: Lightbulb, node: LightbulbNode },
  { id: 'info', label: 'Información', icon: Info, node: InfoNode },
  { id: 'pin', label: 'Nota fijada', icon: Pin, node: PinNode },
  { id: 'alert', label: 'Aviso', icon: AlertTriangle, node: AlertTriangleNode },
  { id: 'urgent', label: 'Urgente', icon: AlertTriangle, node: AlertTriangleNode },
  { id: 'check', label: 'Correcto', icon: CheckCircle, node: CheckCircleNode },
  { id: 'note', label: 'Apunte', icon: FileText, node: FileTextNode },
  { id: 'lock', label: 'Privado', icon: LockKeyhole, node: LockKeyholeNode },
  { id: 'target', label: 'Objetivo', icon: Target, node: TargetNode },
  { id: 'attachment', label: 'Adjunto', icon: Paperclip, node: PaperclipNode },
  { id: 'reminder', label: 'Recordatorio', icon: Bell, node: BellNode },
  { id: 'reading', label: 'Lectura', icon: BookOpen, node: BookOpenNode },
  { id: 'compass', label: 'Dirección', icon: Compass, node: CompassNode },
  { id: 'settings', label: 'Configuración', icon: Settings, node: SettingsNode },
  { id: 'experiment', label: 'Experimento', icon: FlaskConical, node: FlaskConicalNode },
  { id: 'favorite', label: 'Favorito', icon: Heart, node: HeartNode },
  { id: 'tag', label: 'Etiqueta', icon: Tag, node: TagNode },
  { id: 'chat', label: 'Conversación', icon: MessageCircle, node: MessageCircleNode },
  { id: 'launch', label: 'Lanzamiento', icon: Rocket, node: RocketNode },
  { id: 'link', label: 'Enlace', icon: Link2, node: Link2Node },
  { id: 'archive', label: 'Archivo', icon: Archive, node: ArchiveNode },
] as const;

export function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

const BARE = /(?<![\w/@])(?:https?:\/\/|www\.)[^\s<>"\ue000\ue001]+/gi;
/** Addresses end before the signs of the sentence they are in. */
function splitAddress(source: string): [string, string] {
  let address = source;
  for (;;) {
    const next = address.replace(/(?:[.,;:!?'*]|~~|==|\+\+)+$/, '');
    const closed = next.endsWith(')') && next.split(')').length > next.split('(').length ? next.slice(0, -1) : next;
    if (closed === address) return [address, source.slice(address.length)];
    address = closed;
  }
}

/** One line of Markdown, always escaped first. */
export function lineHtml(source: string): string {
  // Code, links and tags are put away while the rest is read, so that their signs are not taken for bold or italics.
  const kept: { html: string; raw: string }[] = [];
  const keep = (html: string, raw = '') => `\ue000${kept.push({ html, raw }) - 1}\ue001`;
  const raw = (value: string) => value.replace(/\ue000(\d+)\ue001/g, (_, at: string) => kept[Number(at)].raw);
  const open: string[] = [];
  let text = source.replace(/[\ue000\ue001]/g, '');
  text = text.replace(/(?<!`)(`{1,2})(?!`)([\s\S]*?[^`])\1(?!`)|\\([\\`*_~+=[\](){}#<>|!.-])/g, (whole: string, _: string, code: string | undefined, sign: string | undefined) =>
    keep(sign ? escapeHtml(sign) : '<code>' + escapeHtml(code!) + '</code>', sign ?? whole));
  text = text.replace(new RegExp(`${LINK.source}|${BARE.source}`, 'gi'), (whole: string, label?: string, target?: string, color?: string) => {
    if (label === undefined) {
      const [shown, rest] = splitAddress(whole);
      const address = readAddress(shown);
      return address ? keep(linkTag(address) + escapeHtml(shown) + '</a>', shown) + rest : whole;
    }
    const address = linkAddress(raw(target!));
    return address ? keep(linkTag(address, color)) + label + keep('</a>') : label;
  });
  text = text.replace(/<(\/?)(span|mark|u|br)\b([^<>]*)>/gi, (whole: string, closing: string, name: string, attributes: string) => {
    const tag = name.toLowerCase();
    if (closing) return open.at(-1) === tag ? keep(`</${open.pop()}>`) : keep(escapeHtml(whole));
    const html = styleTag(tag, attributes);
    if (html && tag !== 'br') open.push(tag);
    return keep(html ?? escapeHtml(whole));
  });
  text = escapeHtml(text);
  text = text.replace(/\*\*\*(?=\S)(.+?)(?<=\S)\*\*\*/g, '<strong><em>$1</em></strong>');
  text = text.replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*(?=\S)(.+?)(?<=\S)\*/g, '<em>$1</em>');
  text = text.replace(/(?<![\p{L}\p{N}_])_([^\s_](?:[^_]*[^\s_])?)_(?![\p{L}\p{N}_])/gu, '<em>$1</em>');
  text = text.replace(/~~(.+?)~~/g, '<del>$1</del>');
  text = text.replace(/\+\+(.+?)\+\+/g, '<u>$1</u>');
  text = text.replace(/==(.+?)==/g, '<mark>$1</mark>');
  return text.replace(/\ue000(\d+)\ue001/g, (_, at: string) => kept[Number(at)].html) + open.reverse().map((tag) => `</${tag}>`).join('');
}

const ITEM = /^(\s*)(?:- \[([ xX])\]|[-*+•]|(\d+)\.)\s+(.*)$/;
interface ListLine { indent: number; done?: boolean; number?: number; text: string }
function readItem(line: string): ListLine | null {
  const match = ITEM.exec(line);
  if (!match) return null;
  const [, space, box, number, text] = match;
  return { indent: space.replace(/\t/g, '    ').length, text, ...(box === undefined ? {} : { done: box !== ' ' }), ...(number === undefined ? {} : { number: Number(number) }) };
}
/** What has more space in front hangs from the item above it. */
function listHtml(lines: readonly ListLine[]): string {
  const output: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const first = lines[index];
    const alike = (line: ListLine) => (line.number === undefined) === (first.number === undefined) && (line.done === undefined) === (first.done === undefined);
    const items: string[] = [];
    while (index < lines.length && alike(lines[index])) {
      const item = lines[index++];
      const inside: ListLine[] = [];
      while (index < lines.length && lines[index].indent > item.indent) inside.push(lines[index++]);
      items.push((item.done === undefined ? '<li>' : `<li data-task="${item.done}"><input type="checkbox" aria-label="Tarea completada" contenteditable="false"${item.done ? ' checked' : ''}>`)
        + lineHtml(item.text) + (inside.length ? listHtml(inside) : '') + '</li>');
    }
    output.push(first.number === undefined ? `<ul>${items.join('')}</ul>` : `<ol${Number.isSafeInteger(first.number) && first.number !== 1 ? ` start="${first.number}"` : ''}>${items.join('')}</ol>`);
  }
  return output.join('');
}

/** Paragraphs, lists, quotes and code written in Markdown. */
export function textHtml(source: string): string {
  const lines = source.replace(/\r/g, '').split('\n');
  const output: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index += 1; continue; }
    if (line.startsWith('```')) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].startsWith('```')) code.push(lines[index++]);
      index += 1;
      output.push('<pre><code>' + escapeHtml(code.join('\n')) + '</code></pre>');
      continue;
    }
    const columnsMatch = /^:::columns\s+([2-5])$/.exec(line);
    if (columnsMatch) {
      const columns: string[] = [];
      let current: string[] = [];
      index += 1;
      while (index < lines.length && lines[index] !== ':::') {
        if (lines[index] === ':::column') { if (current.length) columns.push(textHtml(current.join('\n'))); current = []; }
        else current.push(lines[index]);
        index += 1;
      }
      if (current.length) columns.push(textHtml(current.join('\n')));
      index += 1;
      const count = Number(columnsMatch[1]);
      while (columns.length < count) columns.push('<p><br></p>');
      output.push('<div class="knote-preview-columns" style="--knote-columns:' + count + '">' + columns.map((column) => '<div class="knote-preview-column">' + column + '</div>').join('') + '</div>');
      continue;
    }
    const toggle = /^:::toggle\s*(.*)$/.exec(line);
    if (toggle) {
      const body: string[] = [];
      index += 1;
      while (index < lines.length && lines[index] !== ':::') body.push(lines[index++]);
      index += 1;
      output.push('<details><summary>' + escapeHtml(toggle[1] || 'Mostrar contenido') + '</summary><div>' + textHtml(body.join('\n')) + '</div></details>');
      continue;
    }
    if (line === '$$') {
      const equation: string[] = [];
      index += 1;
      while (index < lines.length && lines[index] !== '$$') equation.push(lines[index++]);
      index += 1;
      output.push('<div class="knote-equation">' + escapeHtml(equation.join('\n')) + '</div>');
      continue;
    }
    const formula = /^\$\$(.+)\$\$\s*$/.exec(line);
    if (formula) { output.push('<div class="knote-equation">' + escapeHtml(formula[1].trim()) + '</div>'); index += 1; continue; }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) { output.push(`<h${heading[1].length}>${lineHtml(heading[2])}</h${heading[1].length}>`); index += 1; continue; }
    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index])) quote.push(lines[index++].replace(/^>\s?/, ''));
      output.push('<blockquote>' + textHtml(quote.join('\n')) + '</blockquote>');
      continue;
    }
    if (ITEM.test(line)) {
      const items: ListLine[] = [];
      for (let item = readItem(line); item; item = index < lines.length ? readItem(lines[index]) : null) { items.push(item); index += 1; }
      output.push(listHtml(items));
      continue;
    }
    // The first line always counts: one that only looks like another block must not stop the reading.
    const paragraph: string[] = [lines[index++]];
    while (index < lines.length && lines[index].trim() && !/^(?:#{1,4}\s|```|:::columns\s+[2-5]$|:::toggle|\$\$|>\s?)/.test(lines[index]) && !ITEM.test(lines[index])) paragraph.push(lines[index++]);
    output.push('<p>' + lineHtml(paragraph.join('\n')).replaceAll('\n', '<br>') + '</p>');
  }
  return output.join('') || '<p><br></p>';
}

const allowedTags = new Set(['P', 'DIV', 'DL', 'DT', 'DD', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'STRIKE', 'DEL', 'MARK', 'A', 'BR', 'HR', 'DETAILS', 'SUMMARY', 'INPUT', 'SPAN', 'FIGURE', 'FIGCAPTION', 'IMG']);
const omittedTags = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT']);
export function safeBlockColor(value: string | null | undefined): string | null {
  return value && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : null;
}
function safeImageSource(value: string): string | null {
  if (!value.trim()) return null;
  if (/^knote-asset:[\da-f-]{20,}$/i.test(value)) return value;
  try {
    const url = new URL(value, window.location.origin);
    if (url.protocol === 'http:' || url.protocol === 'https:') return value;
  } catch { /* Ignore unsupported image URLs. */ }
  return null;
}
export function safeLanguage(value: string | null): string {
  return value && LANGUAGE_IDS.has(value) ? value : 'plaintext';
}
export function codeBlockText(block: HTMLElement): string {
  const code = block.firstElementChild;
  const canonical = !block.childElementCount
    || (block.childNodes.length === 1 && code?.tagName === 'CODE' && code.childElementCount === 0);
  if (canonical) return block.textContent ?? '';
  // A final <br> only makes a trailing blank line reachable; it is not part of the code.
  const holder = block.childNodes.length === 1 && code?.tagName === 'CODE' ? code : block;
  if (holder.lastChild?.nodeName === 'BR' && holder.childElementCount === 1) return holder.textContent ?? '';
  if (!block.textContent && block.querySelectorAll('br').length === 1) return '';
  if (block.isConnected) return block.innerText;
  const copy = block.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('br').forEach((line) => line.replaceWith('\n'));
  return copy.textContent ?? '';
}
export const TABLE_LIMITS = { columns: 16, rows: 200, header: 300, cell: 2000 } as const;
export interface EditorTableData extends Partial<Omit<TableStyle, 'columnWidths' | 'widthPercent'>> {
  caption: string;
  headers: string[];
  rows: string[][];
  headerless?: boolean;
  columnWidths?: number[];
  widthPercent?: number;
  offsetPercent?: number;
  headerHtml?: string[];
  rowHtml?: string[][];
}
export const EMPTY_TABLE: EditorTableData = {
  caption: 'Tabla',
  headers: ['Columna 1', 'Columna 2', 'Columna 3'],
  rows: [['', '', ''], ['', '', '']],
};
export function normalizeTableData(value: unknown): EditorTableData {
  if (!value || typeof value !== 'object') return { ...EMPTY_TABLE, headers: [...EMPTY_TABLE.headers], rows: EMPTY_TABLE.rows.map((row) => [...row]) };
  const candidate = value as Partial<EditorTableData>;
  const headers = Array.isArray(candidate.headers) ? candidate.headers.slice(0, TABLE_LIMITS.columns).map((item) => String(item ?? '').slice(0, TABLE_LIMITS.header)) : [...EMPTY_TABLE.headers];
  while (headers.length < 1) headers.push('Columna 1');
  const rows = Array.isArray(candidate.rows)
    ? candidate.rows.slice(0, TABLE_LIMITS.rows).map((row) => Array.from({ length: headers.length }, (_, index) => String(Array.isArray(row) ? row[index] ?? '' : '').slice(0, TABLE_LIMITS.cell)))
    : EMPTY_TABLE.rows.map(() => headers.map(() => ''));
  const headerHtml = Array.isArray(candidate.headerHtml) ? headers.map((text, column) => normalizedCellHtml(candidate.headerHtml?.[column], text)) : [];
  const rowHtml = Array.isArray(candidate.rowHtml) ? rows.map((row, index) => row.map((text, column) =>
    normalizedCellHtml(Array.isArray(candidate.rowHtml?.[index]) ? candidate.rowHtml[index][column] : undefined, text))) : [];
  const columnWidths = tableColumnWidths(candidate.columnWidths, headers.length);
  const widthPercent = typeof candidate.widthPercent === 'number' && Number.isFinite(candidate.widthPercent)
    ? Math.max(1, Math.min(100, candidate.widthPercent)) : 100;
  const offsetPercent = typeof candidate.offsetPercent === 'number' && Number.isFinite(candidate.offsetPercent)
    ? Math.max(0, Math.min(100 - widthPercent, candidate.offsetPercent)) : 0;
  return {
    caption: typeof candidate.caption === 'string' ? candidate.caption.slice(0, 200) : 'Tabla',
    headers,
    rows,
    ...(candidate.headerless === true && rows.length ? { headerless: true } : {}),
    ...(columnWidths ? { columnWidths } : {}),
    ...(widthPercent < 100 ? { widthPercent } : {}),
    ...(offsetPercent ? { offsetPercent } : {}),
    ...normalizeTableStyle({ ...candidate, columnWidths: undefined, widthPercent: undefined }, headers.length, rows.length),
    ...(headerHtml.some(Boolean) ? { headerHtml } : {}),
    ...(rowHtml.some((row) => row.some(Boolean)) ? { rowHtml } : {}),
  };
}

export function tableColumnWidths(value: unknown, count: number): number[] | undefined {
  if (!Array.isArray(value) || value.length !== count) return;
  if (!value.every((width: unknown) => typeof width === 'number' && Number.isFinite(width) && width > 0 && width <= 10_000)) return;
  return value;
}

const inlineCellTags = new Set(['BR', 'SPAN', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'STRIKE', 'DEL', 'MARK', 'A', 'CODE']);

export function readTableCell(element: ParentNode): { text: string; html: string } {
  function read(nodes: NodeListOf<ChildNode>): string {
    return Array.from(nodes, (node) => {
      if (node.nodeType === Node.TEXT_NODE) return escapeHtml(node.textContent ?? '');
      if (!(node instanceof HTMLElement) || omittedTags.has(node.tagName)) return '';
      const children = read(node.childNodes);
      if (node.matches('p,div')) return children + (node.nextSibling ? '<br>' : '');
      return inlineCellTags.has(node.tagName) ? sanitizeElement(node, children) : children;
    }).join('');
  }
  const html = read(element.childNodes);
  if (html === '<br>') return { text: '', html: '' };
  const template = document.createElement('template');
  template.innerHTML = html;
  template.content.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  return { text: template.content.textContent ?? '', html };
}

function normalizedCellHtml(value: unknown, text: string): string {
  if (typeof value !== 'string' || !value || value.length > 24_000) return '';
  const template = document.createElement('template');
  template.innerHTML = value;
  const cell = readTableCell(template.content);
  return cell.text === text && cell.html !== tableCellHtml(text) ? cell.html : '';
}

export function tableCellHtml(text: string, html?: string): string {
  return html || escapeHtml(text).replaceAll('\n', '<br>');
}

export function tableDataFromBlock(block: HTMLElement): EditorTableData {
  try { return normalizeTableData(JSON.parse(block.dataset.knoteTable || '')); }
  catch { return normalizeTableData(null); }
}
export function tableBlockHtml(data: EditorTableData): string {
  const placement = data.widthPercent ? ` style="--knote-table-width:${data.widthPercent}%;--knote-table-offset:${data.offsetPercent ?? 0}%"` : '';
  return `<div class="knote-table-block" contenteditable="false" data-knote-table="${escapeHtml(JSON.stringify(data))}"${placement}><br></div>`;
}
/** Rows and columns a table has, and the cells that are longer than a cell can be. */
export function measureTable(table: HTMLTableElement): { rows: number; columns: number; longCells: number } {
  const rows = Array.from(table.rows);
  const header = tableHeader(table);
  const tooLong = (cell: HTMLTableCellElement, limit: number) => (cell.textContent?.length ?? 0) > limit && readTableCell(cell).text.length > limit;
  return {
    rows: rows.length - (header ? 1 : 0),
    columns: rows.reduce((width, row) => Math.max(width, row.cells.length), 0),
    longCells: rows.reduce((count, row) => count + Array.from(row.cells).filter((cell) => tooLong(cell, row === header ? TABLE_LIMITS.header : TABLE_LIMITS.cell)).length, 0),
  };
}
function tableHeader(table: HTMLTableElement): HTMLTableRowElement | null {
  return table.tHead?.rows[0] ?? (table.rows[0]?.cells[0]?.tagName === 'TH' ? table.rows[0] : null);
}
/** Where each part of a table starts. Those after the first one repeat the first column, to know which row is which. */
function columnParts(width: number): number[][] {
  const all = Array.from({ length: width }, (_, index) => index);
  const parts = [all.slice(0, TABLE_LIMITS.columns)];
  for (let start = TABLE_LIMITS.columns; start < width; start += TABLE_LIMITS.columns - 1) parts.push([0, ...all.slice(start, start + TABLE_LIMITS.columns - 1)]);
  return parts;
}
/** A table that does not fit in one is shared out among several, with its header in all of them. */
function importedTables(table: HTMLTableElement): EditorTableData[] {
  const headerRow = tableHeader(table);
  const readRow = (row: HTMLTableRowElement) => Array.from(row.cells, readTableCell);
  const rows = Array.from(table.rows).filter((row) => row !== headerRow).map(readRow);
  const headers = headerRow ? readRow(headerRow) : [];
  const columns = columnParts(rows.reduce((width, row) => Math.max(width, row.length), Math.max(headers.length, 1)));
  const starts = Array.from({ length: Math.max(1, Math.ceil(rows.length / TABLE_LIMITS.rows)) }, (_, index) => index * TABLE_LIMITS.rows);
  const caption = table.caption?.textContent?.trim();
  const total = starts.length * columns.length;
  return starts.flatMap((start) => columns.map((part, index) => {
    const number = start / TABLE_LIMITS.rows * columns.length + index + 1;
    const body = rows.slice(start, start + TABLE_LIMITS.rows);
    return normalizeTableData({
      caption: caption && total > 1 ? `${caption.slice(0, 180)} (${number} de ${total})` : table.caption?.textContent,
      headers: part.map((column) => headers[column]?.text ?? ''),
      rows: body.map((row) => part.map((column) => row[column]?.text ?? '')),
      headerless: !headerRow,
      headerHtml: part.map((column) => headers[column]?.html),
      rowHtml: body.map((row) => part.map((column) => row[column]?.html)),
    });
  }));
}

export function safeFontSize(value: string | null | undefined): number | undefined {
  const match = /^(\d+(?:\.\d+)?)(pt|px)?$/i.exec(value?.trim() ?? '');
  if (!match) return;
  const size = Number(match[1]) * (match[2]?.toLowerCase() === 'px' ? 0.75 : 1);
  if (size >= 1 && size <= 180) return Math.round(size * 10) / 10;
}

export function textAlignment(value: string | null | undefined): 'left' | 'center' | 'right' | 'justify' | undefined {
  if (value === 'left' || value === 'center' || value === 'right' || value === 'justify') return value;
}

export function columnLayout(count: number, widths?: number[]): string {
  const tracks = widths?.map((width) => `minmax(0, ${width}fr)`).join(' ');
  const sizes = widths ? ` data-column-widths="${widths.join(',')}"` : '';
  return `class="knote-preview-columns" data-columns="${count}"${sizes} style="--knote-columns:${count}${tracks ? `;--knote-column-tracks:${tracks}` : ''}"`;
}

export function columnOffset(value: string | null | undefined): number {
  const offset = Number(value);
  return Number.isFinite(offset) ? Math.round(Math.max(0, Math.min(595, offset)) * 10) / 10 : 0;
}

export function columnHtml(html: string, offset = 0): string {
  const before = offset ? ` data-before="${offset}" style="--knote-column-before:${offset}pt"` : '';
  return `<div class="knote-preview-column"${before}>${html}</div>`;
}

export function calloutGlyph(value: string | null | undefined): string {
  const nodes: IconNode = CALL_OUT_ICONS.find((icon) => icon.id === value)?.node || CALL_OUT_ICONS[0].node;
  const children = nodes.map(([tag, attributes]) => {
    const safeAttributes = Object.entries(attributes).map(([name, attribute]) => `${name}="${escapeHtml(String(attribute))}"`).join(' ');
    return `<${tag}${safeAttributes ? ` ${safeAttributes}` : ''}></${tag}>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${children}</svg>`;
}
export function sanitizeNodes(nodes: NodeListOf<ChildNode> | ChildNode[]): string {
  return Array.from(nodes).map((node) => {
    if (node.nodeType === Node.TEXT_NODE) return escapeHtml((node.textContent || '').replaceAll('\u200b', ''));
    if (!(node instanceof HTMLElement)) return '';
    const tag = node.nodeName.toUpperCase();
    if (omittedTags.has(tag)) return '';
    if (node instanceof HTMLTableElement) return importedTables(node).map(tableBlockHtml).join('');
    if (tag === 'DIV' && node.classList.contains('knote-component')) {
      const data = readComponent(node.dataset.knoteComponent, node.dataset.knoteData);
      return data ? componentHtml(data) : '';
    }
    if (!allowedTags.has(tag)) return sanitizeNodes(Array.from(node.childNodes));
    if (tag === 'DIV' && node.classList.contains('knote-table-block')) return tableBlockHtml(tableDataFromBlock(node));
    return sanitizeElement(node, sanitizeNodes(node.childNodes));
  }).join('');
}

function sanitizeElement(node: HTMLElement, children: string): string {
  const tag = node.tagName;
  if (tag === 'BR') return '<br>';
  if (tag === 'HR') return node.classList.contains('knote-page-break') ? '<hr class="knote-page-break">' : '<hr>';
  if (tag === 'DIV' && node.classList.contains('knote-toc')) return '<div class="knote-toc" contenteditable="false"></div>';
  if (tag === 'IMG') {
    const assetId = node.getAttribute('data-asset-id') || '';
    const source = assetId && /^[\da-f-]{20,}$/i.test(assetId) ? `knote-asset:${assetId}` : safeImageSource(node.getAttribute('src') || '');
    if (!source) return '';
    const alt = escapeHtml(node.getAttribute('alt') || '');
    const assetAttr = source.startsWith('knote-asset:') ? ` data-asset-id="${escapeHtml(source.slice('knote-asset:'.length))}"` : '';
    return `<img src="${escapeHtml(source)}"${assetAttr} alt="${alt}" contenteditable="false">`;
  }
  if (tag === 'INPUT') {
    if (node.getAttribute('type') !== 'checkbox') return '';
    const checked = (node as HTMLInputElement).checked || node.hasAttribute('checked');
    return `<input type="checkbox" contenteditable="false"${checked ? ' checked' : ''}>`;
  }
  if (tag === 'DETAILS') {
    const color = safeBlockColor(node.dataset.knoteColor);
    const background = color ? ` data-knote-color="${color}" style="--knote-block-background:${color}"` : '';
    return `<details${background}${node.hasAttribute('open') ? ' open' : ''}${node.classList.contains('knote-pdf-reference') ? ' class="knote-pdf-reference"' : ''}>${children}</details>`;
  }
  if (tag === 'PRE') {
    const code = codeBlockText(node as HTMLElement);
    return `<pre data-language="${safeLanguage(node.getAttribute('data-language'))}" data-empty="${!code.trim()}"><code>${escapeHtml(code)}${!code || code.endsWith('\n') ? '<br>' : ''}</code></pre>`;
  }
  if (tag === 'OL') {
    const start = node.getAttribute('start');
    return `<ol${start && /^-?\d{1,9}$/.test(start) ? ` start="${start}"` : ''}>${children}</ol>`;
  }
  if (tag === 'FIGURE' && node.classList.contains('knote-image-block')) {
    const width = Math.min(100, Math.max(1, Number.parseFloat(node.getAttribute('data-width') || '100') || 100));
    const offset = Math.min(100 - width, Math.max(0, Number.parseFloat(node.getAttribute('data-offset') || '0') || 0));
    return `<figure class="knote-image-block" data-width="${width}" data-offset="${offset}" style="--knote-image-width:${width}%;--knote-image-offset:${offset}%">${children}</figure>`;
  }
  if (tag === 'FIGCAPTION') return `<figcaption data-placeholder="Añade un pie de foto…">${children}</figcaption>`;
  if (tag === 'MARK') {
    const color = safeBlockColor(node.getAttribute('data-knote-color'));
    return color
      ? `<mark data-knote-color="${color}" style="--knote-highlight-color:${color}">${children}</mark>`
      : `<mark>${children}</mark>`;
  }
  if (tag === 'DIV' && node.classList.contains('knote-callout')) {
    const type = node.dataset.knoteCallout === 'icon' ? 'icon' : 'plain';
    const icon = CALL_OUT_ICONS.some((candidate) => candidate.id === node.dataset.knoteIcon) ? node.dataset.knoteIcon! : 'archive';
    const color = safeBlockColor(node.dataset.knoteColor) || '#d4d4d8';
    const iconAttr = type === 'icon' ? ` data-knote-icon="${icon}"` : '';
    const body = node.querySelector(':scope > p');
    const empty = !body?.textContent?.trim();
    return `<div class="knote-callout knote-callout-${type}" data-knote-callout="${type}" data-empty="${empty}"${iconAttr} data-knote-color="${color}" style="--knote-callout-color:${color}">${children}</div>`;
  }
  if (tag === 'SPAN' && node.classList.contains('knote-callout-icon')) {
    const icon = CALL_OUT_ICONS.some((candidate) => candidate.id === node.dataset.knoteIcon) ? node.dataset.knoteIcon! : 'archive';
    return `<span class="knote-callout-icon" data-knote-icon="${icon}" contenteditable="false">${calloutGlyph(icon)}</span>`;
  }
  if (tag === 'A') {
    const address = linkAddress(node.getAttribute('href') || '');
    return address ? `${linkTag(address, node.dataset.knoteTextColor)}${children}</a>` : children;
  }
  if (tag === 'DIV' && node.classList.contains('knote-preview-columns')) {
    const rawCount = node.style.getPropertyValue('--knote-columns') || node.getAttribute('data-columns') || '2';
    const count = Math.min(5, Math.max(2, Number.parseInt(rawCount, 10) || 2));
    const widths = tableColumnWidths(node.dataset.columnWidths?.split(',').map(Number), count);
    return `<div ${columnLayout(count, widths)}>${children}</div>`;
  }
  if (tag === 'DIV' && node.classList.contains('knote-preview-column')) return columnHtml(children, columnOffset(node.dataset.before));
  if (tag === 'DIV' && node.classList.contains('knote-equation')) return `<div class="knote-equation" data-empty="${!node.textContent?.trim()}">${children}</div>`;
  if (tag === 'LI' && node.getAttribute('data-task') !== null) {
    const checkbox = node.querySelector<HTMLInputElement>(':scope > input[type="checkbox"]');
    const checked = checkbox?.checked ?? node.getAttribute('data-task') === 'true';
    const text = Array.from(node.childNodes).filter((child) => !(child instanceof HTMLInputElement)).map((child) => sanitizeNodes([child])).join('');
    return `<li data-task="${checked}"><input type="checkbox" aria-label="Tarea completada" contenteditable="false"${checked ? ' checked' : ''}>${text}</li>`;
  }
  const canonicalTag = ({ B: 'strong', I: 'em', STRIKE: 's' } as Record<string, string>)[tag] ?? tag.toLowerCase();
  const size = safeFontSize(node.style.fontSize);
  const weight = node.style.fontWeight;
  const fontWeight = weight === 'bold' || /^[6-9]00$/.test(weight) ? 'bold' : weight === 'normal' || /^[1-5]00$/.test(weight) ? 'normal' : '';
  const fontStyle = node.style.fontStyle;
  const alignment = node.matches('p,div,h1,h2,h3,h4,li,dt,dd') ? textAlignment(node.style.textAlign || node.getAttribute('align')) : undefined;
  const styles = [size && `font-size:${size}pt`, fontWeight && `font-weight:${fontWeight}`,
    /^(italic|oblique|normal)$/.test(fontStyle) && `font-style:${fontStyle}`, alignment && `text-align:${alignment}`].filter(Boolean);
  const textColor = tag === 'SPAN' ? safeBlockColor(node.getAttribute('data-knote-text-color')) : null;
  if (textColor) styles.push(`color:${textColor}`);
  if (tag === 'SPAN' && !styles.length) return children;
  const background = tag === 'BLOCKQUOTE' && safeBlockColor(node.dataset.knoteColor);
  if (background) styles.push(`--knote-block-background:${background}`);
  const colorAttribute = textColor ? ` data-knote-text-color="${textColor}"` : background ? ` data-knote-color="${background}"` : '';
  return `<${canonicalTag}${colorAttribute}${styles.length ? ` style="${styles.join(';')}"` : ''}>${children}</${canonicalTag}>`;
}

export function initialHtml(value: string): string {
  if (value.startsWith(RICH_PREFIX)) {
    const parsed = new DOMParser().parseFromString(value.slice(RICH_PREFIX.length), 'text/html');
    return sanitizeNodes(parsed.body.childNodes);
  }
  return textHtml(value);
}
