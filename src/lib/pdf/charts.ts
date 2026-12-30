import type { Content } from 'pdfmake/interfaces';
import { PALETTE, type ComponentData } from '@/domain/components/catalog';
import { mindMap, type Branch } from '@/domain/components/outline';
import type { Writer } from './blocks';
import { FAINT, INK, inkOf, isColor, wash } from './colors';
import { textWidth } from './fonts';
import { arc, figure, fit, type Label } from './shapes';

interface Figure { title?: string; value?: number; color?: string }
const number = (value: number, digits = 2) => value.toLocaleString('es-ES', { maximumFractionDigits: digits, useGrouping: true });
const round = (value: number) => Math.round(value * 100) / 100;

/** Round steps that cover the figures, zero included. */
function scale(values: readonly number[]): { low: number; high: number; ticks: number[] } {
  const [least, most] = [Math.min(0, ...values), Math.max(0, ...values)];
  const span = most - least || 1, power = 10 ** Math.floor(Math.log10(span / 4));
  const step = [1, 2, 2.5, 5, 10].map((value) => value * power).find((value) => span / value <= 5) ?? power * 10;
  const [low, high] = [Math.floor(least / step + 1e-9) * step, Math.ceil(most / step - 1e-9) * step || step];
  return { low, high, ticks: Array.from({ length: Math.round((high - low) / step) + 1 }, (_, index) => Number((low + index * step).toPrecision(12))) };
}

