import type { Content, ContentText } from 'pdfmake/interfaces';
import { ChevronDown, ImageOff } from '@lucide/vue';
import { CALL_OUT_ICONS, codeBlockText, columnOffset, initialHtml, LANGUAGES, safeFontSize, tableCellHtml, tableColumnWidths, tableDataFromBlock, textAlignment, textHtml } from '@/components/block-editor/content';
import { HOME, readAddress } from '@/domain/links';
import { readComponent } from '@/domain/components/block';
import { cellColor } from '@/domain/components/table-style';
import { FAINT, INK, LINE, MUTED, WASH, inkOf, isColor, wash } from './colors';
import { componentContent } from './components';
import { isDrawable } from './fonts';
import type { Margins, Paper, TextStyle } from './paper';
import { tryPicture } from './pictures';
import { choiceMark, iconMark, line } from './shapes';

/** Everything the blocks of one document share while they are written. */
export interface Writer {
  paper: Paper;
  accent: string;
  /** Tables of contents, so that titles know where they have to appear. */
  outlines: string[];
  /** Number of the next question, inside an exam. */
  exam: { next: number };
  /** Pictures that could not be opened. */
  missing: { count: number };
  /** Whether what is being written is on a coloured box, and which colour. */
  under?: string;
}
type Inline = TextStyle;
const BLOCKS = 'p,div,h1,h2,h3,h4,ul,ol,dl,dt,dd,blockquote,pre,hr,details,summary,figure,img,figcaption';
const RTL = /^[^\p{L}]*[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/u;

/** Whether it is short enough to keep whole instead of letting the end of a page cut it. */
const brief = (el: HTMLElement) => (el.textContent?.length ?? 0) < 900 && el.querySelectorAll('.knote-component,.knote-table-block,figure').length < 2;
const whole = (el: HTMLElement, content: Content): Content => brief(el) ? { ...content as object, unbreakable: true } as Content : content;

function textStyle(node: HTMLElement): Inline {
  const fontSize = safeFontSize(node.style.fontSize);
  const { fontWeight, fontStyle } = node.style;
  return { ...(fontSize ? { fontSize } : {}), ...(fontWeight ? { bold: fontWeight === 'bold' } : {}), ...(fontStyle ? { italics: fontStyle !== 'normal' } : {}) };
}

export function inline(writer: Writer, node: Node, inherited: Inline = {}): ContentText[] {
  if (!(node instanceof HTMLElement)) return node.textContent ? writer.paper.text(node.textContent, inherited) : [];
  if (node.tagName === 'BR') return [{ ...inherited, text: '\n' }];
  if (node.tagName === 'INPUT' || node.classList.contains('knote-callout-icon')) return [];
  const style: Inline = { ...inherited };
  switch (node.tagName) {
    case 'STRONG': case 'B': style.bold = true; break;
    case 'EM': case 'I': style.italics = true; break;
    case 'U': style.decoration = 'underline'; break;
    case 'DEL': case 'S': style.decoration = 'lineThrough'; style.color = MUTED; break;
    case 'MARK': style.background = wash(isColor(node.dataset.knoteColor) ? node.dataset.knoteColor : '#ffd84d', .25); break;
    case 'CODE': style.font = 'Mono'; style.background = '#efeff2'; if (typeof style.fontSize === 'number') style.fontSize *= .92; break;
    case 'SPAN': if (isColor(node.dataset.knoteTextColor)) style.color = inkOf(node.dataset.knoteTextColor); break;
    case 'A': {
      const address = readAddress(node.getAttribute('href') ?? '');
      if (!address) break;
      const own = node.dataset.knoteTextColor ?? node.closest<HTMLElement>('span[data-knote-text-color]')?.dataset.knoteTextColor;
      const color = isColor(own) ? own : writer.accent;
      style.link = address.startsWith('#') ? `${HOME}/${address}` : address;
      style.color = inkOf(color);
      style.decoration = 'underline';
      style.decorationColor = wash(color, .45);
    }
  }
  Object.assign(style, textStyle(node));
  return Array.from(node.childNodes).flatMap((child) => inline(writer, child, style));
}

/** Arabic and Hebrew are read from right to left, which the PDF does not know how to lay out: the paragraph is drawn whole. */
function rightToLeft(text: string, width: number, size: number, bold: boolean): Content | null {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return null;
  const scale = 4, leading = size * 1.6, font = `${bold ? 650 : 400} ${size}px "Inter Variable", system-ui, sans-serif`;
  context.font = font;
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let current = '';
    for (const word of paragraph.split(/\s+/)) {
      if (current && context.measureText(`${current} ${word}`).width > width) { lines.push(current); current = word; } else current = current ? `${current} ${word}` : word;
    }
    lines.push(current);
  }
  const stack = lines.map((value): Content => {
    context.canvas.width = Math.ceil(width * scale);
    context.canvas.height = Math.ceil(leading * scale);
    context.scale(scale, scale);
    context.font = font;
    context.direction = 'rtl';
    context.textAlign = 'right';
    context.fillStyle = INK;
    context.fillText(value, width, leading * .72);
    return { image: context.canvas.toDataURL('image/png'), width, height: leading };
  });
  return { stack, margin: [0, 0, 0, 6] };
}

