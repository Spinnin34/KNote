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

// ── The button becomes the menu ────────────────────────────────────────────────────────

export interface OverlayPlacement { left: number; top: number; up: boolean }

/** Places the menu exactly over its button, so one shape can grow out of the other. */
export function placeOverTrigger(trigger: HTMLElement, surface: HTMLElement, align: "start" | "center" | "end" = "start"): OverlayPlacement {
  const rect = trigger.getBoundingClientRect();
  // Usually 8px from the edges, but never so much that the menu leaves a button that sits closer.
  const margin = Math.max(0, Math.min(8, rect.top - 1, window.innerWidth - rect.right - 1));
  const border = parseFloat(getComputedStyle(surface).borderTopWidth) || 0;
  const width = surface.offsetWidth;
  const height = surface.offsetHeight;
  const below = window.innerHeight - margin - rect.top;
  const up = height > below && rect.bottom - margin > below;
  const left = align === "end" ? rect.right - width + border
    : align === "center" ? rect.left + (rect.width - width) / 2
      : rect.left - border;
  const top = up ? rect.bottom - height + border : rect.top - border;
  return {
    up,
    left: Math.max(margin, Math.min(left, window.innerWidth - width - margin)),
    top: Math.max(margin, Math.min(top, window.innerHeight - height - margin)),
  };
}

const COPIED_STYLES = [
  "display", "align-items", "justify-content", "gap", "flex", "min-width", "padding", "margin", "color", "background-color",
  "border-radius", "font", "letter-spacing", "white-space", "overflow", "text-overflow", "stroke-width", "opacity",
] as const;

function copyLook(source: Element, target: Element): void {
  const look = getComputedStyle(source);
  const style = (target as HTMLElement).style;
  COPIED_STYLES.forEach((name) => style.setProperty(name, look.getPropertyValue(name)));
  if (source instanceof SVGElement) {
    style.setProperty("width", look.width);
    style.setProperty("height", look.height);
    style.setProperty("flex", "none");
    return;
  }
  target.removeAttribute("id");
  Array.from(source.children).forEach((child, index) => {
    const copy = target.children[index];
    if (copy) copyLook(child, copy);
  });
}

/** Repeats the button's own content at the top of its menu, in the same spot and with the same look. */
export function fillMenuOrigin(origin: HTMLElement | null, trigger: HTMLElement | null, surface: HTMLElement | null, label: string, align = "start"): void {
  if (!origin || !trigger || !surface) return;
  const look = getComputedStyle(trigger);
  const panel = getComputedStyle(surface);
  const rect = trigger.getBoundingClientRect();
  const content = document.createElement("span");
  content.className = "menu-origin-content";
  trigger.childNodes.forEach((node) => {
    if (node instanceof Comment || (node instanceof Element && node.classList.contains("sr-only"))) return;
    const copy = node.cloneNode(true);
    if (node instanceof Element && copy instanceof Element) copyLook(node, copy);
    content.append(copy);
  });
  ["gap", "font", "letter-spacing", "color"].forEach((name) => content.style.setProperty(name, look.getPropertyValue(name)));
  const iconOnly = !content.textContent?.trim();
  if (!iconOnly) {
    content.style.flex = "1 1 auto";
    content.style.justifyContent = look.justifyContent === "space-between" ? "space-between" : "flex-start";
  }
  origin.replaceChildren(content);
  if (iconOnly) {
    const title = document.createElement("span");
    title.className = "menu-origin-title";
    title.textContent = label;
    if (align === "end") origin.prepend(title);
    else origin.append(title);
  }
  // Fields draw their chevron next to the button, not inside it.
  const chevron = trigger.parentElement?.querySelector<SVGElement>(':scope > svg[data-balsa="icon"]');
  if (chevron && getComputedStyle(chevron).display !== "none") {
    const copy = chevron.cloneNode(true) as SVGElement;
    const box = chevron.getBoundingClientRect();
    copy.removeAttribute("class");
    copy.setAttribute("class", "menu-origin-chevron");
    copy.style.cssText = `width:${box.width}px;height:${box.height}px;right:${rect.right - box.right}px;color:${getComputedStyle(chevron).color}`;
    origin.append(copy);
  }
  origin.dataset.iconOnly = String(iconOnly);
  origin.style.height = `${rect.height}px`;
  origin.style.padding = iconOnly ? `0 ${(rect.width - (content.firstElementChild?.getBoundingClientRect().width || 16)) / 2}px` : `0 ${look.paddingRight} 0 ${look.paddingLeft}`;
  // Keep the dots out of the flex row. At button width even the title gap
  // would otherwise push the cloned SVG past the edge of the opening menu.
  const dots = trigger.querySelector("svg.lucide-ellipsis");
  if (iconOnly && dots && align === "end") {
    const icon = dots.getBoundingClientRect();
    content.style.position = "absolute";
    content.style.right = `${rect.right - icon.right}px`;
    origin.style.padding = "0";
    const title = origin.querySelector<HTMLElement>(".menu-origin-title");
    if (title) {
      title.style.position = "absolute";
      title.style.left = "12px";
      title.style.right = `${rect.right - icon.left + 8}px`;
    }
    origin.dataset.pinnedDots = "";
  }
  origin.style.setProperty("--menu-pad-top", panel.paddingTop);
  origin.style.setProperty("--menu-pad-bottom", panel.paddingBottom);
  origin.style.setProperty("--menu-pad-x", panel.paddingLeft);
}