export function chart(writer: Writer, data: ComponentData, width: number): Content | null {
  const items = ((data.items ?? []) as Figure[]).filter((item) => item.title?.trim() && item.value !== undefined).map((item) => ({ title: item.title!, value: item.value!, color: item.color }));
  if (!items.length) return null;
  const unit = data.unit ? ' ' + String(data.unit) : '';
  const single = isColor(data.color) ? data.color : writer.accent;
  const labels: Label[] = [];
  let shapes = '';
  if (data.style === 'donut') {
    const shown = items.filter((item) => item.value > 0);
    const total = shown.reduce((sum, item) => sum + item.value, 0);
    if (!total) return null;
    const height = Math.max(138, shown.length * 19 + 12), radius = 50, center = 72;
    let from = 0;
    const gap = shown.length > 1 ? .006 : 0;
    shown.forEach((item, index) => {
      const share = item.value / total, color = item.color ?? PALETTE[index % PALETTE.length], y = height / 2 + (index - (shown.length - 1) / 2) * 19;
      shapes += arc(center, height / 2, radius, from + gap / 2, Math.max(from + gap / 2 + .001, from + share - gap / 2), color, 19) + `<rect x="166" y="${y - 4.5}" width="9" height="9" rx="3" fill="${color}"/>`;
      from += share;
      labels.push({ text: fit(item.title, width - 310, 9), x: 183, y, w: width - 300, size: 9, style: { color: INK } }, { text: number(item.value) + unit, x: width - 112, y, w: 70, size: 9, align: 'right', style: { bold: true, color: INK } }, { text: `${number(share * 100, share < .1 ? 1 : 0)} %`, x: width - 38, y, w: 38, size: 8.5, align: 'right' });
    });
    labels.push({ text: fit(number(total), 74, 15, true), x: center - 40, y: height / 2 - (unit ? 4 : 0), w: 80, size: 15, align: 'center', style: { font: 'Display', color: INK } });
    if (unit) labels.push({ text: fit(unit.trim(), 70, 8), x: center - 40, y: height / 2 + 10, w: 80, size: 8, align: 'center' });
    return figure(writer.paper, width, height, shapes, labels);
  }
  const { low, high, ticks } = scale(items.map((item) => item.value));
  if ((data.style ?? 'bars') === 'bars') {
    const names = Math.min(width * .34, Math.max(...items.map((item) => textWidth(item.title, 9))) + 10), amounts = Math.max(...items.map((item) => textWidth(number(item.value) + unit, 9, true))) + 10;
    const row = items.length > 16 ? 16 : 23, height = items.length * row, thick = Math.min(13, row - 6), left = low < 0 ? names + amounts : names, plot = width - left - amounts;
    const place = (value: number) => left + (value - Math.min(0, ...items.map((item) => item.value))) / (Math.max(0, ...items.map((item) => item.value)) - Math.min(0, ...items.map((item) => item.value)) || 1) * plot;
    items.forEach((item, index) => {
      const y = index * row + row / 2, [from, to] = [place(0), place(item.value)].sort((a, b) => a - b);
      shapes += `<rect x="${round(left)}" y="${round(y - thick / 2)}" width="${round(plot)}" height="${thick}" rx="${thick / 3}" fill="#f3f3f5"/><rect x="${round(from)}" y="${round(y - thick / 2)}" width="${round(Math.max(1.5, to - from))}" height="${thick}" rx="${round(Math.min(thick / 3, Math.max(1.5, to - from) / 2))}" fill="${item.color ?? single}"/>`;
      labels.push({ text: fit(item.title, names - 10, 9), x: 0, y, w: names - 6, size: 9, style: { color: INK } }, item.value < 0
        ? { text: number(item.value) + unit, x: from - amounts, y, w: amounts - 6, size: 9, align: 'right', style: { bold: true, color: INK } }
        : { text: number(item.value) + unit, x: to + 7, y, w: amounts, size: 9, style: { bold: true, color: INK } });
    });
    return figure(writer.paper, width, height, shapes, labels);
  }
  const top = 16, plot = 128, height = top + plot + 22, axis = Math.max(...ticks.map((tick) => textWidth(number(tick), 7.5))) + 9;
  const place = (value: number) => top + plot - (value - low) / (high - low) * plot;
  for (const tick of ticks) {
    shapes += `<line x1="${round(axis)}" x2="${width}" y1="${round(place(tick))}" y2="${round(place(tick))}" stroke="${tick ? '#ebebee' : '#c9c9d0'}" stroke-width=".8"/>`;
    labels.push({ text: number(tick), x: 0, y: place(tick), w: axis - 7, size: 7.5, align: 'right', style: { color: FAINT } });
  }
  if (data.unit) labels.push({ text: String(data.unit), x: axis, y: 3, w: 90, size: 7.5, style: { color: FAINT } });
  const slot = (width - axis) / items.length, every = Math.max(1, Math.ceil(26 / slot));
  const columns = data.style === 'columns';
  items.forEach((item, index) => {
    if (index % every === 0) labels.push({ text: fit(item.title, slot * every - 4, 8), x: axis + index * slot - (every - 1) * slot / 2, y: top + plot + 12, w: slot * every, size: 8, align: 'center' });
    if (!columns) return;
    const thick = Math.min(38, slot * .62), [from, to] = [place(Math.max(0, item.value)), place(Math.min(0, item.value))];
    shapes += `<path d="M${round(axis + (index + .5) * slot - thick / 2)} ${round(to)}v${round(-(Math.max(0, to - from - 4)))}q0 -4 4 -4h${round(thick - 8)}q4 0 4 4v${round(Math.max(0, to - from - 4))}z" fill="${item.color ?? single}"/>`;
    if (slot > 24) labels.push({ text: number(item.value), x: axis + index * slot - 10, y: item.value < 0 ? to + 6 : from - 7, w: slot + 20, size: 8, align: 'center', style: { bold: true, color: INK } });
  });
  if (!columns) {
    const points = items.map((item, index) => [round(axis + (index + .5) * slot), round(place(item.value))] as const);
    shapes += `<polygon points="${points[0][0]},${round(place(0))} ${points.map((point) => point.join()).join(' ')} ${points.at(-1)![0]},${round(place(0))}" fill="${wash(single, .13)}"/><polyline points="${points.map((point) => point.join()).join(' ')}" fill="none" stroke="${single}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    points.forEach(([x, y], index) => {
      if (points.length <= 40) shapes += `<circle cx="${x}" cy="${y}" r="2.7" fill="#ffffff" stroke="${items[index].color ?? single}" stroke-width="1.8"/>`;
      if (slot > 30) labels.push({ text: number(items[index].value), x: x - slot / 2 - 6, y: y - 9, w: slot + 12, size: 8, align: 'center', style: { bold: true, color: INK } });
    });
  }
  return figure(writer.paper, width, height, shapes, labels);
}

export function spark(values: readonly number[], width: number, color: string): Content | null {
  if (values.length < 2) return null;
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const points = values.map((value, index) => ({ x: index / (values.length - 1) * (width - 4) + 2, y: 19 - (high > low ? (value - low) / (high - low) : .5) * 16 }));
  return { canvas: [{ type: 'polyline', points, lineWidth: 1.7, lineColor: color, lineJoin: 'round', lineCap: 'round' } as never, { type: 'ellipse', x: points.at(-1)!.x, y: points.at(-1)!.y, r1: 2.3, r2: 2.3, color }], margin: [0, 6, 0, 0] };
}

export function funnel(writer: Writer, data: ComponentData, width: number): Content | null {
  const items = (data.items ?? []) as Figure[];
  if (!items.length) return null;
  const color = isColor(data.color) ? data.color : writer.accent, largest = Math.max(1e-9, ...items.map((item) => item.value ?? 0));
  const names = Math.min(width * .3, Math.max(...items.map((item) => textWidth(item.title ?? '', 9))) + 12), side = 104, plot = width - names - side, row = 31;
  const share = (index: number) => Math.max(.02, (items[index].value ?? 0) / largest) * plot / 2, middle = names + plot / 2;
  let shapes = '';
  const labels: Label[] = [];
  items.forEach((item, index) => {
    const y = index * row, half = share(index), next = index + 1 < items.length ? share(index + 1) : 0;
    shapes += `<rect x="${round(middle - half)}" y="${y}" width="${round(half * 2)}" height="21" rx="${round(Math.min(6, half))}" fill="${wash(color, 1 - index * Math.min(.13, .6 / items.length))}"/>`;
    if (next) shapes += `<path d="M${round(middle - half + 3)} ${y + 21}L${round(middle - next + 3)} ${y + row}H${round(middle + next - 3)}L${round(middle + half - 3)} ${y + 21}z" fill="${wash(color, .12)}"/>`;
    const before = items[index - 1]?.value;
    labels.push({ text: fit(item.title ?? '', names - 12, 9), x: 0, y: y + 10.5, w: names, size: 9, style: { color: INK } }, { text: number(item.value ?? 0) + (data.unit ? ` ${String(data.unit)}` : ''), x: width - side + 8, y: y + 10.5, w: 58, size: 9.5, align: 'right', style: { bold: true, color: INK } });
    if (before) labels.push({ text: `${number((item.value ?? 0) / before * 100, 0)} %`, x: width - 34, y: y + 10.5, w: 34, size: 8.5, align: 'right' });
  });
  return figure(writer.paper, width, items.length * row - 10, shapes, labels);
}

const DAY = 86_400_000;
export function gantt(writer: Writer, data: ComponentData, width: number): Content | null {
  const day = (value = '') => Date.parse(value + 'T00:00:00Z') / DAY;
  const bars = ((data.items ?? []) as { title?: string; start?: string; end?: string; color?: string }[]).map((item) => { const [a, b] = [day(item.start), day(item.end || item.start)]; return { ...item, from: Math.min(a, b), to: Math.max(a, b) + 1 }; })
    .filter((item) => Number.isFinite(item.from) && Number.isFinite(item.to));
  if (!bars.length) return null;
  const [from, to] = [Math.min(...bars.map((bar) => bar.from)), Math.max(...bars.map((bar) => bar.to))];
  const names = Math.min(width * .3, 150), plot = width - names, row = 27, head = 18, height = head + bars.length * row;
  const place = (at: number) => names + (at - from) / (to - from) * plot;
  const date = (at: number, options: Intl.DateTimeFormatOptions) => new Date(at * DAY).toLocaleDateString('es-ES', { timeZone: 'UTC', ...options });
  const ticks: { at: number; label: string }[] = [];
  if (to - from > 62) {
    const start = new Date(from * DAY), months = (to - from) / 30.4, step = Math.max(1, Math.ceil(months / 7));
    for (let month = start.getUTCMonth() + (start.getUTCDate() > 1 ? 1 : 0); ; month += step) {
      const at = Date.UTC(start.getUTCFullYear(), month, 1) / DAY;
      if (at >= to) break;
      ticks.push({ at, label: date(at, months > 18 ? { month: 'short', year: '2-digit' } : { month: 'short' }) });
    }
  } else for (let at = from, step = Math.max(1, Math.ceil((to - from) / 6)); at < to; at += step) ticks.push({ at, label: date(at, { day: 'numeric', month: 'short' }) });
  let shapes = '';
  const labels: Label[] = ticks.map((tick) => ({ text: tick.label, x: place(tick.at) + 3, y: 6, w: 60, size: 7.5, style: { color: FAINT } }));
  for (const tick of ticks) shapes += `<line x1="${round(place(tick.at))}" x2="${round(place(tick.at))}" y1="2" y2="${height}" stroke="#ebebee" stroke-width=".8"/>`;
  bars.forEach((bar, index) => {
    const y = head + index * row, color = bar.color ?? (isColor(data.color) ? data.color : PALETTE[index % PALETTE.length]);
    const when = bar.to - bar.from === 1 ? date(bar.from, { day: 'numeric', month: 'short' }) : `${date(bar.from, { day: 'numeric', month: 'short' })} – ${date(bar.to - 1, { day: 'numeric', month: 'short' })}`;
    shapes += `<rect x="${round(place(bar.from))}" y="${y + 6}" width="${round(Math.max(5, place(bar.to) - place(bar.from)))}" height="14" rx="4.5" fill="${color}"/>`;
    labels.push({ text: fit(bar.title ?? '', names - 12, 9, true), x: 0, y: y + 8.5, w: names - 6, size: 9, style: { bold: true, color: INK } }, { text: when, x: 0, y: y + 19, w: names - 6, size: 7.5 });
  });
  return figure(writer.paper, width, height, shapes, labels);
}

/** The idea on the left and its branches growing to the right. Nothing when it would not fit on a page. */
export function mind(writer: Writer, data: ComponentData, width: number): Content | null {
  const root = mindMap(String(data.text ?? ''), typeof data.title === 'string' ? data.title : '');
  if (!root) return null;
  const depth = (branch: Branch): number => 1 + Math.max(0, ...branch.children.map(depth));
  const leaves = (branch: Branch): number => branch.children.length ? branch.children.reduce((sum, child) => sum + leaves(child), 0) : 1;
  const levels = depth(root), row = 23, height = leaves(root) * row;
  if (height > 600 || levels > 5) return null;
  const gap = 24, column = (width - gap * (levels - 1)) / levels;
  let shapes = '', links = '';
  const labels: Label[] = [];
  const clean = (name: string) => name.replace(/\*\*|~~|==|\+\+|`/g, '');
  function draw(branch: Branch, level: number, top: number, color: string): { left: number; middle: number } {
    const own = leaves(branch) * row, middle = top + own / 2, x = level * (column + gap), size = level ? 8.8 : 10.5;
    const text = fit(clean(branch.name), column - 18, size, level < 2), box = Math.min(column, textWidth(text, size, level < 2) + 20);
    const tall = level ? 18 : 26;
    shapes += `<rect x="${round(x)}" y="${round(middle - tall / 2)}" width="${round(box)}" height="${tall}" rx="${level ? 6 : 8}" fill="${level ? wash(color, level === 1 ? .2 : .09) : INK}"/>`;
    labels.push({ text, x, y: middle, w: box, size, align: 'center', style: { bold: level < 2, color: level ? level === 1 ? inkOf(color) : INK : '#ffffff' } });
    let y = top;
    branch.children.forEach((child, index) => {
      const tone = level ? color : isColor(data.color) ? data.color : PALETTE[index % PALETTE.length];
      const next = draw(child, level + 1, y, tone);
      const start = x + box, bend = (next.left - start) / 2;
      links += `<path d="M${round(start)} ${round(middle)}C${round(start + bend)} ${round(middle)} ${round(next.left - bend)} ${round(next.middle)} ${round(next.left)} ${round(next.middle)}" fill="none" stroke="${wash(tone, .6)}" stroke-width="1.4"/>`;
      y += leaves(child) * row;
    });
    return { left: x, middle };
  }
  draw(root, 0, 0, INK);
  return figure(writer.paper, width, Math.max(height, 28), links + shapes, labels);
}
