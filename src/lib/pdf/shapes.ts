import { Check, File, Folder, Star, type LucideIcon } from '@lucide/vue';
import type { Content } from 'pdfmake/interfaces';
import { h, render } from 'vue';
import { pageIconOptions } from '@/domain/workspace/page-icons';
import { FAINT, INK, KNOTE_RED, LINE, MUTED, blend, inkOf, wash } from './colors';
import { textWidth } from './fonts';
import type { Margins, Paper, TextStyle } from './paper';

export type Icon = LucideIcon;
export { Check, File, Folder, Star };
export const iconOf = (id: unknown): Icon | undefined => pageIconOptions.find((option) => option.id === id)?.icon;

const drawings = new Map<Icon, string>();
/** What is inside the drawing of an icon, whatever its size and colour. */
export function iconPaths(icon: Icon): string {
  let paths = drawings.get(icon);
  if (paths === undefined) {
    const holder = document.createElement('div');
    render(h(icon), holder);
    paths = (holder.querySelector('svg')?.innerHTML ?? '').replace(/<!--[\s\S]*?-->/g, '');
    render(null, holder);
    drawings.set(icon, paths);
  }
  return paths;
}
const frame = (inside: string, size: number, box: string, margin?: Margins): Content => ({ svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${size}" height="${size}">${inside}</svg>`, width: size, height: size, ...(margin ? { margin } : {}) });
export const iconGroup = (icon: Icon, color: string, fill = 'none', stroke = 2) => `<g fill="${fill}" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${iconPaths(icon)}</g>`;
export const iconMark = (icon: Icon, size: number, color: string, margin?: Margins, fill?: string): Content => frame(iconGroup(icon, color, fill), size, '0 0 24 24', margin);

/** An icon on a small square of its colour. */
export function tile(icon: Icon, size: number, color: string, margin?: Margins, solid = false): Content {
  const inside = 24 * .56, edge = (24 - inside) / 2;
  return frame(`<rect width="24" height="24" rx="7" fill="${solid ? color : wash(color, .16)}"/><g transform="translate(${edge} ${edge}) scale(${inside / 24})">${iconGroup(icon, solid ? '#ffffff' : inkOf(color), 'none', 2.1)}</g>`, size, '0 0 24 24', margin);
}
export function disc(size: number, color: string, inside = '', margin?: Margins): Content { return frame(`<circle cx="12" cy="12" r="12" fill="${color}"/>${inside}`, size, '0 0 24 24', margin); }
const TICK = (color: string) => `<path d="M7.2 12.4l3.2 3.2 6.4-7" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
const CROSS = (color: string) => `<path d="M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round"/>`;
export const tickDisc = (size: number, color: string, margin?: Margins): Content => disc(size, wash(color, .18), TICK(inkOf(color)), margin);
export const crossDisc = (size: number, color: string, margin?: Margins): Content => disc(size, wash(color, .18), CROSS(inkOf(color)), margin);

/** A box to tick, or a circle when only one can be chosen. */
export function choiceMark(on: boolean, size: number, { color = INK, round = false, mark = 'tick' as 'tick' | 'cross', margin }: { color?: string; round?: boolean; mark?: 'tick' | 'cross'; margin?: Margins } = {}): Content {
  const shape = (look: string) => round ? `<circle cx="12" cy="12" r="10.6" ${look}/>` : `<rect x="1.4" y="1.4" width="21.2" height="21.2" rx="6" ${look}/>`;
  return frame(on ? shape(`fill="${color}"`) + (mark === 'cross' ? CROSS('#ffffff') : TICK('#ffffff')) : shape(`fill="#ffffff" stroke="${blend(MUTED, .5)}" stroke-width="1.6"`), size, '0 0 24 24', margin);
}

/** The pencil stroke of KNote. On paper its white part is ink. */
export function brand(size: number, onDark = false, margin?: Margins): Content {
  const start = onDark ? '#ffffff' : INK, middle = onDark ? '#ff949a' : '#a3121f';
  return frame(`<defs><linearGradient id="a" x1="82" y1="0" x2="144" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${start}"/><stop offset=".72" stop-color="${middle}"/><stop offset="1" stop-color="#ff3542"/></linearGradient><linearGradient id="b" x1="112" y1="92" x2="124" y2="113" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ff2430"/><stop offset="1" stop-color="#b80a26"/></linearGradient></defs>
<path fill="url(#b)" d="M143.4 74 C143.4 80 142 87 139.5 92 C135 103 131 108 124 110.5 C113 114 103 112.5 93.5 119 C93.5 108 98 100.5 106 97 C116 92.5 126 93.5 134 88.5 C139 85 141 80 141 74 Z"/>
<path fill="url(#a)" d="M37.7 116.5 C39.5 111 43 106 45.5 102 L75 54.5 C82 44 90 40 103.5 40 C127 40 143.5 53 143.5 75 L141 75 C141 66 136 60 127.5 60 C119.5 60 114 64 109 71.5 L80 116 C75 124 71 130 65 135 C60 124 50 116.8 37.7 116.5 Z"/>
<path fill="${start}" d="M37 121 C47 121.5 55.5 128 60 137.6 L40 147.3 C37 148.5 35 146.5 35 144 Z"/>`, size, '30 36 116 116', margin);
}

/** Things in a line, each as wide as it says. `'*'` takes what is left. */
export const line = (items: { width: number | '*' | 'auto'; content: Content | Content[] }[], gap = 8, margin?: Margins, unbreakable = false): Content =>
  ({ columns: items.map(({ width, content }) => ({ width, stack: Array.isArray(content) ? content : [content] })), columnGap: gap, ...(margin ? { margin } : {}), ...(unbreakable ? { unbreakable } : {}) }) as Content;

export interface Pill { text: string; color?: string; icon?: Icon; link?: string; solid?: boolean; outline?: boolean; strong?: string }
const pillWidth = (pill: Pill, size: number) => textWidth(pill.text, size, true) + (pill.strong ? textWidth(pill.strong, size, true) + size * .5 : 0) + (pill.icon ? size * 1.45 : 0) + size * 1.7;
/** Short texts on round coloured labels, in as many lines as they need. */
export function pills(paper: Paper, items: readonly Pill[], width: number, { size = 8.5, align = 'left' as 'left' | 'center' | 'right', gap = 5, margin = [0, 0, 0, 0] as Margins } = {}): Content {
  const lines: Pill[][] = [[]];
  let taken = 0;
  for (const item of items) {
    const own = Math.min(width, pillWidth(item, size));
    if (lines.at(-1)!.length && taken + own > width) { lines.push([]); taken = 0; }
    lines.at(-1)!.push(item);
    taken += own + gap;
  }
  return { margin, stack: lines.filter((row) => row.length).map((row, index) => {
    const widths = row.map((item) => Math.min(width, pillWidth(item, size)));
    const spare = align === 'left' ? 0 : Math.max(0, width - widths.reduce((sum, value) => sum + value, 0) - gap * (row.length - 1)) / (align === 'center' ? 2 : 1);
    return { ...line(row.map((item, at) => {
      const color = item.color, ink = item.solid ? '#ffffff' : color ? inkOf(color) : INK;
      const fill = item.outline ? '#ffffff' : item.solid ? inkOf(color ?? INK) : color ? wash(color, .15) : '#efeff2';
      const text: Content = { text: [...paper.text(item.text, { link: item.link }), ...(item.strong ? paper.text(' ' + item.strong, { bold: true }) : [])], fontSize: size, bold: !item.strong, color: ink, lineHeight: 1, alignment: item.icon ? 'left' : 'center' };
      return { width: widths[at], content: paper.box([item.icon ? line([{ width: size * 1.1, content: iconMark(item.icon, size * 1.1, ink, [0, size * .04, 0, 0]) }, { width: '*', content: text }], size * .4) : text], widths[at], {
        fill, stroke: item.outline ? color ? blend(color, .5) : LINE : undefined, radius: 99, pad: [item.icon ? size * .75 : size * .3, size * .42, size * .3, size * .42],
      }) };
    }), gap, [spare, index ? gap : 0, 0, 0]) as object, unbreakable: true } as Content;
  }) };
}

export interface Label { text: string; x: number; y: number; w: number; size?: number; align?: 'left' | 'center' | 'right'; style?: TextStyle }
/** A drawing of a known size with words placed on it. */
export function figure(paper: Paper, width: number, height: number, shapes: string, labels: readonly Label[], margin: Margins = [0, 0, 0, 0]): Content {
  return { margin, unbreakable: true, stack: [
    { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${shapes || '<g/>'}</svg>`, width, height },
    ...labels.map(({ text, x, y, w, size = 8.5, align = 'left', style = {} }): Content => ({
      relativePosition: { x, y: y - height - size * .62 }, columnGap: 0,
      columns: [{ width: w, text: paper.text(text, { fontSize: size, color: MUTED, ...style }), alignment: align, lineHeight: 1, noWrap: true }],
    })),
  ] };
}
/** A label that does not go past its place. */
export function fit(text: string, width: number, size: number, bold = false): string {
  if (textWidth(text, size, bold) <= width * 1.06) return text;
  let end = text.length;
  while (end > 1 && textWidth(text.slice(0, end) + '…', size, bold) > width * 1.06) end -= 1;
  return text.slice(0, end).trimEnd() + '…';
}