const morphs = new WeakMap<HTMLElement, { animation: Animation; timer: number }>();

function runMorph(trigger: HTMLElement, surface: HTMLElement, opening: boolean, done: () => void): void {
  const previous = morphs.get(surface);
  if (previous) { previous.animation.cancel(); window.clearTimeout(previous.timer); }
  surface.removeAttribute("data-morphing");
  const padding = getComputedStyle(surface);
  const button = trigger.getBoundingClientRect();
  const full = surface.getBoundingClientRect();
  if (!button.width || !full.width) { done(); return; }
  surface.style.setProperty("--menu-content-width", `${surface.clientWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight)}px`);
  surface.setAttribute("data-morphing", opening ? "open" : "close");
  const seeThrough = { borderColor: "transparent", backgroundColor: getComputedStyle(trigger).backgroundColor };
  const pinned = surface.querySelector("[data-pinned-dots]");
  const dx = pinned ? parseFloat(padding.borderRightWidth) : 0;
  const dy = pinned ? (surface.dataset.unified === "up" ? parseFloat(padding.borderBottomWidth) : -parseFloat(padding.borderTopWidth)) : 0;
  const small: Keyframe = {
    ...seeThrough,
    width: `${button.width}px`, height: `${button.height}px`, borderRadius: getComputedStyle(trigger).borderRadius,
    transform: `translate(${button.left - full.left + dx}px, ${button.top - full.top + dy}px)`, boxShadow: "0 0 0 transparent",
  };
  const big: Keyframe = {
    width: `${full.width}px`, height: `${full.height}px`, borderRadius: padding.borderRadius, transform: "translate(0px, 0px)",
  };
  // Quick to answer, long to settle, and never past its final size.
  const duration = opening ? 460 : 300;
  const easing = opening ? "cubic-bezier(.32, .72, 0, 1)" : "cubic-bezier(.4, 0, .1, 1)";
  const animation = surface.animate(opening ? [small, big] : [big, small], { duration, easing, fill: opening ? "none" : "forwards" });
  const rows = Array.from(surface.children).filter((child): child is HTMLElement => child instanceof HTMLElement && !child.classList.contains("menu-origin"));
  rows.forEach((row, index) => {
    // The highlight is already placed with its own transform, so it only fades.
    const shift = row.classList.contains("menu-glide") ? {} : { transform: `translateY(${surface.dataset.unified === "up" ? 8 : -8}px)` };
    row.animate(
      opening ? [{ opacity: 0, ...shift, offset: 0 }] : [{ opacity: 0, offset: 1 }],
      { duration: opening ? 320 : 130, delay: opening ? 70 + Math.min(index, 8) * 22 : 0, easing: "cubic-bezier(.22, .8, .3, 1)", fill: opening ? "backwards" : "forwards" },
    );
  });
  surface.querySelector(".menu-origin-title")?.animate(
    opening ? [{ opacity: 0, offset: 0 }] : [{ opacity: 0, offset: 1 }],
    { duration: opening ? 260 : 120, delay: opening ? 120 : 0, easing: "ease-out", fill: opening ? "backwards" : "forwards" },
  );
  surface.style.pointerEvents = "none";
  if (opening) window.setTimeout(() => { if (surface.dataset.morphing !== "close") surface.style.pointerEvents = ""; }, 180);
  // A timer, not the animation's own promise: a page that is not painting would never settle it.
  const timer = window.setTimeout(() => {
    morphs.delete(surface);
    if (opening) animation.cancel();
    else { surface.getAnimations?.({ subtree: true }).forEach((item) => { if (!(item instanceof CSSTransition)) item.cancel(); }); surface.style.pointerEvents = ""; }
    if (opening) surface.removeAttribute("data-morphing");
    done();
    surface.removeAttribute("data-morphing");
  }, duration);
  morphs.set(surface, { animation, timer });
}

