import { watchEffect } from 'vue';
import type { Tone, WorkspacePage } from '@/domain/workspace/types';

/**
 * Colours with a name are in the stylesheet. Any other gets its rule the first time it is used,
 * so that `data-tone` is all a component has to write, whatever the colour.
 */
const known = new Set<string>();
let sheet: CSSStyleSheet | null | undefined;

function luminance(rgb: readonly number[]): number {
  const [red, green, blue] = rgb.map((part) => { const value = part / 255; return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4; });
  return .2126 * red + .7152 * green + .0722 * blue;
}
/** The colour itself, or a lighter one when it would be lost on a dark page. */
export function visibleTone(color: string): string {
  let rgb = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  while (luminance(rgb) < .13) rgb = rgb.map((part) => Math.round(part + (255 - part) * .1));
  return '#' + rgb.map((part) => part.toString(16).padStart(2, '0')).join('');
}
export function useTone(color: Tone | undefined): void {
  if (!color || known.has(color) || !/^#[\da-f]{6}$/.test(color) || typeof document === 'undefined') return;
  if (sheet === undefined) {
    try { sheet = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; } catch { sheet = null; }
  }
  if (!sheet) return;
  known.add(color);
  sheet.insertRule(`[data-tone="${color}"] { --tone: ${visibleTone(color)}; }`);
}
/** Prepares every colour a page uses, before it is painted. */
export function usePageTones(page: () => Pick<WorkspacePage, 'fields' | 'database'> | null | undefined): void {
  watchEffect(() => {
    const { fields, database } = page() ?? {};
    for (const item of [...database?.stages ?? [], ...database?.priorities ?? [], ...database?.tagColors ?? [], ...(fields ?? []).flatMap((field) => field.options ?? [])]) useTone(item.color);
  });
}
