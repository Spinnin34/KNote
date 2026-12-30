import { ArrowDown, ArrowRight, Clock, ExternalLink } from '@lucide/vue';
import type { Content } from 'pdfmake/interfaces';
import { blanksOf, calculate, componentText, type ComponentData, type Piece } from '@/domain/components/catalog';
import { examMark, shuffled, worthOf, type ExamData, type QuestionData } from '@/domain/components/exam';
import { lineHtml } from '@/components/block-editor/content';
import { siteOf } from '@/components/document/tools';
import { inline, rich, codeBlock, insideColumns, table, type Writer } from './blocks';
import { chart, funnel, gantt, mind, spark } from './charts';
import { BAD, FAINT, GOOD, HALF, INK, LINE, MUTED, NIGHT, WASH, blend, inkOf, isColor, onColor, wash } from './colors';
import { textWidth } from './fonts';
import { at, type BoxLook, type Margins } from './paper';
import { glass, shadedPicture, tryPicture } from './pictures';
import { arc, bar, choiceMark, crossDisc, disc, File, figure, Folder, iconMark, iconOf, line, pills, stars, tickDisc, tile } from './shapes';

interface Item {
  title?: string; text?: string; icon?: string; color?: string; image?: string; url?: string; value?: number | string; max?: number; unit?: string; date?: string; done?: boolean | string[]; change?: string; trend?: string; mark?: string;
  points?: string[]; style?: string; day?: string; time?: string; price?: string; period?: string; action?: string; featured?: boolean; role?: string; author?: string; year?: string; keys?: string; front?: string; back?: string;
}
const number = (value: number, digits = 2) => value.toLocaleString('es-ES', { maximumFractionDigits: digits, useGrouping: true });
const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0].toLocaleUpperCase('es')).join('');
const web = (url: unknown): string | undefined => typeof url === 'string' && /^(?:https?:|mailto:|tel:)/i.test(url) ? url : undefined;
const RADIUS = 11;

/** One line of Markdown with a style. */
export function words(writer: Writer, text: unknown, style: Parameters<typeof inline>[2] = {}) {
  const holder = document.createElement('template');
  holder.innerHTML = lineHtml(String(text ?? ''));
  return Array.from(holder.content.childNodes).flatMap((child) => inline(writer, child, style));
}
const heading = (writer: Writer, text: unknown, size = 10.5, margin: Margins = [0, 0, 0, 3]): Content => ({ text: words(writer, text, { bold: true }), fontSize: size, lineHeight: 1.25, margin });
const note = (writer: Writer, text: unknown, margin: Margins = [0, 0, 0, 0], size = 8.5): Content => ({ text: words(writer, text), fontSize: size, color: MUTED, lineHeight: 1.3, margin });
const titled = (writer: Writer, text: unknown): Content[] => text ? [{ text: words(writer, text), font: 'Display', fontSize: 12.5, lineHeight: 1.2, margin: [0, 0, 0, 8] }] : [];
/** The surface of a card: white with a soft edge, or washed with its colour. */
const card = (color?: string, extra: BoxLook = {}): BoxLook => ({ fill: color ? wash(color, .09) : '#ffffff', stroke: color ? wash(color, .3) : LINE, radius: RADIUS, pad: [14, 13, 14, 9], ...extra });
const small = async (writer: Writer, text: unknown, width: number, color?: string): Promise<Content[]> => { const content = await rich(writer, text, width); return content.length ? [{ stack: content, fontSize: 9.3, color: color ?? '#45454d', lineHeight: 1.4 }] : []; };
const columnsFor = (count: number, wanted: number) => Math.max(1, Math.min(wanted, count === 4 && wanted === 3 ? 2 : count));

/** Cells whose content takes a while to be ready. */
async function grid(writer: Writer, items: readonly Item[], width: number, columns: number, make: (item: Item, inner: number, index: number) => Promise<{ content: Content[]; look: BoxLook }>, gap = 10): Promise<Content[]> {
  const own = (width - gap * (columns - 1)) / columns;
  const cells = [];
  for (const [index, item] of items.entries()) {
    const { content, look } = await make(item, own - 28, index);
    cells.push((cell: number, row: symbol) => writer.paper.box(content, cell, { ...look, row }));
  }
  return writer.paper.grid(cells, width, columns, gap);
}

/** A dark opening with the glass of KNote at its feet, or a photograph. */
export async function panel(writer: Writer, content: Content[], width: number, { color, image, foot = 62, pad = 24 }: { color: string; image?: unknown; foot?: number; pad?: number }): Promise<Content> {
  const source = typeof image === 'string' ? image : '';
  // The size of the picture depends on the text, which is known by the second pass; the photograph is prepared for a usual one.
  const photo = source ? await shadedPicture(source, width, 190, { radius: RADIUS + 3, under: writer.under }) : null;
  return writer.paper.box([{ stack: content, color: '#ffffff' }], width, {
    fill: NIGHT, radius: RADIUS + 3, pad: [pad, photo ? 74 : pad, pad, photo ? pad - 6 : foot],
    draw: ({ x, y, w, h }) => {
      if (photo) return [at({ image: photo, width: w, height: h }, x, y)];
      const ribbed = glass(w, h, color, { radius: RADIUS + 3, under: writer.under, tall: Math.min(h * .62, 118) });
      return ribbed ? [at({ image: ribbed, width: w, height: h }, x, y)] : [];
    },
  });
}

type Draw = (writer: Writer, data: ComponentData, width: number, items: Item[]) => Promise<Content[]> | Content[];
const color = (writer: Writer, data: ComponentData) => isColor(data.color) ? data.color : writer.accent;

