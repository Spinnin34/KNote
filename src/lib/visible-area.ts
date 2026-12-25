import { holdPage, keepScreenStill, releasePage } from './typing-page';

/**
 * The part of the screen that can actually be seen. On an iPhone the keyboard is drawn over the page without
 * shrinking it, so anything placed with the window's own height ends up underneath. While the keyboard is open
 * <html> carries `data-keyboard` and three measures: --knote-vt (top), --knote-vh (height) and --knote-kb (covered).
 */
export interface VisibleArea { top: number; left: number; width: number; height: number; right: number; bottom: number }

const isApplePhone = (): boolean => /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
/**
 * An iPhone floats a bar of its own over the keyboard (the arrows and the tick) and draws it on top of the end of what it
 * calls visible. This is how much to stay away from that end; Android leaves everything above the keyboard free.
 */
export function keyboardOverlap(): number {
  const view = window.visualViewport;
  return view && view.scale <= 1.01 && isApplePhone() && window.innerHeight - view.height > 40 ? 8 : 0;
}

export function visibleArea(): VisibleArea {
  const view = window.visualViewport;
  // Pinching in to read closer is not a smaller screen: layers keep the whole window.
  const seen = view && view.scale <= 1.01 && view.height > 0 ? view : null;
  const top = seen?.offsetTop ?? 0;
  const left = seen?.offsetLeft ?? 0;
  const width = seen ? Math.min(seen.width, window.innerWidth) : window.innerWidth;
  const height = seen ? Math.min(seen.height, window.innerHeight) - keyboardOverlap() : window.innerHeight;
  return { top, left, width, height, right: left + width, bottom: top + height };
}

const UNTYPED = ['checkbox', 'radio', 'range', 'color', 'file', 'button', 'submit', 'reset', 'image'];
export function opensKeyboard(element: Element | null): element is HTMLElement {
  if (element instanceof HTMLInputElement) return !element.readOnly && !element.disabled && !UNTYPED.includes(element.type);
  if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
  return element instanceof HTMLElement && (element.isContentEditable || element.getAttribute('contenteditable') === 'true');
}

/** A keyboard takes a good part of the height; browser bars that come and go take much less. */
export function isKeyboard(tallest: number, height: number): boolean {
  return tallest - height > Math.max(120, tallest * .18);
}

/** How far to move so that a stretch of the page is seen, moving as little as possible. */
export function distanceToShow(top: number, bottom: number, from: number, to: number): number {
  if (bottom > to) return Math.min(bottom - to, Math.max(0, top - from));
  return top < from ? top - from : 0;
}

/**
 * Where the caret is, or nothing when the browser cannot tell. Safari often gives no measure for a caret, and taking
 * its whole paragraph instead makes the page jump: the caret of a long one may be anywhere in it.
 */
export function caretRect(): { top: number; bottom: number } | null {
  const selection = document.getSelection();
  const node = selection?.focusNode;
  if (!selection?.rangeCount || !node) return null;
  const offset = selection.focusOffset;
  const range = document.createRange();
  const measure = (from: number, to: number) => {
    range.setStart(node, from);
    range.setEnd(node, to);
    return Array.from(range.getClientRects()).filter((rect) => rect.height > 0);
  };
  const own = measure(offset, offset)[0];
  if (own) return own;
  if (node instanceof Text) {
    // The letter beside the caret is on the same line, except right after a line break.
    if (offset > 0 && node.data[offset - 1] !== '\n') { const before = measure(offset - 1, offset).at(-1); if (before) return before; }
    if (offset < node.length) { const after = measure(offset, offset + 1)[0]; if (after) return after; }
  }
  const near = node instanceof Element ? node.childNodes[offset] ?? node.childNodes[offset - 1] ?? node : node.parentElement;
  const box = near instanceof Element ? near.getBoundingClientRect() : near?.parentElement?.getBoundingClientRect();
  return box && box.height > 0 && box.height < 64 ? box : null;
}
function caretBox(field: HTMLElement): { top: number; bottom: number } | null {
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return caretRect();
  const own = field.getBoundingClientRect();
  return own.height < 140 ? own : null;
}

