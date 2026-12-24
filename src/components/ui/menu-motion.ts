import { wantsLessMotion } from "@/lib/accessibility";
import { visibleArea } from "@/lib/visible-area";
/** Shared motion and press-drag-release behaviour for every menu that opens from a button. */

const OPEN_MS = 340;
const CLOSE_MS = 230;
const OPEN_EASE = "cubic-bezier(.3, .9, .2, 1)";
const CLOSE_EASE = "cubic-bezier(.4, 0, .15, 1)";

function canAnimate(element: HTMLElement): boolean {
  return typeof element.animate === "function" && !wantsLessMotion();
}

function borderOf(surface: HTMLElement): number {
  return parseFloat(getComputedStyle(surface).borderTopWidth) || 0;
}

// ── Panels that open next to their button ─────────────────────────────────────────────

/** The panel grows slightly out of the side that faces its button. */
export function morphIn(trigger: HTMLElement | null, panel: HTMLElement | null): void {
  if (!trigger || !panel || !canAnimate(panel)) return;
  const transformOrigin = originTowards(trigger, panel);
  panel.animate(
    [{ opacity: 0, transformOrigin, transform: "scale(.95)" }, { opacity: 1, transformOrigin, transform: "none" }],
    { duration: 180, easing: "cubic-bezier(.2, .8, .2, 1)" },
  );
}

/** The panel folds back towards its button. `done` always runs, even if the page is not painting. */
export function morphOut(trigger: HTMLElement | null, panel: Element, done: () => void): void {
  if (!trigger || !(panel instanceof HTMLElement) || !canAnimate(panel)) { done(); return; }
  const transformOrigin = originTowards(trigger, panel);
  panel.style.pointerEvents = "none";
  panel.animate(
    [{ opacity: 1, transformOrigin, transform: "none" }, { opacity: 0, transformOrigin, transform: "scale(.97)" }],
    { duration: 120, easing: "ease-in", fill: "forwards" },
  );
  window.setTimeout(done, 115);
}

function originTowards(trigger: HTMLElement, panel: HTMLElement): string {
  const from = trigger.getBoundingClientRect();
  const to = panel.getBoundingClientRect();
  const x = Math.max(0, Math.min(to.width, from.left + from.width / 2 - to.left));
  const y = Math.max(0, Math.min(to.height, from.top + from.height / 2 - to.top));
  return `${x}px ${y}px`;
}

// ── The button becomes the menu ────────────────────────────────────────────────────────

export interface OverlayPlacement { left: number; top: number; maxHeight: number; up: boolean }

/**
 * Places the menu so its first row lies exactly on the button. The menu may slide sideways to stay
 * on screen and unfold upwards when there is more room there, but it never lets go of the button.
 */
export function placeOverTrigger(trigger: HTMLElement, surface: HTMLElement, align: "start" | "center" | "end" = "start"): OverlayPlacement {
  const rect = trigger.getBoundingClientRect();
  const margin = 8;
  const border = borderOf(surface);
  const area = visibleArea();
  const below = area.bottom - margin - rect.top;
  const above = rect.bottom - margin - area.top;
  const width = surface.offsetWidth;
  const wanted = surface.scrollHeight + border * 2;
  const up = wanted > below && above > below;
  const maxHeight = Math.max(rect.height + border * 2, up ? above : below);
  surface.style.setProperty("--menu-max-height", `${maxHeight}px`);
  const height = Math.min(surface.offsetHeight, maxHeight);
  const wish = align === "end" ? rect.right - width + border
    : align === "center" ? rect.left + (rect.width - width) / 2
      : rect.left - border;
  const onScreen = Math.max(margin, Math.min(wish, window.innerWidth - width - margin));
  const left = Math.max(rect.right + border - width, Math.min(onScreen, rect.left - border));
  const content = surface.querySelector<HTMLElement>(":scope > .menu-origin > .menu-origin-content");
  if (content) {
    const offset = rect.left - border - left;
    content.style.left = `${offset}px`;
    const title = surface.querySelector<HTMLElement>(":scope > .menu-origin > .menu-origin-title");
    // The name of the menu takes whichever side of the icon has more room.
    const free = width - border * 2 - offset - rect.width;
    if (title) title.style.cssText = offset > free ? `left:0;width:${offset}px` : `left:${offset + rect.width}px;right:0;padding-left:0`;
  }
  return { up, left, top: up ? rect.bottom - height + border : rect.top - border, maxHeight };
}