const DRAW: Record<string, Draw> = {
  async banner(writer, data, width) {
    const centered = data.align === 'center', icon = iconOf(data.icon);
    return [await panel(writer, [
      ...(icon ? [{ ...iconMark(icon, 22, '#ffffff', [0, 0, 0, 10]) as object, alignment: centered ? 'center' : 'left' } as Content] : []),
      { stack: [...(data.label ? [{ text: words(writer, data.label), fontSize: 9, color: '#c9c9ce', margin: [0, 0, 0, 5] as Margins }] : []),
        { text: words(writer, data.title), font: 'Display', fontSize: 25, lineHeight: 1.08, characterSpacing: -.5 },
        ...(data.text ? [{ stack: await rich(writer, data.text, width - 60), color: '#d5d5da', margin: [0, 8, centered ? 0 : width * .16, 0] as Margins }] : [])], alignment: centered ? 'center' : 'left' },
    ], width, { color: color(writer, data), image: data.image })];
  },
  async quote(writer, data, width) {
    const accent = color(writer, data), photo = await tryPicture(data.image, { width: 30, ratio: 1, round: true });
    const author = [data.author, data.role].some(Boolean);
    return [writer.paper.box([
      { stack: await rich(writer, data.text, width - 34), font: 'Display', fontSize: 14.5, lineHeight: 1.32, color: INK },
      ...(author ? [line([...(photo ? [{ width: 30, content: { ...photo } as Content }] : []), { width: '*' as const, content: [{ text: words(writer, data.author, { bold: true }), fontSize: 9.5, margin: [0, photo ? 3 : 0, 0, 0] as Margins, lineHeight: 1.25 }, ...(data.role ? [note(writer, data.role)] : [])] }], 9, [0, 3, 0, 0])] : []),
    ], width, { pad: [22, 3, 12, 0], draw: ({ x, y, h }) => [at({ canvas: [{ type: 'rect', x: 0, y: 0, w: 3.5, h, r: 1.75, color: accent }] }, x, y)] })];
  },
  async bookmark(writer, data, width) {
    const link = web(data.url), icon = iconOf(data.icon), photo = await tryPicture(data.image, { width: 116, ratio: 1.5, radius: 7, under: isColor(data.color) ? wash(data.color, .09) : undefined });
    const inside: Content[] = [
      { text: words(writer, data.title, { bold: true, link }), fontSize: 11, lineHeight: 1.25, margin: [0, 0, 0, 3] }, ...await small(writer, data.text, width - 180),
      line([{ width: 9, content: iconMark(ExternalLink, 9, MUTED, [0, 1, 0, 0]) }, { width: '*', content: { text: writer.paper.text(siteOf(String(data.url ?? '')), { link }), fontSize: 8.5, color: MUTED } }], 5),
    ];
    const side: Content | null = photo ? { ...photo } : link ? { qr: link, fit: 58, foreground: INK, eccLevel: 'L' } : null;
    return [writer.paper.box([line([...(icon ? [{ width: 26, content: tile(icon, 26, color(writer, data)) }] : []), { width: '*', content: inside }, ...(side ? [{ width: photo ? 116 : 60, content: side }] : [])], 13)], width, card(isColor(data.color) ? data.color : undefined))];
  },
  video(writer, data, width) {
    const link = web(data.url);
    return [writer.paper.box([line([
      { width: 38, content: { ...disc(38, INK, `<g transform="translate(6.6 6) scale(.5)"><path d="M6 3l14 9-14 9z" fill="#ffffff"/></g>`) as object, ...(link ? { link } : {}) } as Content },
      { width: '*', content: [{ text: words(writer, data.title || 'Vídeo', { bold: true, link }), fontSize: 11, lineHeight: 1.25, margin: [0, 5, 0, 2] }, { text: writer.paper.text(`Ver en ${siteOf(String(data.url ?? ''))}`, { link }), fontSize: 8.5, color: MUTED }] },
      ...(link ? [{ width: 60, content: { qr: link, fit: 58, foreground: INK, eccLevel: 'L' } as Content }] : []),
    ], 13)], width, card())];
  },
  countdown(writer, data, width) {
    const [year, month, day] = String(data.date ?? '').split('-').map(Number), accent = color(writer, data);
    const now = new Date(), days = year ? Math.round((Date.UTC(year, month - 1, day) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000) : null;
    const date = year ? new Date(year, month - 1, day, 12) : null;
    return [writer.paper.box([line([
      { width: 50, content: writer.paper.box([{ text: date?.toLocaleDateString('es-ES', { month: 'short' }).replace('.', '').toUpperCase() ?? '', fontSize: 7.5, bold: true, color: inkOf(accent), alignment: 'center', lineHeight: 1 }, { text: String(day || '—'), font: 'Display', fontSize: 21, alignment: 'center', lineHeight: 1.05 }], 50, { fill: '#ffffff', radius: 9, stroke: wash(accent, .3), pad: [2, 7, 2, 3] }) },
      { width: '*', content: [heading(writer, data.title, 11.5, [0, 7, 0, 2]), note(writer, [date?.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), days === null ? '' : days > 1 ? `quedaban ${number(days)} días al exportar` : days === 1 ? 'quedaba un día al exportar' : days === 0 ? 'es hoy' : ''].filter(Boolean).join(' · '))] },
    ], 14)], width, card(accent, { pad: [12, 12, 14, 10] }))];
  },
  async tabs(writer, _data, width, items) {
    const inside: Content[] = [];
    for (const [index, item] of items.entries()) inside.push({ stack: [pills(writer.paper, [{ text: item.title ?? '', solid: true }], width - 30, { size: 8.5, margin: [0, index ? 6 : 0, 0, 8] }), ...await rich(writer, item.text, width - 30),
      ...(index + 1 < items.length ? [{ canvas: [{ type: 'line' as const, x1: 0, x2: width - 30, y1: 0, y2: 0, lineWidth: .7, lineColor: LINE }], margin: [0, 3, 0, 5] as Margins }] : [])] });
    return [writer.paper.box(inside, width, card(undefined, { pad: [15, 14, 15, 10] }))];
  },
  async steps(writer, data, width, items) {
    const accent = color(writer, data), own = isColor(data.color);
    const rows: Content[] = [];
    for (const [index, item] of items.entries()) {
      const size = data.style === 'dots' ? 9 : 21, offset = (21 - size) / 2, last = index === items.length - 1;
      const marker: Content = data.style === 'checks' ? choiceMark(item.done === true, 17, { color: inkOf(accent), margin: [2, 1.5, 0, 0] })
        : data.style === 'dots' ? disc(9, accent, '', [offset, 4.5, 0, 0])
          : writer.paper.box([{ text: String(index + 1), bold: true, fontSize: 9.5, alignment: 'center', lineHeight: 1, color: own ? onColor(accent) : '#ffffff' }], 21, { fill: own ? accent : INK, radius: 99, pad: [0, 4.9, 0, 4.6] });
      rows.push(writer.paper.box([line([{ width: 21, content: marker }, { width: '*', content: [{ text: words(writer, item.title, { bold: true }), fontSize: 10.5, lineHeight: 1.3, margin: [0, 3, 0, 2], ...(item.done === true ? { color: MUTED } : {}) }, ...await small(writer, item.text, width - 34)] }], 12, undefined, (item.text ?? '').length < 900)], width, {
        pad: [0, 0, 0, last ? 0 : 5],
        draw: ({ x, y, h }, sheet) => last && sheet.last ? [] : [at({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: 0, y2: Math.max(0, h - 27), lineWidth: 1.3, lineColor: LINE, lineCap: 'round' }] }, x + 10.5, y + 25)],
      }));
    }
    return [...titled(writer, data.title), ...rows];
  },
  async timeline(writer, data, width, items) {
    const rows: Content[] = [];
    for (const [index, item] of items.entries()) {
      const accent = isColor(item.color) ? item.color : color(writer, data), icon = iconOf(item.icon), last = index === items.length - 1;
      rows.push(writer.paper.box([line([{ width: 20, content: icon ? tile(icon, 20, accent) : disc(10, '#ffffff', `<circle cx="12" cy="12" r="9" fill="#ffffff" stroke="${accent}" stroke-width="5"/>`, [5, 3, 0, 0]) }, { width: '*', content: [
        ...(item.date ? [{ text: words(writer, item.date, { bold: true }), fontSize: 8.5, color: inkOf(accent), lineHeight: 1.2, margin: [0, 2, 0, 1] as Margins }] : []),
        { text: words(writer, item.title, { bold: true }), fontSize: 10.5, lineHeight: 1.3, margin: [0, item.date ? 0 : 2, 0, 2] }, ...await small(writer, item.text, width - 32)] }], 12, undefined, (item.text ?? '').length < 900)], width, {
        pad: [0, 0, 0, last ? 0 : 6],
        draw: ({ x, y, h }, sheet) => last && sheet.last ? [] : [at({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: 0, y2: Math.max(0, h - (icon ? 24 : 16)), lineWidth: 1.3, lineColor: LINE, lineCap: 'round' }] }, x + 10, y + (icon ? 23 : 17))],
      }));
    }
    return [...titled(writer, data.title), ...rows];
  },
  async cards(writer, data, width, items) {
    const columns = columnsFor(items.length, Number(data.columns ?? 3));
    return [...titled(writer, data.title), ...await grid(writer, items, width, columns, async (item, inner) => {
      const own = isColor(item.color) ? item.color : undefined, icon = iconOf(item.icon), link = web(item.url);
      const image = await tryPicture(item.image, { width: inner, ratio: 16 / 9, radius: 7, under: own ? wash(own, .09) : undefined });
      return { look: card(own), content: [
        ...(image ? [{ ...image, margin: [0, 0, 0, 9] as Margins } as Content] : []), ...(icon ? [tile(icon, 27, own ?? writer.accent, [0, 0, 0, 8])] : []),
        { text: words(writer, item.title, { bold: true, link }), fontSize: 11, lineHeight: 1.25, margin: [0, 0, 0, 3] }, ...await small(writer, item.text, inner),
        ...(link ? [{ text: writer.paper.text(siteOf(link), { link }), fontSize: 8, color: MUTED, margin: [0, 0, 0, 3] as Margins }] : []),
      ] };
    })];
  },
  async compare(writer, data, width, items) {
    return [...titled(writer, data.title), ...await grid(writer, items, width, Math.min(items.length > 4 ? 3 : 4, Math.max(1, items.length)), (item) => {
      const own = isColor(item.color) ? item.color : item.mark === 'check' ? '#1fa35f' : item.mark === 'cross' ? '#e5484d' : undefined;
      return Promise.resolve({ look: card(own), content: [heading(writer, item.title, 11, [0, 0, 0, 7]), ...(item.points ?? []).map((point) => line([
        { width: 12, content: item.mark === 'check' ? tickDisc(12, own!, [0, .8, 0, 0]) : item.mark === 'cross' ? crossDisc(12, own!, [0, .8, 0, 0]) : disc(4.5, own ? inkOf(own) : FAINT, '', [3, 4.6, 0, 0]) },
        { width: '*', content: { text: words(writer, point), fontSize: 9.5, lineHeight: 1.35 } }], 7, [0, 0, 0, 4]))] });
    })];
  },
  async faq(writer, data, width, items) {
    const rows: Content[] = [];
    for (const item of items) rows.push({ ...writer.paper.box([heading(writer, item.title, 10.5, [0, 0, 0, 3]), ...await small(writer, item.text, width - 28)], width, card(undefined, { fill: WASH, stroke: undefined, pad: [14, 11, 14, 8], margin: [0, 0, 0, 6] })) as object, ...(String(item.text ?? '').length < 900 ? { unbreakable: true } : {}) } as Content);
    return [...titled(writer, data.title), ...rows];
  },
  buttons: (writer, data, width, items) => [pills(writer.paper, items.map((item) => ({ text: item.title ?? '', icon: iconOf(item.icon), link: web(item.url), color: isColor(item.color) ? item.color : undefined, solid: item.style === 'solid', outline: item.style === 'outline' })), width, { size: 9.5, gap: 7, align: data.align === 'center' ? 'center' : 'left' })],
  badges: (writer, _data, width, items) => [pills(writer.paper, items.map((item) => ({ text: item.title ?? '', strong: item.value ? String(item.value) : undefined, icon: iconOf(item.icon), color: isColor(item.color) ? item.color : undefined, link: web(item.url) })), width, { size: 8.8 })],
  async stats(writer, data, width, items) {
    const longest = Math.max(...items.map((item) => textWidth(String(item.value ?? ''), 21, true)));
    const columns = Math.max(1, Math.min(items.length, longest > 105 ? 2 : longest > 78 || items.length === 3 || items.length === 6 ? 3 : 4));
    return [...titled(writer, data.title), ...await grid(writer, items, width, columns, (item, inner) => {
      const own = isColor(item.color) ? item.color : undefined, icon = iconOf(item.icon), tone = item.trend === 'up' ? GOOD : item.trend === 'down' ? BAD : MUTED;
      const trail = spark((item.points ?? []).map((value) => Number(value.replace(',', '.'))).filter(Number.isFinite), inner, own ?? writer.accent);
      return Promise.resolve({ look: card(own), content: [
        line([...(icon ? [{ width: 11, content: iconMark(icon, 11, own ? inkOf(own) : MUTED, [0, .5, 0, 0]) }] : []), { width: '*', content: { text: words(writer, item.title), fontSize: 9, color: MUTED, lineHeight: 1.2 } }], 5),
        { text: words(writer, item.value), font: 'Display', fontSize: textWidth(String(item.value ?? ''), 21, true) > inner ? 15 : 21, lineHeight: 1.2, characterSpacing: -.4, margin: [0, 3, 0, 0] },
        ...(item.change ? [{ text: words(writer, item.change, { bold: true }), fontSize: 8.8, color: tone, lineHeight: 1.2, margin: [0, 0, 0, 1] as Margins }] : []), ...(trail ? [trail] : []),
      ] });
    })];
  },
  async progress(writer, data, width, items) {
    const share = (item: Item) => Math.min(1, Math.max(0, Number(item.value ?? 0) / Number(item.max ?? 100)));
    const amount = (item: Item) => item.max || item.unit ? `${number(Number(item.value ?? 0))}${item.max ? ` / ${number(item.max)}` : ''}${item.unit ? ` ${item.unit}` : ''}` : `${Math.round(share(item) * 100)} %`;
    const tone = (item: Item) => isColor(item.color) ? item.color : color(writer, data);
    if (data.style === 'rings') {
      return [...titled(writer, data.title), ...await grid(writer, items, width, Math.min(4, Math.max(1, items.length)), (item, inner) => Promise.resolve({ look: card(), content: [
        figure(writer.paper, inner, 62, arc(inner / 2, 31, 26, 0, 1, '#ececf0', 6) + arc(inner / 2, 31, 26, 0, share(item), tone(item), 6, true), [{ text: `${Math.round(share(item) * 100)} %`, x: 0, y: 31, w: inner, size: 12, align: 'center', style: { font: 'Display', color: INK } }]),
        { text: words(writer, item.title, { bold: true }), fontSize: 9.5, alignment: 'center', lineHeight: 1.25, margin: [0, 6, 0, 1] }, ...(item.max || item.unit ? [{ text: writer.paper.text(amount(item)), fontSize: 8.3, color: MUTED, alignment: 'center' as const }] : []),
      ] }))];
    }
    return [...titled(writer, data.title), ...items.map((item): Content => ({ unbreakable: true, margin: [0, 0, 0, 9], stack: [
      line([{ width: '*', content: { text: words(writer, item.title), fontSize: 9.8, lineHeight: 1.25 } }, { width: 'auto', content: { text: writer.paper.text(amount(item), { bold: true }), fontSize: 9.3, lineHeight: 1.25 } }], 10, [0, 0, 0, 4]), bar(width, share(item), tone(item), 7)] }))];
  },
  rating: (writer, data, width, items) => [...titled(writer, data.title), ...items.map((item) => line([{ width: Math.min(width - 90, 230), content: { text: words(writer, item.title), fontSize: 10, lineHeight: 1.25 } }, { width: 70, content: stars(Number(item.value ?? 0), 12) }], 12, [0, 0, 0, 6]))],
  schedule(writer, data, width, items) {
    const days = [...new Set(items.map((item) => item.day ?? ''))], times = [...new Set(items.map((item) => item.time ?? ''))].sort((left, right) => left.localeCompare(right, 'es', { numeric: true }));
    const widths = insideColumns(width, [Math.min(1, .16 * (days.length + 1)), ...days.map(() => 1)]).map((value, index, all) => index ? value : Math.max(34, all[0]));
    const spare = (widths.reduce((sum, value) => sum + value, 0) - insideColumns(width, [1]).reduce((sum, value) => sum + value, 0) + days.length * 14) / Math.max(1, days.length);
    const inner = widths.map((value, index) => index ? value - Math.max(0, spare) : value), size = days.length > 5 ? 7.8 : 8.6;
    return [...titled(writer, data.title), table({ widths: inner, compact: true, margin: [0, 0, 0, 0], head: ['', ...days].map((day) => ({ text: writer.paper.text(day, { bold: true }), fontSize: size, alignment: 'center' })), rows: times.map((time) => [
      { text: writer.paper.text(time, { bold: true }), fontSize: size, color: MUTED, margin: [0, 5, 0, 0] },
      ...days.map((day, column): Content => { const found = items.filter((item) => item.day === day && item.time === time); return found.length ? { margin: [-3, 0, -3, 0], stack: found.map((item) => { const tone = isColor(item.color) ? item.color : writer.accent; return writer.paper.box([
        { text: words(writer, item.title, { bold: true }), fontSize: size, color: inkOf(tone), lineHeight: 1.2 }, ...(item.text ? [{ text: words(writer, item.text), fontSize: size - .9, color: '#45454d', lineHeight: 1.2 }] : [])], inner[column + 1] + 6, { fill: wash(tone, .16), radius: 5, pad: [6, 4, 4, 3], margin: [0, 1, 0, 1] }); }) } : { text: '' }; }),
    ]) })];
  },
  tree(writer, data, width) {
    const rows = String(data.text ?? '').split('\n').filter((row) => row.trim()).map((row): Content => {
      const [, name, comment] = /^(.*?)(?:\s+#\s+(.*))?$/.exec(row.trim())!, level = Math.floor(row.replace(/\t/g, '  ').search(/\S/) / 2), folder = name.endsWith('/');
      return line([{ width: 11, content: iconMark(folder ? Folder : File, 11, folder ? inkOf(writer.accent) : MUTED, [0, .8, 0, 0], folder ? wash(writer.accent, .25) : undefined) }, { width: '*', content: { text: [...writer.paper.text(name.replace(/\/$/, ''), { bold: folder }), ...(comment ? writer.paper.text(`   ${comment}`, { color: MUTED, fontSize: 8.3 }) : [])], fontSize: 9.3, lineHeight: 1.25 } }], 6, [level * 16, 0, 0, 3.5]);
    });
    return [...titled(writer, data.title), writer.paper.box(rows, width, { fill: WASH, stroke: LINE, radius: RADIUS, pad: [15, 12, 15, 9] })];
  },
  async swatches(writer, data, width, items) {
    const columns = Math.min(items.length > 6 ? 6 : Math.max(3, items.length), 6);
    return [...titled(writer, data.title), ...await grid(writer, items, width, columns, (item) => {
      const tone = item.color ?? '#ffffff';
      return Promise.resolve({ look: card(undefined, { pad: [10, 53, 6, 6], draw: ({ x, y, w }) => [at({ canvas: [{ type: 'rect', x: 5, y: 5, w: w - 10, h: 40, r: 7, color: tone, lineColor: blend(tone, .88, '#000000'), lineWidth: .5 }] }, x, y)] }), content: [
        ...(item.title ? [{ text: words(writer, item.title, { bold: true }), fontSize: 9, lineHeight: 1.2 }] : []), { text: writer.paper.text(tone, { font: 'Mono' }), fontSize: 7.8, color: MUTED, lineHeight: 1.3 }] });
    }, 8)];
  },
  async pricing(writer, data, width, items) {
    return [...titled(writer, data.title), ...await grid(writer, items, width, columnsFor(items.length, 3), async (item, inner) => {
      const tone = isColor(item.color) ? item.color : writer.accent, link = web(item.url);
      return { look: card(isColor(item.color) ? item.color : undefined, item.featured ? { stroke: tone, line: 1.6 } : {}), content: [
        ...(item.featured ? [pills(writer.paper, [{ text: 'Recomendado', color: tone }], inner, { size: 7.5, margin: [0, 0, 0, 7] })] : []), heading(writer, item.title, 10.5, [0, 0, 0, 1]),
        { text: [...words(writer, item.price, { font: 'Display' }), ...(item.period ? words(writer, ` ${item.period}`, { fontSize: 9, color: MUTED }) : [])], fontSize: 20, lineHeight: 1.25, margin: [0, 0, 0, 3] }, ...await small(writer, item.text, inner),
        ...(item.points ?? []).map((point) => line([{ width: 11, content: tickDisc(11, tone, [0, 1, 0, 0]) }, { width: '*', content: { text: words(writer, point), fontSize: 9.2, lineHeight: 1.3 } }], 7, [0, 2, 0, 3])),
        ...(link ? [{ ...pills(writer.paper, [{ text: item.action || 'Elegir', link, solid: item.featured }], inner, { size: 8.5, margin: [0, 6, 0, 3] }) as object } as Content] : []),
      ] };
    })];
  },
  async gallery(writer, data, width, items) {
    const columns = data.style === 'strip' ? Math.min(4, items.length) : items.length === 1 ? 1 : items.length === 2 || items.length === 4 ? 2 : 3, gap = 8, own = (width - gap * (columns - 1)) / columns;
    const cells: ((width: number) => Content)[] = [];
    for (const item of items) {
      const image = await tryPicture(item.image, { width: own, ratio: columns === 1 ? undefined : 4 / 3, maxHeight: 420, radius: 8, under: writer.under });
      if (image) cells.push(() => ({ stack: [{ ...image }, ...(item.title ? [note(writer, item.title, [2, 4, 0, 2])] : [])] }));
    }
    return cells.length ? [...titled(writer, data.title), ...writer.paper.grid(cells, width, Math.max(1, columns), gap)] : [];
  },
  async beforeafter(writer, data, width) {
    const own = (width - 10) / 2, cells: ((width: number) => Content)[] = [];
    for (const [source, label] of [[data.before, data.beforeLabel ?? 'Antes'], [data.after, data.afterLabel ?? 'Después']]) {
      const image = await tryPicture(source, { width: own, maxHeight: 320, radius: 9, under: writer.under });
      cells.push(() => ({ stack: [pills(writer.paper, [{ text: String(label) }], own, { size: 8, margin: [0, 0, 0, 5] }), ...(image ? [{ ...image } as Content] : [])] }));
    }
    return data.before || data.after ? [...titled(writer, data.title), ...writer.paper.grid(cells, width, 2)] : [];
  },
  async people(writer, data, width, items) {
    return [...titled(writer, data.title), ...await grid(writer, items, width, Math.min(items.length, items.some((item) => String(item.text ?? '').length > 60) ? 2 : 3), async (item, inner) => {
      const tone = isColor(item.color) ? item.color : writer.accent, link = web(item.url), face = await tryPicture(item.image, { width: 34, ratio: 1, round: true });
      return { look: card(undefined, { pad: [13, 12, 13, 9] }), content: [line([
        { width: 34, content: face ? { ...face } as Content : writer.paper.box([{ text: writer.paper.text(initials(item.title), { bold: true }), fontSize: 11.5, color: inkOf(tone), alignment: 'center', lineHeight: 1 }], 34, { fill: wash(tone, .18), radius: 99, pad: [0, 10.2, 0, 9.8] }) },
        { width: '*', content: [{ text: words(writer, item.title, { bold: true, link }), fontSize: 10.3, lineHeight: 1.25, margin: [0, item.role ? 3 : 10, 0, 1] }, ...(item.role ? [note(writer, item.role, [0, 0, 0, 2])] : []), ...await small(writer, item.text, inner - 44)] },
      ], 10)] };
    })];
  },
  async flow(writer, data, width, items) {
    const make = async (item: Item, inner: number) => { const icon = iconOf(item.icon), own = isColor(item.color) ? item.color : undefined; return { look: card(own, { fill: own ? wash(own, .12) : WASH, pad: [12, 11, 12, 7] }), content: [...(icon ? [iconMark(icon, 15, inkOf(own ?? writer.accent), [0, 0, 0, 6])] : []), { text: words(writer, item.title, { bold: true }), fontSize: 9.8, lineHeight: 1.25, margin: [0, 0, 0, 2] } as Content, ...await small(writer, item.text, inner)] }; };
    if (data.style === 'column') {
      const rows: Content[] = [];
      for (const [index, item] of items.entries()) { const { content, look } = await make(item, width * .7 - 24); rows.push({ unbreakable: true, margin: [width * .15, 0, width * .15, 0], stack: [...(index ? [{ ...iconMark(ArrowDown, 14, FAINT, [0, 5, 0, 5]) as object, alignment: 'center' } as Content] : []), writer.paper.box(content, width * .7, look)] }); }
      return [...titled(writer, data.title), ...rows];
    }
    const per = items.length <= 4 ? Math.max(1, items.length) : items.length === 5 || items.length === 6 || items.length === 9 ? 3 : 4, gap = 24, own = (width - gap * (per - 1)) / per;
    const cells: ((cell: number, row: symbol) => Content)[] = [];
    for (const [index, item] of items.entries()) {
      const { content, look } = await make(item, own - 24);
      cells.push((cell, row) => writer.paper.box(content, cell, { ...look, row, draw: ({ x, y, w, h }) => index + 1 < items.length && (index + 1) % per ? [at(iconMark(ArrowRight, 14, FAINT), x + w + 5, y + h / 2 - 7)] : [] }));
    }
    return [...titled(writer, data.title), ...writer.paper.grid(cells, width, per, gap)];
  },
  mindmap(writer, data, width) {
    const map = mind(writer, data, width);
    return map ? [map] : DRAW.tree(writer, { ...data, type: 'tree' }, width, []);
  },
  async matrix(writer, data, width, items) {
    const side = data.y ? 16 : 0, tones = ['#e5484d', '#d08a1f', '#1fa35f', '#338ced'];
    const cells = await grid(writer, items, width - side, 2, (item, _inner, index) => { const tone = isColor(item.color) ? item.color : tones[index % 4]; return Promise.resolve({ look: card(tone), content: [{ text: words(writer, item.title, { bold: true }), fontSize: 10.8, color: inkOf(tone), lineHeight: 1.25, margin: [0, 0, 0, 5] },
      ...(item.points ?? []).map((point) => line([{ width: 4, content: disc(4, tone, '', [0, 4.8, 0, 0]) }, { width: '*', content: { text: words(writer, point), fontSize: 9.4, lineHeight: 1.35 } }], 8, [0, 0, 0, 3]))] }); }, 8);
    return [...titled(writer, data.title), ...(data.y ? [{ text: writer.paper.text(`↑ ${String(data.y)}`), fontSize: 8.3, color: MUTED, margin: [0, 0, 0, 4] as Margins }] : []), { stack: cells, margin: [side / 2, 0, side / 2, 0] }, ...(data.x ? [{ text: writer.paper.text(`${String(data.x)} →`), fontSize: 8.3, color: MUTED, alignment: 'right' as const, margin: [0, 5, 0, 0] as Margins }] : [])];
  },
  gantt: (writer, data, width) => framed(writer, data, width, (inner) => gantt(writer, data, inner)),
  funnel: (writer, data, width) => framed(writer, data, width, (inner) => funnel(writer, data, inner)),
  chart: (writer, data, width) => framed(writer, data, width, (inner) => chart(writer, data, inner)),
  calculator(writer, data, width, items) {
    const left = (width - 10) * .5, right = width - 10 - left, row = Symbol('row');
    const pair = (name: string, value: string, inner: number, strong = false): Content => line([{ width: '*', content: { text: words(writer, name), fontSize: 9.5, color: strong ? '#d5d5da' : MUTED, lineHeight: 1.3 } }, { width: Math.min(inner * .55, textWidth(value, strong ? 13 : 10, true) + 8), content: { text: writer.paper.text(value, strong ? { font: 'Display' } : { bold: true }), fontSize: strong ? 13 : 10, alignment: 'right', lineHeight: 1.2, color: strong ? '#ffffff' : INK } }], 8, [0, 0, 0, 6]);
    return [...titled(writer, data.title), line([
      { width: left, content: writer.paper.box(items.map((item) => pair(item.title ?? '', `${number(Number(item.value ?? 0))} ${item.unit ?? ''}`.trim(), left - 28)), left, card(undefined, { row })) },
      { width: right, content: writer.paper.box(calculate(data).map((result) => pair(result.title, result.text || '—', right - 28, true)), right, { fill: INK, radius: RADIUS, pad: [14, 13, 14, 9], row }) },
    ], 10, undefined, true)];
  },
  counter(writer, data, width) {
    const value = Number(data.value ?? 0), goal = Number(data.goal ?? 0);
    return [writer.paper.box([line([{ width: '*', content: [heading(writer, data.title, 11, [0, goal ? 1 : 5, 0, 1]), ...(goal ? [note(writer, value >= goal ? 'Objetivo cumplido' : `Faltan ${number(goal - value)} para llegar a ${number(goal)}`)] : [])] },
      { width: 'auto', content: { text: [...writer.paper.text(number(value), { font: 'Display', fontSize: 21 }), ...(data.unit ? writer.paper.text(` ${String(data.unit)}`, { fontSize: 9, color: MUTED }) : [])], lineHeight: 1.15 } }], 12), ...(goal ? [bar(width - 28, value / goal, color(writer, data), 7, [0, 7, 0, 3])] : [])], width, card())];
  },
  habits(writer, data, width, items) {
    const days = ((data.days as string[] | undefined)?.length ? data.days as string[] : ['L', 'M', 'X', 'J', 'V', 'S', 'D']), mark = Math.min(15, Math.max(5, (width * .66) / days.length - 4)), slot = mark + 4;
    const names = width - days.length * slot - 36;
    const row = (first: Content, cells: Content[], last: Content, margin: Margins) => ({ columns: [{ width: names, stack: [first] }, ...cells.map((item) => ({ width: slot, stack: [item] })), { width: 36, stack: [last] }], columnGap: 0, margin, unbreakable: true }) as Content;
    return [...titled(writer, data.title), row({ text: '' }, days.map((day) => ({ text: writer.paper.text(day), fontSize: Math.min(8.5, slot * .55), color: MUTED, alignment: 'center', margin: [0, 0, 4, 0] })), { text: '' }, [0, 0, 0, 4]), ...items.map((item) => {
      const tone = isColor(item.color) ? item.color : writer.accent, done = new Set(Array.isArray(item.done) ? item.done : []);
      return row({ text: words(writer, item.title), fontSize: 9.8, lineHeight: 1.2, margin: [0, (mark - 12) / 2, 8, 0] }, days.map((_, index) => choiceMark(done.has(String(index + 1)), mark, { color: tone, round: true })), { text: `${days.filter((_, index) => done.has(String(index + 1))).length}/${days.length}`, fontSize: 8.5, color: MUTED, alignment: 'right', margin: [0, (mark - 10) / 2, 0, 0] }, [0, 0, 0, 7]);
    })];
  },
  timer: (writer, data, width) => [writer.paper.box([line([{ width: 28, content: tile(Clock, 28, color(writer, data)) }, { width: '*', content: { text: words(writer, data.title, { bold: true }), fontSize: 11, margin: [0, 6.5, 0, 0], lineHeight: 1.25 } }, { width: 'auto', content: { text: [...writer.paper.text(`${number(Number(data.minutes ?? 25))} min`, { font: 'Display', fontSize: 15 }), ...(data.rest ? writer.paper.text(`  +${number(Number(data.rest))} de descanso`, { fontSize: 8.8, color: MUTED }) : [])], margin: [0, 4, 0, 0], lineHeight: 1.2 } }], 12)], width, card())],
  shortcuts: (writer, data, width, items) => [...titled(writer, data.title), ...items.map((item, index): Content => {
    const keys = (item.keys ?? '').split('+').map((key) => key.trim()).filter(Boolean), sizes = keys.map((key) => Math.max(19, textWidth(key, 8.5, true) + 13));
    return { unbreakable: true, stack: [line([{ width: '*', content: { text: words(writer, item.title), fontSize: 9.8, margin: [0, 3, 0, 0], lineHeight: 1.25 } }, ...keys.map((key, at) => ({ width: sizes[at], content: writer.paper.box([{ text: writer.paper.text(key, { bold: true }), fontSize: 8.5, alignment: 'center', lineHeight: 1 }], sizes[at], { fill: WASH, stroke: '#d3d3d9', radius: 5, pad: [0, 4.6, 0, 4.2] }) }))], 4),
      ...(index + 1 < items.length ? [{ canvas: [{ type: 'line' as const, x1: 0, x2: width, y1: 0, y2: 0, lineWidth: .6, lineColor: LINE }], margin: [0, 4.5, 0, 4.5] as Margins }] : [])] };
  })],
  async sources(writer, data, width, items) {
    const rows: Content[] = [];
    for (const [index, item] of items.entries()) rows.push(line([{ width: 18, content: { text: `${index + 1}.`, fontSize: 9.3, bold: true, color: inkOf(writer.accent) } }, { width: '*', content: [
      { text: [...writer.paper.text([item.author, item.year && `(${item.year})`].filter(Boolean).join(' ') + (item.author || item.year ? '. ' : '')), ...words(writer, item.title, { bold: true, link: web(item.url) })], fontSize: 9.5, lineHeight: 1.35 },
      ...(web(item.url) ? [{ text: writer.paper.text(item.url!, { link: item.url }), fontSize: 8, color: MUTED, lineHeight: 1.25 }] : []), ...await small(writer, item.text, width - 26)] }], 6, [0, 0, 0, 6], true));
    return [...titled(writer, data.title), ...rows];
  },
  /** To print, cut along the edges and fold down the middle. */
  async flashcards(writer, data, width, items) {
    const rows: Content[] = [], half = width / 2;
    for (const item of items) {
      const [front, back] = [await rich(writer, item.front, half - 32), await rich(writer, item.back, half - 32)];
      rows.push({ unbreakable: true, stack: [writer.paper.box([{ columns: [{ width: half - 32, stack: [{ stack: front, bold: true }] }, { width: half - 32, stack: back }], columnGap: 32 } as Content], width, card(undefined, {
        pad: [16, 13, 16, 9], margin: [0, 0, 0, 7], draw: ({ x, y, w, h }) => [at({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: 0, y2: h - 16, lineWidth: .9, lineColor: '#cfcfd6', dash: { length: 3, space: 3 } }] }, x + w / 2, y + 8)] }))] });
    }
    return [...titled(writer, data.title), ...rows];
  },
  async glossary(writer, data, width, items) {
    const rows: Content[] = [], sorted = [...items].sort((left, right) => String(left.title).localeCompare(String(right.title), 'es'));
    for (const [index, item] of sorted.entries()) rows.push({ unbreakable: true, stack: [...(index ? [{ canvas: [{ type: 'line' as const, x1: 0, x2: width, y1: 0, y2: 0, lineWidth: .6, lineColor: LINE }], margin: [0, 2, 0, 7] as Margins }] : []), line([{ width: width * .27, content: { text: words(writer, item.title, { bold: true }), fontSize: 10, lineHeight: 1.3 } }, { width: '*', content: await small(writer, item.text, width * .73 - 14) }], 14)] });
    return [...titled(writer, data.title), ...rows];
  },
  field(writer, data, width) {
    const value = String(data.value ?? ''), kind = data.kind ?? 'text', label = heading(writer, data.title, 9.8, [0, 0, 0, 5]), hint = data.hint ? [note(writer, data.hint, [0, 4, 0, 0], 8.2)] : [];
    if (kind === 'check') return [line([{ width: 14, content: choiceMark(value === 'true', 14, { color: inkOf(writer.accent) }) }, { width: '*', content: [{ text: words(writer, data.title), fontSize: 10.3, lineHeight: 1.3 }, ...hint] }], 9)];
    if (kind === 'choice') return [{ unbreakable: true, stack: [label, ...((data.options as string[] | undefined) ?? []).map((option) => line([{ width: 12.5, content: choiceMark(option === value, 12.5, { round: true, color: inkOf(writer.accent), margin: [0, .5, 0, 0] }) }, { width: '*', content: { text: words(writer, option), fontSize: 10, lineHeight: 1.3 } }], 8, [0, 0, 0, 5])), ...hint] }];
    if (kind === 'scale') return [{ unbreakable: true, stack: [label, line(Array.from({ length: 10 }, (_, index) => ({ width: 24, content: writer.paper.box([{ text: String(index + 1), fontSize: 9.5, bold: true, alignment: 'center', lineHeight: 1, color: value === String(index + 1) ? '#ffffff' : INK }], 24, { ...(value === String(index + 1) ? { fill: inkOf(writer.accent) } : { fill: '#ffffff', stroke: '#cfcfd6' }), radius: 99, pad: [0, 6.6, 0, 6] }) })), 6), ...hint] }];
    return [{ unbreakable: true, stack: [label, answerBox(writer, value, width, kind === 'long' ? 74 : 0), ...hint] }];
  },
  async exam(writer, data, width) {
    writer.exam.next = 1;
    const exam = data as ExamData, mark = examMark(exam), tone = color(writer, data), graded = exam.state && exam.state !== 'open' && mark !== null;
    const facts = [exam.minutes && `${exam.minutes} minutos`, `Nota sobre ${number(exam.scale ?? 10)}`].filter(Boolean).join('  ·  ');
    const opening: Content[] = [...(exam.subject ? [{ text: words(writer, exam.subject), fontSize: 9, bold: true, color: inkOf(tone), margin: [0, 0, 0, 3] as Margins }] : []), { text: words(writer, exam.title), font: 'Display', fontSize: 21, lineHeight: 1.1, characterSpacing: -.4 }, { text: facts, fontSize: 9, color: MUTED, margin: [0, 4, 0, 0] }];
    const under = wash(tone, .09), ring = (share: number, look: string, round = false) => arc(35, 35, 30, 0, share, look, 6, round);
    const head = writer.paper.box([graded ? line([{ width: '*', content: opening }, { width: 70, content: figure(writer.paper, 70, 70, ring(1, wash(tone, .22)) + ring(mark / (exam.scale ?? 10), tone, true), [{ text: number(mark), x: 0, y: 32, w: 70, size: 18, align: 'center', style: { font: 'Display', color: INK } }, { text: `de ${number(exam.scale ?? 10)}`, x: 0, y: 47, w: 70, size: 7.5, align: 'center' }]) }], 14) : { stack: opening }], width, { fill: under, stroke: wash(tone, .3), radius: RADIUS + 2, pad: [20, 18, 20, 15] });
    const blank = (label: string, share: number) => ({ width: share, content: [{ text: label, fontSize: 8.3, color: MUTED, margin: [0, 0, 0, 13] as Margins }, { canvas: [{ type: 'line' as const, x1: 0, x2: share, y1: 0, y2: 0, lineWidth: .8, lineColor: '#bdbdc6' }] }] as Content[] });
    return [head, ...(graded ? [{ stack: await rich(writer, exam.feedback, width), margin: [0, 11, 0, 0] as Margins }] : [line([blank('Nombre', width * .62), blank('Fecha', width * .38 - 18)], 18, [0, 14, 0, 0])]), ...(exam.text ? [{ stack: await rich(writer, exam.text, width), margin: [0, 13, 0, -6] as Margins }] : [])];
  },
  question: (writer, data, width) => question(writer, data as QuestionData, width),
  custom: (writer, data, width) => pieces(writer, (data.content as Piece[] | undefined) ?? [], width),
};

