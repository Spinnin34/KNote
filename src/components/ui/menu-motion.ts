/** Shared motion and press-drag-release behaviour for every menu that opens from a button. */

function canAnimate(element: HTMLElement): boolean {
  return typeof element.animate === "function"
    && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** The panel grows out of the button that opened it. Call once the panel has its final position. */
export function morphIn(trigger: HTMLElement | null, panel: HTMLElement | null): void {
  if (!trigger || !panel || !canAnimate(panel)) return;
  const from = trigger.getBoundingClientRect();
  const to = panel.getBoundingClientRect();
  if (!from.width || !to.width || !to.height) return;
  // While it grows, options pass under a still pointer; they must not react to it.
  panel.style.pointerEvents = "none";
  window.setTimeout(() => { panel.style.pointerEvents = ""; }, 180);
  panel.animate([
    {
      opacity: 0.35,
      transformOrigin: "0 0",
      transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${Math.min(1, from.width / to.width)}, ${Math.min(1, from.height / to.height)})`,
    },
    { opacity: 1, offset: 0.45 },
    { opacity: 1, transformOrigin: "0 0", transform: "none" },
  ], { duration: 300, easing: "cubic-bezier(.22, 1.12, .36, 1)" });
  const content = panel.querySelectorAll<HTMLElement>(':scope > [data-balsa="menu-list"] > *, :scope > [role="option"], :scope > div');
  content.forEach((item, index) => item.animate(
    [{ opacity: 0 }, { opacity: 1 }],
    { duration: 170, delay: 70 + Math.min(index, 8) * 14, easing: "ease-out", fill: "backwards" },
  ));
}

/** The panel folds back towards its button. `done` always runs, even if the page is not painting. */
export function morphOut(trigger: HTMLElement | null, panel: Element, done: () => void): void {
  if (!trigger || !(panel instanceof HTMLElement) || !canAnimate(panel)) { done(); return; }
  const from = trigger.getBoundingClientRect();
  const to = panel.getBoundingClientRect();
  const x = Math.max(0, Math.min(to.width, from.left + from.width / 2 - to.left));
  const y = from.top < to.top ? 0 : to.height;
  panel.style.pointerEvents = "none";
  panel.animate([
    { opacity: 1, transformOrigin: `${x}px ${y}px`, transform: "none" },
    { opacity: 0, transformOrigin: `${x}px ${y}px`, transform: "scale(.86)" },
  ], { duration: 150, easing: "cubic-bezier(.4, 0, 1, 1)", fill: "forwards" });
  window.setTimeout(done, 140);
}

interface PressSelectOptions {
  trigger: HTMLElement;
  panel: () => HTMLElement | null;
  itemSelector: string;
  open: () => void;
  close: () => void;
  hover: (item: HTMLElement) => void;
}

const HOLD_TO_OPEN_MS = 220;
const MOVE_THRESHOLD = 6;

/**
 * Apple-style menus: press the button, slide to an option and release to choose it.
 * A mouse opens on press; a finger has to hold first, so scrolling and tapping keep working.
 */
export function beginPressSelect(event: PointerEvent, options: PressSelectOptions): void {
  if (event.button !== 0 || !event.isPrimary) return;
  const { trigger } = options;
  const touch = event.pointerType !== "mouse";
  const startX = event.clientX;
  const startY = event.clientY;
  const startedAt = performance.now();
  let opened = false;
  let moved = false;
  let current: HTMLElement | null = null;
  let holdTimer: number | undefined;

  const openNow = () => {
    opened = true;
    options.open();
    if (touch) navigator.vibrate?.(8);
  };
  const itemAt = (x: number, y: number): HTMLElement | null => {
    const item = document.elementFromPoint(x, y)?.closest<HTMLElement>(options.itemSelector) ?? null;
    return item && options.panel()?.contains(item) ? item : null;
  };
  const onMove = (move: PointerEvent) => {
    if (move.pointerId !== event.pointerId) return;
    if (!moved && Math.hypot(move.clientX - startX, move.clientY - startY) > MOVE_THRESHOLD) moved = true;
    if (!opened) { if (moved) cleanup(); return; }
    if (!moved) return;
    const item = itemAt(move.clientX, move.clientY);
    if (item && item !== current) options.hover(item);
    current = item;
  };
  const onUp = (up: PointerEvent) => {
    if (up.pointerId !== event.pointerId) return;
    const item = opened && moved ? itemAt(up.clientX, up.clientY) : null;
    const onTrigger = trigger.contains(document.elementFromPoint(up.clientX, up.clientY));
    const wasOpened = opened;
    cleanup();
    if (!wasOpened) return;
    // The click that follows this release must not toggle the menu shut again.
    const swallow = (click: MouseEvent) => { if (click.isTrusted) { click.preventDefault(); click.stopPropagation(); } };
    window.addEventListener("click", swallow, true);
    window.setTimeout(() => window.removeEventListener("click", swallow, true), 60);
    if (item) item.click();
    else if (moved && !onTrigger && !options.panel()?.contains(document.elementFromPoint(up.clientX, up.clientY))
      && performance.now() - startedAt > HOLD_TO_OPEN_MS) options.close();
  };
  const onCancel = () => cleanup();
  const keepStill = (touchEvent: TouchEvent) => { if (opened) touchEvent.preventDefault(); };
  const noFocusShift = (mouseEvent: MouseEvent) => mouseEvent.preventDefault();
  const noCallout = (menuEvent: Event) => { if (touch) menuEvent.preventDefault(); };
  function cleanup(): void {
    window.clearTimeout(holdTimer);
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onCancel, true);
    trigger.removeEventListener("touchmove", keepStill);
    trigger.removeEventListener("mousedown", noFocusShift);
    trigger.removeEventListener("contextmenu", noCallout);
  }

  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onCancel, true);
  trigger.addEventListener("contextmenu", noCallout);
  if (touch) {
    trigger.addEventListener("touchmove", keepStill, { passive: false });
    holdTimer = window.setTimeout(openNow, HOLD_TO_OPEN_MS);
  } else {
    trigger.addEventListener("mousedown", noFocusShift);
    openNow();
  }
}