const COPIED_STYLES = [
  "display", "box-sizing", "flex-direction", "align-items", "justify-content", "gap", "flex", "min-width", "max-width", "padding", "margin",
  "color", "background-color", "border", "border-radius", "box-shadow", "font", "letter-spacing", "text-align", "text-transform", "white-space",
  "overflow", "text-overflow", "stroke-width", "opacity", "position", "inset", "translate",
] as const;

function copyLook(source: Element, target: Element): void {
  const look = getComputedStyle(source);
  const style = (target as HTMLElement).style;
  COPIED_STYLES.forEach((name) => style.setProperty(name, look.getPropertyValue(name)));
  if (look.display !== "inline") {
    style.setProperty("width", look.width);
    style.setProperty("height", look.height);
  }
  style.setProperty("transition", "none");
  target.removeAttribute("id");
  if (source instanceof SVGElement) { style.setProperty("flex", "none"); return; }
  Array.from(source.children).forEach((child, index) => {
    const copy = target.children[index];
    if (copy) copyLook(child, copy);
  });
}

/** Repeats the button, exactly as it looks, as the first row of its own menu. */
export function fillMenuOrigin(origin: HTMLElement | null, trigger: HTMLElement | null, surface: HTMLElement | null, label: string): void {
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
  ["align-items", "justify-content", "gap", "font", "letter-spacing", "color", "text-align"].forEach((name) => content.style.setProperty(name, look.getPropertyValue(name)));
  content.style.width = `${rect.width}px`;
  const edge = (side: string) => `${parseFloat(look.getPropertyValue(`padding-${side}`)) + parseFloat(look.getPropertyValue(`border-${side}-width`))}px`;
  content.style.padding = `${edge("top")} ${edge("right")} ${edge("bottom")} ${edge("left")}`;
  const kept = content.style.left;
  origin.replaceChildren(content);
  content.style.left = kept;
  if (!content.textContent?.trim()) {
    const title = document.createElement("span");
    title.className = "menu-origin-title";
    title.textContent = label;
    origin.append(title);
  }
  // Fields draw their chevron next to the button, not inside it.
  const chevron = trigger.parentElement?.querySelector<SVGElement>(':scope > svg[data-balsa="icon"]');
  if (chevron && getComputedStyle(chevron).display !== "none") {
    const copy = chevron.cloneNode(true) as SVGElement;
    const box = chevron.getBoundingClientRect();
    copy.setAttribute("class", "menu-origin-chevron");
    copy.style.cssText = `width:${box.width}px;height:${box.height}px;right:${rect.right - box.right}px;color:${getComputedStyle(chevron).color}`;
    content.append(copy);
  }
  origin.style.height = `${rect.height}px`;
  origin.style.setProperty("--menu-pad-top", panel.paddingTop);
  origin.style.setProperty("--menu-pad-bottom", panel.paddingBottom);
  origin.style.setProperty("--menu-pad-x", panel.paddingLeft);
}

// The look is animated through registered custom properties: the stylesheet pins the real ones.
const SHAPE = ["width", "height", "transform", "--menu-radius"] as const;
const PAINT = ["--menu-bg", "--menu-line", "--menu-shade"] as const;
const morphs = new WeakMap<HTMLElement, number>();

/** The first solid colour behind the button, so the growing menu never lets the page show through. */
function solidColourBehind(element: HTMLElement): string {
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const colour = getComputedStyle(node).backgroundColor;
    if (colour && colour !== "transparent" && !/\/\s*0?\.\d+|\/\s*0\)|rgba\(.*,\s*(0|0?\.\d+)\)/.test(colour)) return colour;
  }
  return getComputedStyle(document.body).backgroundColor;
}

function stopMorph(surface: HTMLElement): void {
  window.clearTimeout(morphs.get(surface));
  morphs.delete(surface);
  surface.getAnimations?.({ subtree: true }).forEach((item) => { if (!(item instanceof CSSTransition)) item.cancel(); });
  surface.removeAttribute("data-morphing");
  surface.style.pointerEvents = "";
}

