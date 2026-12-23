import { onBeforeUnmount, onMounted } from 'vue';

export type Swipe = 'left' | 'right';
/** A quick, clearly horizontal movement of one finger; anything else is scrolling, tapping or holding. */
export function swipeOf(dx: number, dy: number, ms: number): Swipe | null {
  if (ms > 600 || Math.abs(dx) < 64 || Math.abs(dy) > Math.abs(dx) * .55) return null;
  return dx < 0 ? 'left' : 'right';
}

/** Whether a sideways movement there already means something: scrolling, writing, drawing or a slider. */
function usesSideways(target: Element): boolean {
  if (target.closest('.board-stage, input, textarea, select, [contenteditable="true"], [role="slider"], .cm-editor')) return true;
  for (let node: Element | null = target; node && node !== document.body; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 4 && ['auto', 'scroll'].includes(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

export function useTouchNavigation(onSwipe: (direction: Swipe, target: Element) => void): void {
  let start: { x: number; y: number; at: number; target: Element } | null = null;
  const begin = (event: TouchEvent) => {
    const touch = event.touches[0];
    const target = event.target instanceof Element ? event.target : null;
    start = event.touches.length === 1 && target && !usesSideways(target) ? { x: touch.clientX, y: touch.clientY, at: event.timeStamp, target } : null;
  };
  const finish = (event: TouchEvent) => {
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    const direction = swipeOf(touch.clientX - start.x, touch.clientY - start.y, event.timeStamp - start.at);
    const { target } = start;
    start = null;
    if (direction && document.getSelection()?.isCollapsed !== false) onSwipe(direction, target);
  };
  const cancel = () => { start = null; };
  onMounted(() => {
    document.addEventListener('touchstart', begin, { passive: true });
    document.addEventListener('touchend', finish, { passive: true });
    document.addEventListener('touchcancel', cancel, { passive: true });
  });
  onBeforeUnmount(() => {
    document.removeEventListener('touchstart', begin);
    document.removeEventListener('touchend', finish);
    document.removeEventListener('touchcancel', cancel);
  });
}