const KEYWORDS = /\b(?:abstract|and|as|async|await|break|case|catch|class|const|continue|def|default|del|do|elif|else|enum|except|export|extends|false|finally|fn|for|from|func|function|global|if|implements|import|in|interface|is|lambda|let|match|mut|new|nil|None|not|null|or|package|pass|private|protected|public|pub|raise|return|self|static|struct|super|switch|this|throw|True|False|true|try|type|typeof|undefined|use|var|void|while|with|yield|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE|JOIN|ORDER|GROUP|BY|AND|OR|NOT)\b/;
const TOKENS = new RegExp(`(/\\*[\\s\\S]*?\\*/|//[^\\n]*|#[^\\n]*|--[^\\n]*)|("(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`)|(${KEYWORDS.source})|(\\b\\d[\\d_.]*\\b)`, 'g');
const TOKEN_COLORS = [undefined, '#8a8a94', '#1a7f4b', '#c81e33', '#9a5b00'];
/** Which signs open a comment depends on the language. */
const COMMENTS: Record<string, RegExp> = { '#': /^(?:python|ruby|bash|shell|yaml|toml|r|php)$/, '-': /^(?:sql|lua)$/, '/': /^(?:c|cpp|csharp|css|scss|go|java|javascript|jsx|json|kotlin|php|rust|swift|typescript)$/ };
export function codeText(writer: Writer, code: string, language = 'plaintext', size = 8.6): ContentText[] {
  const base: Inline = { font: 'Mono', fontSize: size, preserveLeadingSpaces: true };
  if (language === 'plaintext' || language === 'markdown') return writer.paper.text(code, base);
  const runs: ContentText[] = [];
  let from = 0;
  for (const match of code.matchAll(TOKENS)) {
    const kind = match.slice(1).findIndex(Boolean) + 1;
    if (kind === 1 && !COMMENTS[match[0][0]]?.test(language)) continue;
    if (match.index > from) runs.push(...writer.paper.text(code.slice(from, match.index), base));
    runs.push(...writer.paper.text(match[0], { ...base, color: TOKEN_COLORS[kind] }));
    from = match.index + match[0].length;
  }
  return [...runs, ...writer.paper.text(code.slice(from), base)];
}
export function codeBlock(writer: Writer, code: string, width: number, language = 'plaintext'): Content {
  const name = language === 'plaintext' ? '' : LANGUAGES.find(([id]) => id === language)?.[1] ?? '';
  return writer.paper.box([
    ...(name ? [{ text: name, fontSize: 7.5, bold: true, color: FAINT, lineHeight: 1, margin: [0, 0, 0, 7] as Margins }] : []),
    { text: codeText(writer, code || ' ', language), lineHeight: 1.45, wordBreak: 'break-all' } as Content,
  ], width, { fill: WASH, stroke: LINE, radius: 9, pad: [14, 11, 14, 8], margin: [0, 4, 0, 11] });
}

function cell(writer: Writer, value: string, html: string | undefined, style: Inline): ContentText[] {
  const template = document.createElement('template');
  template.innerHTML = tableCellHtml(value, html);
  return Array.from(template.content.childNodes).flatMap((child) => inline(writer, child, style));
}

export interface TableLook { /** A line of its own over the names of the columns. */ title?: Content; widths: (number | '*')[]; head?: Content[]; rows: Content[][]; fills?: (row: number, column: number) => string | undefined; headFills?: (column: number) => string | undefined; look?: 'lines' | 'grid' | 'zebra' | 'cards' | 'plain'; compact?: boolean; totals?: boolean; margin?: Margins }
/** A table with air: soft lines, no boxes unless they are asked for. */
export function table({ title, widths, head, rows, fills, headFills, look = 'lines', compact, totals, margin = [0, 5, 0, 12] }: TableLook): Content {
  const space = compact ? 3 : look === 'cards' ? 6 : 5, lead = title ? 1 : 0, header = (head ? 1 : 0) + lead, last = rows.length + header;
  return { margin, layout: {
    hLineWidth: (index: number) => index < lead ? 0 : look === 'plain' ? 0 : look === 'cards' ? (index && index < last ? 4 : 0) : index === 0 || index === last ? (look === 'grid' ? .7 : 0) : head && index === header || totals && index === last - 1 ? .9 : look === 'zebra' ? 0 : .6,
    vLineWidth: () => look === 'grid' ? .7 : 0,
    hLineColor: (index: number) => look === 'cards' ? '#ffffff' : (head && index === header) || (totals && index === last - 1) ? '#c9c9d0' : LINE,
    vLineColor: () => LINE,
    paddingLeft: () => title ? 7 : look === 'plain' ? 4 : 7, paddingRight: () => look === 'plain' ? 4 : 7, paddingTop: (row: number) => row < lead ? 0 : space, paddingBottom: (row: number) => row < lead ? 6 : space - 1,
    fillColor: (row: number, _node: unknown, column: number) => row < lead ? null : (row < header ? headFills?.(column) ?? (look === 'plain' || look === 'cards' ? null : WASH) : fills?.(row - header, column) ?? (look === 'cards' || look === 'zebra' && (row - header) % 2 ? WASH : null)),
  }, table: { headerRows: header, keepWithHeaderRows: header ? 1 : 0, dontBreakRows: rows.length > 1, widths, body: [...(title ? [[{ ...title as object, colSpan: widths.length }, ...widths.slice(1).map(() => '')]] : []), ...(head ? [head] : []), ...rows] as never }, fontSize: 9, lineHeight: 1.3 } as Content;
}
/** What is left for the content of the columns once their padding and lines are taken away. */
export const insideColumns = (width: number, shares: readonly number[], look?: TableLook['look']): number[] => {
  const total = shares.reduce((sum, value) => sum + value, 0) || 1;
  const free = Math.max(shares.length * 8, width - shares.length * (look === 'plain' ? 8 : 14) - (look === 'grid' ? (shares.length + 1) * .7 : 0));
  return shares.map((share) => free * share / total);
};

function documentTable(writer: Writer, element: HTMLElement, width: number): Content[] {
  const { caption, headers, rows, headerless, columnWidths, headerHtml, rowHtml, widthPercent = 100, offsetPercent = 0, ...style } = tableDataFromBlock(element);
  const own = width * widthPercent / 100, offset = width * offsetPercent / 100;
  const shares = columnWidths ?? headers.map(() => 1);
  const size = headers.length > 8 ? 7.5 : headers.length > 5 ? 8.3 : 9;
  const strong = (column: number) => writer.paper.text(headers[column], { bold: true });
  return [
    ...(caption ? [{ text: writer.paper.text(caption), style: 'caption', margin: [offset, 4, 0, 1] as Margins }] : []),
    { ...table({
      widths: insideColumns(own, shares, style.look ?? 'grid'), look: style.look ?? 'grid', compact: style.compact, totals: style.totals, margin: [offset, 4, Math.max(0, width - offset - own), 12],
      head: headerless ? undefined : headers.map((text, column) => ({ text: headerHtml?.[column] ? cell(writer, text, headerHtml[column], { bold: true }) : strong(column), alignment: style.align?.[column] })),
      headFills: (column) => { const color = style.columnColors?.[column] || style.color; return color ? wash(color, .22) : undefined; },
      rows: rows.map((row, index) => row.map((text, column) => ({
        text: cell(writer, text, rowHtml?.[index]?.[column], (style.firstColumn && !column) || (style.totals && index === rows.length - 1) ? { bold: true } : {}), alignment: style.align?.[column],
      }))),
      fills: (row, column) => { const color = cellColor(style, row, column); return color ? wash(color, .22) : undefined; },
    }) as object, fontSize: size, wordBreak: headers.length > 6 ? 'break-all' : undefined } as Content,
  ];
}

const HEADINGS = [{ fontSize: 21, margin: [0, 15, 0, 7] }, { fontSize: 16, margin: [0, 14, 0, 6] }, { fontSize: 13, margin: [0, 11, 0, 4] }, { fontSize: 11, margin: [0, 9, 0, 3] }] as const;

async function block(writer: Writer, el: HTMLElement, width: number, tight = false): Promise<Content[]> {
  const { paper } = writer;
  const nested = (margin: Margins, content: Content[]): Content[] => [{ stack: content, margin }];
  if (el.classList.contains('knote-component')) {
    const data = readComponent(el.dataset.knoteComponent, el.dataset.knoteData);
    return data ? nested([0, 6, 0, 13], await componentContent(writer, data, width)) : [];
  }
  if (el.classList.contains('knote-table-block')) return documentTable(writer, el, width);
  if (el.classList.contains('knote-toc')) {
    const id = el.dataset.outline ?? '';
    return [paper.box([{ toc: { id, title: { text: 'Contenido', font: 'Display', fontSize: 12.5, margin: [0, 0, 0, 5] }, textStyle: { fontSize: 9.5 }, numberStyle: { fontSize: 9.5, color: MUTED } } }], width, { fill: WASH, radius: 11, pad: [16, 14, 16, 10], margin: [0, 5, 0, 13] })];
  }
  if (el.classList.contains('knote-preview-columns')) {
    const cells = Array.from(el.children);
    const gap = 16, available = Math.max(1, width - gap * (cells.length - 1));
    const weights = tableColumnWidths(el.dataset.columnWidths?.split(',').map(Number), cells.length);
    const total = weights?.reduce((sum, weight) => sum + weight, 0) ?? Math.max(1, cells.length);
    const columns: Content[] = [];
    for (const [index, column] of cells.entries()) {
      const own = available * (weights?.[index] ?? 1) / total;
      const top = column instanceof HTMLElement ? columnOffset(column.dataset.before) : 0;
      columns.push({ width: own, stack: await blocks(writer, column, own), margin: [0, top, 0, 0] } as Content);
    }
    return [{ columns, columnGap: gap, margin: [0, 2, 0, 5] } as Content];
  }
  if (el.classList.contains('knote-pdf-reference') || (el.tagName === 'DETAILS' && /^Original de la página \d+$/.test(el.querySelector('summary')?.textContent ?? '')
    && el.querySelector('img[alt^="Página "][alt$=" del PDF"]'))) return [];
  if (el.tagName === 'IMG') {
    const source = el.dataset.assetId ? `knote-asset:${el.dataset.assetId}` : el.getAttribute('src') ?? '';
    if (!source) return [];
    const image = await tryPicture(source, { width, maxHeight: 560, radius: 8, under: writer.under });
    if (!image) {
      // Other sites may not let their pictures be copied. The rest of the document is still worth having.
      writer.missing.count += 1;
      const link = /^https?:\/\//i.test(source) ? source : undefined;
      return [paper.box([line([{ width: 13, content: iconMark(ImageOff, 13, MUTED, [0, .5, 0, 0]) }, { width: '*', content: { text: paper.text(el.getAttribute('alt')?.trim() || (link ? 'Ver la imagen' : 'Imagen no disponible'), { link }), fontSize: 9, color: MUTED, ...(link ? { decoration: 'underline' } : {}) } as Content }], 8)], width, { fill: WASH, radius: 8, pad: [13, 11, 13, 7], margin: [0, 5, 0, 6] })];
    }
    return [{ ...image, alignment: 'center', margin: [0, 5, 0, 6] }];
  }
  if (el.tagName === 'FIGURE') {
    const own = width * Number(el.dataset.width || 100) / 100, offset = width * Number(el.dataset.offset || 0) / 100;
    return [{ stack: await blocks(writer, el, own), margin: [offset, 2, Math.max(0, width - offset - own), 6], unbreakable: true }];
  }
  const alignment = textAlignment(el.style.textAlign);
  if (el.matches('h1,h2,h3,h4')) {
    const level = Number(el.tagName[1]) - 1;
    const { fontSize, margin } = HEADINGS[level];
    // The typeface is on the title and not on its words, so that tables of contents can write them with their own.
    const runs = Array.from(el.childNodes).flatMap((child) => inline(writer, child, textStyle(el)));
    runs.forEach((run) => { delete run.bold; });
    return [{ text: runs, font: 'Display', bold: true, headlineLevel: level + 1, fontSize, lineHeight: 1.18, alignment, margin: [...margin],
      ...(el.textContent?.trim() ? { outline: true, outlineText: el.textContent.trim() } : {}), ...(writer.outlines.length && el.textContent?.trim() ? { tocItem: writer.outlines, tocMargin: [level * 12, level ? -1 : 2, 0, 0], tocStyle: { lineHeight: 1.2, ...(level ? { color: '#4b4b53' } : { bold: true }) } } : {}) } as Content];
  }
  if (el.tagName === 'HR') {
    if (el.classList.contains('knote-page-break')) return [{ text: '', pageBreak: 'after' }];
    return [{ canvas: [{ type: 'line', x1: 0, x2: width, y1: 0, y2: 0, lineWidth: .8, lineColor: '#dcdce1' }], margin: [0, 9, 0, 12] }];
  }
  if (el.matches('ul,ol')) {
    const tasks = Boolean(el.querySelector(':scope > li[data-task]'));
    const items: Content[] = [];
    for (const item of el.children) {
      const inside = await blocks(writer, item, Math.max(20, width - (tasks ? 19 : 15)), true);
      if (!tasks) { items.push({ stack: inside, margin: [2, 0, 0, 3] }); continue; }
      const done = (item as HTMLElement).dataset.task === 'true';
      // The box stays with its text at the end of a page.
      items.push(line([{ width: 11.5, content: choiceMark(done, 11.5, { color: inkOf(writer.accent), margin: [0, 1.8, 0, 0] }) }, { width: '*', content: { stack: inside, ...(done ? { color: MUTED } : {}) } }], 7.5, [0, 0, 0, 4], (item.textContent ?? '').length < 900 && !item.querySelector('ul,ol,img')));
    }
    if (tasks) return [{ stack: items, margin: [0, 1, 0, tight ? 0 : 6] }];
    return [{ ...(el.tagName === 'OL' ? { ol: items, start: Number(el.getAttribute('start') || 1) } : { ul: items }), markerColor: inkOf(writer.accent), margin: [2, 1, 0, tight ? 0 : 6] } as Content];
  }
  if (el.tagName === 'PRE') return [codeBlock(writer, codeBlockText(el), width, el.dataset.language)];
  if (el.classList.contains('knote-equation')) {
    if (!el.textContent?.trim()) return [];
    return [paper.box([{ text: paper.text(el.textContent, { font: 'Mono', fontSize: 10 }), alignment: 'center', lineHeight: 1.4 }], width, { fill: WASH, radius: 9, pad: [14, 11, 14, 8], margin: [0, 4, 0, 10] })];
  }
  if (el.classList.contains('knote-callout')) {
    const color = isColor(el.dataset.knoteColor) && el.dataset.knoteColor !== '#d4d4d8' ? el.dataset.knoteColor : '';
    const fill = color ? wash(color, .2) : WASH;
    const icon = el.dataset.knoteCallout === 'icon' ? CALL_OUT_ICONS.find((item) => item.id === el.dataset.knoteIcon)?.icon : undefined;
    const body = await blocks({ ...writer, under: fill }, el, width - (icon ? 54 : 30));
    return [whole(el, paper.box([icon ? line([{ width: 15, content: iconMark(icon, 15, color ? inkOf(color) : INK, [0, .5, 0, 0]) }, { width: '*', content: body }], 9) : { stack: body }], width, { fill, radius: 10, pad: [15, 12, 15, 8], margin: [0, 5, 0, 11] }))];
  }
  if (el.tagName === 'DETAILS') {
    const color = isColor(el.dataset.knoteColor) ? el.dataset.knoteColor : '';
    const summary = el.querySelector(':scope > summary');
    const rest = document.createElement('div');
    rest.append(...Array.from(el.childNodes).filter((child) => child !== summary).map((child) => child.cloneNode(true)));
    const fill = color ? wash(color, .2) : '#ffffff';
    return [whole(el, paper.box([
      line([{ width: 12, content: iconMark(ChevronDown, 12, MUTED, [0, 1, 0, 0]) }, { width: '*', content: { text: summary ? inline(writer, summary, { bold: true }) : 'Detalle', margin: [0, 0, 0, 3] } }], 6),
      { stack: await blocks({ ...writer, under: fill }, rest, width - 48), margin: [18, 2, 0, 0] },
    ], width, { fill, stroke: color ? wash(color, .4) : LINE, radius: 10, pad: [15, 11, 15, 7], margin: [0, 4, 0, 10] }))];
  }
  if (el.tagName === 'BLOCKQUOTE') {
    const color = isColor(el.dataset.knoteColor) ? el.dataset.knoteColor : '';
    const fill = color ? wash(color, .2) : undefined;
    return [whole(el, paper.box([{ stack: await blocks({ ...writer, under: fill ?? writer.under }, el, width - 30), color: color ? INK : '#4b4b53' }], width, {
      fill, radius: 9, pad: [16, color ? 11 : 1, 14, color ? 7 : -2], margin: [0, 5, 0, 11],
      draw: ({ x, y, h }) => color ? [] : [{ canvas: [{ type: 'rect', x: 0, y: 0, w: 3, h, r: 1.5, color: writer.accent }], absolutePosition: { x, y } }],
    }))];
  }
  const runs = Array.from(el.childNodes);
  const flat = !runs.some((child) => child instanceof HTMLElement && child.matches(BLOCKS));
  if (el.tagName === 'P' || flat && el.matches('figcaption,dt,summary')) {
    const text = el.textContent ?? '';
    if (RTL.test(text) && !isDrawable(text)) {
      const drawn = rightToLeft(el.innerHTML.includes('<br') ? Array.from(el.childNodes, (child) => child.nodeName === 'BR' ? '\n' : child.textContent).join('') : text, width, 10.5, false);
      if (drawn) return [drawn];
    }
    if (el.tagName === 'FIGCAPTION') return text.trim() ? [{ text: inline(writer, el), style: 'caption', alignment: 'center' }] : [];
    if (el.tagName !== 'P') return [{ text: inline(writer, el, { bold: true }), margin: [0, 5, 0, 2] }];
    return [{ text: inline(writer, el), ...textStyle(el), alignment, margin: [0, 0, 0, 7] }];
  }
  if (el.tagName === 'DD') return [paper.box(await blocks(writer, el, width - 14), width, { pad: [14, 0, 0, -2], margin: [0, 0, 0, 8], draw: ({ x, y, h }) => [{ canvas: [{ type: 'rect', x: 0, y: 0, w: 2, h, r: 1, color: LINE }], absolutePosition: { x, y } }] })];
  return blocks(writer, el, width);
}

/** Things that must not be left alone at the bottom of a page go with what follows, when that is short enough to go with them. */
function keepTitles(content: Content[]): Content[] {
  const result: Content[] = [];
  for (let index = 0; index < content.length; index += 1) {
    const group: Content[] = [content[index]];
    const isTitle = (item: Content | undefined) => Boolean(item && typeof item === 'object' && 'headlineLevel' in item);
    while (isTitle(group.at(-1)) && index + 1 < content.length && group.length < 4) group.push(content[index += 1]);
    if (group.length === 1) { result.push(group[0]); continue; }
    const last = group.at(-1)!;
    const long = isTitle(last) || typeof last !== 'object' || 'pageBreak' in last || ('table' in last && (last.table?.body.length ?? 0) > 9) || JSON.stringify(last, (key, value: unknown) => key === 'svg' || key === 'image' ? '' : value).length > 14_000;
    if (long) result.push(...group);
    else result.push({ stack: group, unbreakable: true });
  }
  return result;
}

export async function blocks(writer: Writer, node: ParentNode, width: number, tight = false): Promise<Content[]> {
  const result: Content[] = [];
  let run: ContentText[] = [];
  const flush = () => {
    if (run.some((item) => String(item.text).trim())) result.push({ text: run, margin: [0, 0, 0, tight ? 1 : 5] });
    run = [];
  };
  for (const child of node.childNodes) {
    if (child instanceof HTMLElement && child.matches(BLOCKS)) { flush(); result.push(...await block(writer, child, width, tight)); }
    else run.push(...inline(writer, child));
  }
  flush();
  return keepTitles(result);
}

const holder = (html: string): DocumentFragment => { const template = document.createElement('template'); template.innerHTML = html; return template.content; };
/** The Markdown inside a component. */
export const rich = (writer: Writer, text: unknown, width: number): Promise<Content[]> => typeof text === 'string' && text.trim() ? blocks(writer, holder(textHtml(text)), width) : Promise.resolve([]);

/** Everything a document says. `outlines` are the tables of contents outside it that also list its titles. */
export async function documentContent(base: Writer, value: string, width: number): Promise<Content[]> {
  const content = holder(initialHtml(value));
  const empty = (node: Element | null) => node?.tagName === 'P' && !node.textContent?.trim() && !node.querySelector('img');
  while (empty(content.firstElementChild)) content.firstElementChild!.remove();
  while (empty(content.lastElementChild)) content.lastElementChild!.remove();
  const own = Array.from(content.querySelectorAll<HTMLElement>('.knote-toc'), (element) => (element.dataset.outline = `outline-${crypto.randomUUID()}`));
  // With nothing to list there is no table of contents.
  if (!content.querySelector('h1,h2,h3,h4')) { content.querySelectorAll('.knote-toc').forEach((element) => element.remove()); own.length = 0; }
  // Titles have to know every table of contents they go in before they are written.
  return blocks({ ...base, outlines: [...base.outlines, ...own], exam: { next: 0 } }, content, width);
}
/** Whether a document has titles of its own to list. */
export const titlesOf = (value: string): number => Array.from(holder(initialHtml(value)).querySelectorAll('h1,h2,h3,h4')).filter((title) => title.textContent?.trim()).length;