function runMorph(trigger: HTMLElement, surface: HTMLElement, opening: boolean, done: () => void): void {
  // Changing your mind halfway continues from the shape on screen instead of jumping.
  const midway: Keyframe | null = morphs.has(surface) ? {} : null;
  if (midway) {
    const now = getComputedStyle(surface);
    [...SHAPE, ...PAINT].forEach((name) => { midway[name] = now.getPropertyValue(name); });
  }
  stopMorph(surface);

  const look = getComputedStyle(surface);
  const button = trigger.getBoundingClientRect();
  const full = surface.getBoundingClientRect();
  if (!button.width || !full.width) { done(); return; }
  const buttonLook = getComputedStyle(trigger);
  const border = borderOf(surface);
  const bordered = parseFloat(buttonLook.borderTopWidth) > 0;
  const big: Keyframe = {
    width: `${full.width}px`, height: `${full.height}px`, transform: "translate(0px, 0px)", "--menu-radius": look.getPropertyValue("--menu-radius"),
    "--menu-bg": look.getPropertyValue("--menu-bg"), "--menu-line": look.getPropertyValue("--menu-line"), "--menu-shade": look.getPropertyValue("--menu-shade"),
  };
  // The menu's border wraps around the button, so the button's own content does not move a pixel.
  const small: Keyframe = {
    width: `${button.width + border * 2}px`, height: `${button.height + border * 2}px`,
    transform: `translate(${button.left - border - full.left}px, ${button.top - border - full.top}px)`,
    "--menu-radius": buttonLook.borderTopLeftRadius,
    "--menu-bg": buttonLook.backgroundColor, "--menu-line": bordered ? buttonLook.borderTopColor : "rgb(0 0 0 / 0)", "--menu-shade": "0",
  };
  surface.style.setProperty("--menu-content-width", `${surface.clientWidth - parseFloat(look.paddingLeft) - parseFloat(look.paddingRight)}px`);
  surface.style.setProperty("--menu-under", solidColourBehind(trigger));
  surface.setAttribute("data-morphing", opening ? "open" : "close");

  const duration = opening ? OPEN_MS : CLOSE_MS;
  const timing: KeyframeAnimationOptions = { duration, easing: opening ? OPEN_EASE : CLOSE_EASE, fill: "both" };
  const only = (frame: Keyframe, names: readonly string[]): Keyframe => Object.fromEntries(names.map((name) => [name, frame[name]]));
  const from = midway ?? (opening ? small : big);
  const to = opening ? big : small;
  surface.animate([only(from, SHAPE), only(to, SHAPE)], timing);
  // Colour settles early when opening and leaves late when closing: nothing shows through the menu.
  surface.animate([only(from, PAINT), only(to, PAINT)], { duration: 130, delay: opening ? 0 : duration - 130, fill: "both" });

  const content = surface.querySelector<HTMLElement>(":scope > .menu-origin > .menu-origin-content");
  if (content && content.style.left && !midway) {
    const ends = [{ left: "0px" }, { left: content.style.left }];
    content.animate(opening ? ends : ends.reverse(), timing);
  }
  const shift = surface.dataset.unified === "up" ? 6 : -6;
  Array.from(surface.children).filter((row) => !row.classList.contains("menu-origin")).forEach((row, index) => {
    // The highlight is already placed with its own transform, so it only fades.
    const hidden = row.classList.contains("menu-glide") ? { opacity: 0 } : { opacity: 0, transform: `translateY(${shift}px)` };
    row.animate(
      opening ? [{ ...hidden, offset: 0 }] : [{ opacity: 0, offset: 1 }],
      opening
        ? { duration: 200, delay: 40 + Math.min(index, 8) * 14, easing: "cubic-bezier(.2, .8, .3, 1)", fill: "backwards" }
        : { duration: 110, easing: "ease-out", fill: "forwards" },
    );
  });
  surface.querySelectorAll(".menu-origin-title").forEach((item) => item.animate(
    opening ? [{ opacity: 0, offset: 0 }] : [{ opacity: 0, offset: 1 }],
    { duration: opening ? 200 : 90, delay: opening ? 70 : 0, easing: "ease-out", fill: opening ? "backwards" : "forwards" },
  ));

  // Options pass under a still pointer while the menu grows; they must not react to it.
  surface.style.pointerEvents = "none";
  // A timer, not the animation's own promise: a page that is not painting would never settle it.
  morphs.set(surface, window.setTimeout(() => {
    if (!opening) done();
    stopMorph(surface);
    if (opening) done();
  }, duration));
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
  // A menu that is not on screen yet has no size: a highlight placed now would later grow out of its corner.
  if (!surface || !item?.offsetWidth) return null;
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
    // A quick click with a shaky hand only opens the menu; choosing takes a deliberate press and slide.
    const held = options.alreadyOpen || performance.now() - startedAt > HOLD_TO_OPEN_MS;
    const item = opened && moved && held ? itemAt(up.clientX, up.clientY) : null;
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