/** Scrolls whatever contains the field being typed in until its caret clears the keyboard and its toolbar. */
export function showTypingPlace(): void {
  const field = document.activeElement;
  if (!opensKeyboard(field)) return;
  const area = visibleArea();
  // On an iPhone the bar goes on under the keyboard: only what stands above it counts.
  // Its own place, not where it is seen: it may still be on its way up.
  const barTop = document.querySelector<HTMLElement>('.knote-mobile-bar')?.offsetTop ?? area.bottom;
  const bar = Math.max(0, area.bottom - barTop);
  const caret = caretBox(field);
  if (!caret) return;
  for (let node = field.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    const { overflowY, position } = getComputedStyle(node);
    if (/auto|scroll/.test(overflowY) && node.scrollHeight > node.clientHeight + 1) {
      const box = node.getBoundingClientRect();
      node.scrollTop += distanceToShow(caret.top, caret.bottom, Math.max(area.top, box.top) + 12, Math.min(area.bottom - bar, box.bottom) - 16);
      return;
    }
    // Fixed layers place themselves inside the visible area: the page behind must stay still.
    if (position === 'fixed') return;
  }
  const header = document.querySelector<HTMLElement>('.knote-topbar')?.offsetHeight ?? 0;
  const by = distanceToShow(caret.top, caret.bottom, area.top + header + 12, area.bottom - bar - 16);
  if (by) window.scrollBy(0, by);
}

let started = false;
export function watchVisibleArea(): void {
  if (started || !window.visualViewport) return;
  started = true;
  const view = window.visualViewport;
  const root = document.documentElement;
  const touch = window.matchMedia('(pointer: coarse)');
  root.toggleAttribute('data-apple-touch', isApplePhone());
  /** The tallest the window has been at each width, which is how it looks without a keyboard. */
  const tallest = new Map<number, number>();
  let frame = 0;
  let last = '';
  let lastInner = window.innerHeight;

  const measure = () => {
    frame = 0;
    const width = window.innerWidth;
    const area = visibleArea();
    const full = Math.max(tallest.get(width) ?? 0, window.innerHeight);
    tallest.set(width, full);
    const open = touch.matches && view.scale <= 1.01 && opensKeyboard(document.activeElement) && isKeyboard(full, area.height);
    const state = open ? [area.top, area.height, Math.max(0, window.innerHeight - area.bottom)].map(Math.round).join() : '';
    if (state === last) { if (open && isApplePhone()) holdPage(); return; }
    const before = last;
    last = state;
    root.toggleAttribute('data-keyboard', open);
    // Android puts the keyboard away with "back" and leaves the text focused.
    root.toggleAttribute('data-keyboard-dismissed', !open);
    const [top, height, covered] = state.split(',');
    ([['--knote-vt', top], ['--knote-vh', height], ['--knote-kb', covered]] as const).forEach(([name, value]) => {
      if (open) root.style.setProperty(name, `${value}px`);
      else root.style.removeProperty(name);
    });
    if (!open) releasePage();
    else if (isApplePhone()) holdPage();
    // Open menus follow the window's size, which an iPhone never changes. Merely sliding over the page is not a new
    // size, and measuring everything again while it slides would shake it.
    const resized = before.split(',')[1] !== height;
    if (window.innerHeight === lastInner && (resized || document.querySelector('[role="menu"], [popover]:popover-open'))) window.dispatchEvent(new Event('resize'));
    lastInner = window.innerHeight;
    if (open && resized) requestAnimationFrame(showTypingPlace);
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
  view.addEventListener('resize', schedule);
  view.addEventListener('scroll', schedule);
  window.addEventListener('resize', schedule);
  document.addEventListener('focusin', () => { root.removeAttribute('data-keyboard-dismissed'); schedule(); if (last) requestAnimationFrame(showTypingPlace); });
  document.addEventListener('focusout', schedule);
  if (isApplePhone()) document.addEventListener('touchmove', (event) => { if (last) keepScreenStill(event); }, { passive: false });
  document.addEventListener('input', () => { if (last) requestAnimationFrame(showTypingPlace); });
}