export function bar(width: number, share: number, color: string, height = 6, margin?: Margins): Content {
  const full = Math.min(1, Math.max(0, share)) * width;
  return { canvas: [{ type: 'rect', x: 0, y: 0, w: width, h: height, r: height / 2, color: '#ececf0' }, ...(full > .5 ? [{ type: 'rect' as const, x: 0, y: 0, w: Math.max(height, full), h: height, r: height / 2, color }] : [])], ...(margin ? { margin } : {}) };
}
/** Part of a ring, clockwise from the top. */
export function arc(cx: number, cy: number, radius: number, from: number, to: number, color: string, thickness: number, round = false): string {
  if (to - from >= .9999) return `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="${color}" stroke-width="${thickness}"/>`;
  if (to <= from) return '';
  const point = (share: number) => `${(cx + radius * Math.sin(share * Math.PI * 2)).toFixed(2)} ${(cy - radius * Math.cos(share * Math.PI * 2)).toFixed(2)}`;
  return `<path d="M${point(from)}A${radius} ${radius} 0 ${to - from > .5 ? 1 : 0} 1 ${point(to)}" fill="none" stroke="${color}" stroke-width="${thickness}" stroke-linecap="${round ? 'round' : 'butt'}"/>`;
}
export function stars(value: number, size = 11, margin?: Margins): Content {
  const inside = Array.from({ length: 5 }, (_, at) => `<g transform="translate(${at * 27} 0)">${iconGroup(Star, at < Math.round(value) ? '#e9a100' : '#d7d7dd', at < Math.round(value) ? '#ffbd1f' : 'none', 1.6)}</g>`).join('');
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 132 24" width="${size * 5.5}" height="${size}">${inside}</svg>`, width: size * 5.5, height: size, ...(margin ? { margin } : {}) };
}
export { FAINT, INK, KNOTE_RED, LINE, MUTED };