export function expandFromTrigger(trigger: HTMLElement | null, surface: HTMLElement | null): void {
  if (!trigger || !surface) return;
  if (canAnimate(surface)) runMorph(trigger, surface, true, () => {});
  trigger.setAttribute("data-menu-origin", "");
}

export function collapseToTrigger(trigger: HTMLElement | null, surface: HTMLElement | null, done: () => void): void {
  const finish = () => { done(); trigger?.removeAttribute("data-menu-origin"); };
  if (!trigger || !surface || !canAnimate(surface)) { finish(); return; }
  runMorph(trigger, surface, false, finish);
}

/** Where the sliding highlight has to sit to cover `item`, in the surface's own coordinates. */
export function glideStyle(surface: HTMLElement | null, item: HTMLElement | null | undefined): Record<string, string> | null {
  if (!surface || !item) return null;
  let left = 0;
  let top = 0;
  let node: HTMLElement | null = item;
  while (node && node !== surface) {
    left += node.offsetLeft;
    top += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return { width: `${item.offsetWidth}px`, height: `${item.offsetHeight}px`, transform: `translate(${left}px, ${top}px)` };
}

interface PressSelectOptions {
  trigger: HTMLElement;
  panel: () => HTMLElement | null;
  itemSelector: string;
  open: () => void;
  close: () => void;
  hover: (item: HTMLElement) => void;
  /** The gesture starts inside a menu that is already open. */
  alreadyOpen?: boolean;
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
  let opened = Boolean(options.alreadyOpen);
  let moved = false;
  let current: HTMLElement | null = null;
  let holdTimer: number | undefined;
  let pressed: HTMLElement | null = null;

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
    if (item && item !== current) {
      options.hover(item);
      pressed = options.panel();
      pressed?.setAttribute("data-pressing", "");
      if (touch && current) navigator.vibrate?.(4);
    }
    current = item;
  };
  const onUp = (up: PointerEvent) => {
    if (up.pointerId !== event.pointerId) return;
    const item = opened && moved ? itemAt(up.clientX, up.clientY) : null;
    const onTrigger = trigger.contains(document.elementFromPoint(up.clientX, up.clientY));
    const wasOpened = opened;
    cleanup();
    if (!wasOpened || (options.alreadyOpen && !moved)) return;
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
    pressed?.removeAttribute("data-pressing");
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
    if (!opened) holdTimer = window.setTimeout(openNow, HOLD_TO_OPEN_MS);
  } else {
    trigger.addEventListener("mousedown", noFocusShift);
    if (!opened) openNow();
  }
}
