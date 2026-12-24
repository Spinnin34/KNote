/**
 * An iPhone lets the whole screen slide behind its keyboard, and whatever is fixed slides with it until it is put back.
 * While someone writes in a page, the page becomes what slides, in the part the keyboard leaves, and the screen stays still.
 */
const HELD = 'data-page-held';
const FREE_PAGES = '.knote-main:not(.knote-main--inspector):not(:has(> :is(.knote-canvas--code, .knote-canvas--whiteboard)))';

const isHeld = () => document.documentElement.hasAttribute(HELD);
const placeOf = (page: HTMLElement) => page.querySelector('.knote-canvas')?.getBoundingClientRect().top ?? 0;

export function holdPage(): void {
  if (isHeld() || window.innerWidth >= 1024) return;
  const page = document.activeElement?.closest<HTMLElement>(FREE_PAGES);
  if (!page) return;
  const before = placeOf(page);
  document.documentElement.setAttribute(HELD, '');
  // What was being read stays exactly where it was.
  page.scrollTop += placeOf(page) - before;
  window.scrollTo(0, 0);
}

export function releasePage(): void {
  if (!isHeld()) return;
  // An open window remembers where the page was and would take it back there when it closes.
  if (document.querySelector('[data-balsa="modal-panel"], dialog[open]')) {
    window.setTimeout(() => { if (!document.documentElement.hasAttribute('data-keyboard')) releasePage(); }, 250);
    return;
  }
  const page = document.querySelector<HTMLElement>('.knote-main');
  const before = page ? placeOf(page) : 0;
  document.documentElement.removeAttribute(HELD);
  if (page) window.scrollBy({ top: placeOf(page) - before, behavior: 'instant' });
}

/** Sliding a finger over something that does not scroll would move the screen instead. */
export function keepScreenStill(event: TouchEvent): void {
  if (event.touches.length > 1 || !event.cancelable) return;
  for (let node = event.target as Element | null; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    if (node instanceof HTMLInputElement && node.type === 'range') return;
    const { overflowX, overflowY } = getComputedStyle(node);
    if (/auto|scroll/.test(overflowY) && node.scrollHeight > node.clientHeight + 1) return;
    if (/auto|scroll/.test(overflowX) && node.scrollWidth > node.clientWidth + 1) return;
  }
  event.preventDefault();
}