function framed(writer: Writer, data: ComponentData, width: number, make: (width: number) => Content | null): Content[] {
  const drawing = make(width - 32);
  return drawing ? [{ unbreakable: true, stack: [writer.paper.box([...titled(writer, data.title), drawing], width, card(undefined, { pad: [16, 14, 16, 14] }))] }] : [];
}
/** What was written, or the room to write it by hand. */
function answerBox(writer: Writer, value: string, width: number, height = 0): Content {
  return writer.paper.box([value ? { text: writer.paper.text(value), fontSize: 10, lineHeight: 1.4 } : { canvas: [{ type: 'rect', x: 0, y: 0, w: 1, h: Math.max(13, height), color: '#ffffff' }] }], width, { fill: '#ffffff', stroke: '#cfcfd6', radius: 7, pad: [11, 7, 11, value ? 4 : 5] });
}

const STATES = { right: ['Bien', '#1fa35f', GOOD], partial: ['A medias', '#f2a93b', HALF], wrong: ['Mal', '#e5484d', BAD], pending: ['Por corregir', '#85858c', MUTED] } as const;
async function question(writer: Writer, data: QuestionData, width: number): Promise<Content[]> {
  const { kind = 'single', result } = data, order = writer.exam.next ? writer.exam.next++ : 0;
  const state = result?.state ?? (result ? 'pending' : undefined), graded = Boolean(state && state !== 'pending');
  const inner = width - 28, own = order ? inner - 32 : inner, answers = data.answers ?? [], accent = inkOf(writer.accent), worth = worthOf(data);
  const body: Content[] = [];
  let title: Content[];
  if (kind === 'blanks') {
    const { parts, gaps } = blanksOf(data.text ?? '');
    title = [{ text: parts.flatMap((part, index) => [...words(writer, part, { bold: true }), ...(index < gaps.length ? writer.paper.text(answers[index] ? ` ${answers[index]} ` : '\u00a0'.repeat(22), { decoration: 'underline', color: accent, bold: Boolean(answers[index]) }) : [])]), lineHeight: 1.6 }];
  } else title = [{ stack: await rich(writer, data.text, own - 60), bold: true, lineHeight: 1.35 }];
  const image = await tryPicture(data.image, { width: own, maxHeight: 230, radius: 7 });
  if (image) body.push({ ...image, margin: [0, 2, 0, 9] } as Content);
  const option = (text: Content[] | Content, chosen: boolean, round: boolean, correct?: boolean): Content => {
    const tone = graded && correct ? '#1fa35f' : graded && chosen ? '#e5484d' : undefined;
    return writer.paper.box([line([{ width: 13, content: tone && correct && !chosen ? tickDisc(13, tone) : choiceMark(chosen, 13, { round, color: tone ?? accent, mark: tone === '#e5484d' ? 'cross' : 'tick' }) }, { width: '*', content: text }], 9)], own, { fill: tone ? wash(tone, .1) : chosen ? wash(writer.accent, .07) : '#ffffff', stroke: tone ? wash(tone, .45) : chosen ? wash(writer.accent, .4) : LINE, radius: 8, pad: [10, 7, 10, 4.5], margin: [0, 0, 0, 5] });
  };
  if (kind === 'single' || kind === 'multiple') for (const item of data.options ?? []) body.push(option({ text: words(writer, item.text), fontSize: 9.8, lineHeight: 1.3 }, Boolean(item.chosen), kind === 'single', item.correct));
  else if (kind === 'boolean') { const half = (own - 8) / 2; body.push(line([['true', 'Verdadero'], ['false', 'Falso']].map(([id, label]) => ({ width: half, content: { ...writer.paper.box([line([{ width: 13, content: choiceMark(data.answer === id, 13, { round: true, color: graded ? String(Boolean(data.correct)) === id ? '#1fa35f' : '#e5484d' : accent }) }, { width: '*', content: { text: label, fontSize: 9.8, lineHeight: 1.3 } }], 9)], half, { fill: '#ffffff', stroke: LINE, radius: 8, pad: [10, 7, 10, 4.5] }) as object } as Content })), 8, [0, 0, 0, 5])); }
  else if (kind === 'match') {
    const partners = shuffled([...new Set((data.pairs ?? []).map((pair) => pair.right ?? ''))]), side = (own - 16) / 2;
    body.push(...(data.pairs ?? []).map((pair, index) => line([
      { width: side, content: writer.paper.box([line([{ width: '*', content: { text: [...writer.paper.text(`${index + 1}.  `, { bold: true }), ...words(writer, pair.left)], fontSize: 9.6, lineHeight: 1.3 } }, { width: answers[index] ? 'auto' : 28, content: answers[index] ? { text: writer.paper.text(`→ ${answers[index]}`, { bold: true }), fontSize: 9.3, color: accent, lineHeight: 1.3 } : { canvas: [{ type: 'line', x1: 0, x2: 28, y1: 11, y2: 11, lineWidth: .8, lineColor: '#bdbdc6' }] } }], 8)], side, { stroke: LINE, fill: '#ffffff', radius: 8, pad: [10, 7, 10, 4.5] }) },
      { width: side, content: partners[index] ? writer.paper.box([{ text: [...writer.paper.text(`${'abcdefghijklmnopqrstuvwxyz'[index]})  `, { bold: true }), ...words(writer, partners[index])], fontSize: 9.6, lineHeight: 1.3 }], side, { fill: WASH, radius: 8, pad: [10, 7, 10, 4.5] }) : { text: '' } },
    ], 16, [0, 0, 0, 5], true)));
  } else if (kind === 'order') body.push(...(answers.length ? answers : shuffled(data.sequence ?? [])).map((item, index) => writer.paper.box([line([{ width: 18, content: answers.length ? { text: `${index + 1}.`, bold: true, fontSize: 9.8, color: accent, lineHeight: 1.3 } : { canvas: [{ type: 'rect', x: 0, y: 0, w: 16, h: 13, r: 3.5, lineColor: '#bdbdc6', lineWidth: .8 }] } }, { width: '*', content: { text: words(writer, item), fontSize: 9.8, lineHeight: 1.3 } }], 8)], own, { fill: '#ffffff', stroke: LINE, radius: 8, pad: [10, 7, 10, 4.5], margin: [0, 0, 0, 5] })));
  else if (kind === 'long') body.push(data.answer ? answerBox(writer, data.answer, own) : { canvas: Array.from({ length: 6 }, (_, index) => ({ type: 'line' as const, x1: 0, x2: own, y1: 17 + index * 21, y2: 17 + index * 21, lineWidth: .7, lineColor: '#cfcfd6' })), margin: [0, 0, 0, 9] });
  else if (kind !== 'blanks') body.push(line([{ width: Math.min(own, 220), content: answerBox(writer, data.answer ?? '', Math.min(own, 220)) }, ...(data.unit ? [{ width: '*' as const, content: { text: words(writer, data.unit), margin: [0, 7, 0, 0] as Margins } }] : [])], 8, [0, 0, 0, 5]));
  if (data.hint && !graded) body.push(note(writer, `Pista: ${data.hint}`, [0, 3, 0, 4]));
  const comments = [...await small(writer, result?.feedback, own - 24), ...(graded ? await small(writer, data.explanation, own - 24) : [])];
  if (comments.length) body.push(writer.paper.box(comments, own, { fill: wash(STATES[state ?? 'pending'][1], .1), radius: 8, pad: [12, 9, 12, 6], margin: [0, 4, 0, 5] }));
  const points = `${graded ? `${number(result?.points ?? 0)} / ` : ''}${number(worth)} ${worth === 1 && !graded ? 'punto' : 'puntos'}`;
  const head = line([{ width: '*', content: title }, { width: graded ? 66 : 54, content: { stack: [pills(writer.paper, [{ text: graded ? STATES[state!][0] : points, color: graded ? STATES[state!][1] : undefined }], graded ? 66 : 54, { size: 7.8, align: 'right' }), ...(graded ? [{ text: points, fontSize: 7.8, color: MUTED, alignment: 'right' as const, margin: [0, 3, 0, 0] as Margins }] : [])] } }], 10, [0, 0, 0, 4]);
  const inside: Content[] = [head, ...body];
  const content = writer.paper.box([order ? line([{ width: 22, content: writer.paper.box([{ text: String(order), fontSize: 9.8, bold: true, color: '#ffffff', alignment: 'center', lineHeight: 1 }], 22, { fill: INK, radius: 7, pad: [0, 5.3, 0, 5] }) }, { width: '*', content: inside }], 10) : { stack: inside }], width, card(undefined, { pad: [14, 13, 14, 13] }));
  return [{ unbreakable: true, stack: [content] }];
}

