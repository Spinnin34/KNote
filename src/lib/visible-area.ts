/**
 * The part of the screen that can actually be seen. On an iPhone the keyboard is drawn over the page without
 * shrinking it, so anything placed with the window's own height ends up underneath. While the keyboard is open
 * <html> carries `data-keyboard` and three measures: --knote-vt (top), --knote-vh (height) and --knote-kb (covered).
 */
export interface VisibleArea { top: number; left: number; width: number; height: number; right: number; bottom: number }

export function visibleArea(): VisibleArea {
  const view = window.visualViewport;
  // Pinching in to read closer is not a smaller screen: layers keep the whole window.
  const seen = view && view.scale <= 1.01 && view.height > 0 ? view : null;
  const top = seen?.offsetTop ?? 0;
  const left = seen?.offsetLeft ?? 0;
  const width = seen ? Math.min(seen.width, window.innerWidth) : window.innerWidth;
  const height = seen ? Math.min(seen.height, window.innerHeight) : window.innerHeight;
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

function caretBox(field: HTMLElement): { top: number; bottom: number } {
  const own = field.getBoundingClientRect();
  if (field instanceof HTMLInputElement || (field instanceof HTMLTextAreaElement && own.height < 140)) return own;
  const selection = document.getSelection();
  if (field instanceof HTMLTextAreaElement || !selection?.rangeCount || !field.contains(selection.focusNode)) return { top: own.top, bottom: Math.min(own.bottom, own.top + 48) };
  const range = document.createRange();
  range.setStart(selection.focusNode!, selection.focusOffset);
  const rect = range.getClientRects()[0];
  if (rect?.height) return rect;
  // An empty line has no text to measure: its block tells where the caret is.
  const node = selection.focusNode!;
  const block = node instanceof Element && node !== field ? node : node === field ? field.children[Math.min(selection.focusOffset, field.children.length - 1)] : node.parentElement;
  const box = (block ?? field).getBoundingClientRect();
  return { top: box.top, bottom: Math.min(box.bottom, box.top + 48) };
}

/** Scrolls whatever contains the field being typed in until its caret clears the keyboard and its toolbar. */
export function showTypingPlace(): void {
  const field = document.activeElement;
  if (!opensKeyboard(field)) return;
  const area = visibleArea();
  const bar = document.querySelector<HTMLElement>('.knote-mobile-bar')?.offsetHeight ?? 0;
  const caret = caretBox(field);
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
    if (state === last) return;
    const before = last;
    last = state;
    root.toggleAttribute('data-keyboard', open);
    const [top, height, covered] = state.split(',');
    ([['--knote-vt', top], ['--knote-vh', height], ['--knote-kb', covered]] as const).forEach(([name, value]) => {
      if (open) root.style.setProperty(name, `${value}px`);
      else root.style.removeProperty(name);
    });
    // Open menus follow the window's size, which an iPhone never changes.
    if (window.innerHeight === lastInner) window.dispatchEvent(new Event('resize'));
    lastInner = window.innerHeight;
    if (open && before.split(',')[1] !== height) requestAnimationFrame(showTypingPlace);
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
  view.addEventListener('resize', schedule);
  view.addEventListener('scroll', schedule);
  window.addEventListener('resize', schedule);
  document.addEventListener('focusin', () => { schedule(); if (last) requestAnimationFrame(showTypingPlace); });
  document.addEventListener('focusout', schedule);
  document.addEventListener('input', () => { if (last) requestAnimationFrame(showTypingPlace); });
}
