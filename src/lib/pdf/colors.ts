import { readableOn } from '@/domain/components/table-style';

export const INK = '#17171a';
export const MUTED = '#6a6a73';
export const FAINT = '#a3a3ab';
export const LINE = '#e6e6ea';
export const WASH = '#f6f6f8';
export const NIGHT = '#0a0a0b';
export const KNOTE_RED = '#e81c2d';
export const GOOD = '#1a8f52', HALF = '#a86a00', BAD = '#d32636';

const channels = (color: string) => [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
const hex = (values: number[]) => '#' + values.map((value) => Math.round(Math.max(0, Math.min(255, value))).toString(16).padStart(2, '0')).join('');
/** `share` of the first colour over the second one. */
export const blend = (color: string, share: number, under = '#ffffff'): string => { const [top, base] = [channels(color), channels(under)]; return hex(top.map((value, index) => base[index] + (value - base[index]) * share)); };
function luminance(color: string): number {
  const [red, green, blue] = channels(color).map((value) => (value / 255 <= .03928 ? value / 255 / 12.92 : ((value / 255 + .055) / 1.055) ** 2.4));
  return .2126 * red + .7152 * green + .0722 * blue;
}
/** A colour of the screen as a wash on white paper. Pastels are nearly one already. */
export const wash = (color: string, share = .1): string => blend(color, luminance(color) > .6 ? Math.min(1, share * 2.4) : share);
/** The same colour, dark enough to be read on white or on its own wash. */
export function inkOf(color: string): string {
  let result = color;
  for (let step = 0; step < 14 && luminance(result) > .165; step += 1) result = blend(result, .9, '#000000');
  return result;
}
export const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
export const onColor = readableOn;