const SIZES = { small: .82, medium: 1, large: 1.45 } as const;
async function pieces(writer: Writer, items: readonly Piece[], width: number): Promise<Content[]> {
  const result: Content[] = [];
  for (const piece of items) {
    const scale = SIZES[piece.size ?? 'medium'], own = isColor(piece.color) ? piece.color : undefined, alignment = piece.align === 'center' ? 'center' as const : piece.align === 'end' ? 'right' as const : undefined, icon = iconOf(piece.icon);
    const text = (size: number, style: Parameters<typeof words>[2], margin: Margins): Content => ({ text: words(writer, piece.text, { ...style, ...(own ? { color: inkOf(own) } : {}) }), fontSize: size * scale, lineHeight: 1.25, alignment, margin });
    switch (piece.piece) {
      case 'row': result.push(await pieceRow(writer, piece.children ?? [], width, piece.align)); break;
      case 'column': result.push({ stack: await pieces(writer, piece.children ?? [], width), alignment }); break;
      case 'grid': {
        const columns = Math.max(1, piece.columns ?? 2), cells: ((width: number) => Content)[] = [], inner = (width - 10 * (columns - 1)) / columns;
        for (const child of piece.children ?? []) { const content = await pieces(writer, [child], inner); cells.push(() => ({ stack: content })); }
        result.push({ stack: writer.paper.grid(cells, width, columns), margin: [0, 0, 0, 8] }); break;
      }
      case 'box': result.push(writer.paper.box(await pieces({ ...writer, under: own ? wash(own, .09) : undefined }, piece.children ?? [], width - 30), width, card(own, { pad: [15, 14, 15, 11], margin: [0, 0, 0, 8] }))); break;
      case 'title': result.push(text(13.5, { font: 'Display' }, [0, 0, 0, 5])); break;
      case 'value': result.push(text(22, { font: 'Display' }, [0, 0, 0, 4])); break;
      case 'label': result.push({ ...text(8.6, {}, [0, 0, 0, 4]) as object, ...(own ? {} : { color: MUTED }) } as Content); break;
      case 'text': result.push({ stack: await rich(writer, piece.text, width), alignment, ...(own ? { color: inkOf(own) } : {}), fontSize: 10 * scale }); break;
      case 'badge': result.push(pills(writer.paper, [{ text: piece.text ?? '', icon, color: own }], width, { margin: [0, 1, 0, 6] })); break;
      case 'button': result.push(pills(writer.paper, [{ text: piece.text ?? '', icon, color: own, link: web(piece.url), solid: true }], width, { size: 9.3, margin: [0, 2, 0, 7] })); break;
      case 'icon': if (icon) result.push(tile(icon, 26 * scale, own ?? writer.accent, [0, 0, 0, 6])); break;
      case 'image': { const image = await tryPicture(piece.image, { width: piece.size === 'small' ? Math.min(width, 90) : piece.size === 'medium' ? Math.min(width, 220) : width, maxHeight: 360, radius: 8, under: writer.under }); if (image) result.push({ ...image, margin: [0, 0, 0, 7] } as Content); break; }
      case 'bar': result.push(...(piece.text ? [note(writer, piece.text, [0, 0, 0, 3])] : []), bar(width, (piece.value ?? 0) / (piece.max ?? 100), own ?? writer.accent, 7, [0, 3, 0, 8])); break;
      case 'divider': result.push({ canvas: [{ type: 'line', x1: 0, x2: width, y1: 0, y2: 0, lineWidth: .7, lineColor: '#dcdce1' }], margin: [0, 5, 0, 9] }); break;
    }
  }
  return result;
}
/** Pieces side by side: the small ones take what they need and the rest share what is left. */
async function pieceRow(writer: Writer, items: readonly Piece[], width: number, align?: string): Promise<Content> {
  const gap = 11, needs = items.map((piece) => {
    const scale = SIZES[piece.size ?? 'medium'];
    if (piece.piece === 'icon') return 26 * scale;
    if (piece.piece === 'badge') return textWidth(piece.text ?? '', 8.5, true) + (piece.icon ? 28 : 16);
    if (piece.piece === 'button') return textWidth(piece.text ?? '', 9.3, true) + (piece.icon ? 32 : 18);
    if (piece.piece === 'value' && !piece.grow) return textWidth(piece.text ?? '', 22 * scale, true) + 6;
    if (piece.piece === 'image' && piece.size === 'small') return 90;
    if (piece.piece === 'label' && !piece.grow) return Math.min(width / 2, textWidth(piece.text ?? '', 8.6 * scale) + 6);
    return 0;
  });
  const free = width - gap * (items.length - 1) - needs.reduce((sum, value) => sum + value, 0), grow = items.reduce((sum, piece, index) => sum + (needs[index] ? 0 : piece.grow || 1), 0);
  const fits = free >= (grow ? 40 : 0);
  if (!fits) return { stack: await pieces(writer, items, width) };
  const cells = [];
  for (const [index, piece] of items.entries()) { const own = needs[index] || free * (piece.grow || 1) / grow; cells.push({ width: own, content: await pieces(writer, [piece], own) }); }
  const spare = grow ? 0 : free;
  return line(cells, align === 'between' && !grow && items.length > 1 ? gap + spare / (items.length - 1) : gap, [align === 'center' ? spare / 2 : align === 'end' ? spare : 0, 0, 0, 3]);
}

/** A component of KNote, drawn for paper. */
export async function componentContent(writer: Writer, data: ComponentData, width: number): Promise<Content[]> {
  const items = (Array.isArray(data.items) ? data.items : []) as Item[];
  const draw = Object.hasOwn(DRAW, data.type) ? DRAW[data.type] : undefined;
  if (draw && (items.length || !('items' in data))) return draw(writer, data, width, items);
  return draw ? [] : [codeBlock(writer, componentText(data), width)];
}
