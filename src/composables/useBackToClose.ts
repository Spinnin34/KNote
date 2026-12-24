import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue';

const MARK = 'knoteLayer';
const marked = () => Boolean((window.history.state as Record<string, unknown> | null)?.[MARK]);

/** Moves to another address; whatever layer was open stops being a step to go back to. */
export function pushAddress(state: object, url: string): void {
  if (marked()) window.history.replaceState(state, '', url);
  else window.history.pushState(state, '', url);
}

/**
 * On a phone "back" puts away what is open instead of leaving the page. Layers go from the lowest to the topmost.
 */
export function useBackToClose(layers: readonly Ref<boolean>[]): void {
  const touch = window.matchMedia?.('(pointer: coarse)');
  const anyOpen = () => layers.some((layer) => layer.value);
  let leaving = false;
  let timer: number | undefined;

  const enter = () => { if (touch?.matches && !marked()) window.history.pushState({ ...window.history.state, [MARK]: true }, ''); };
  const back = (event: PopStateEvent) => {
    if (leaving) { leaving = false; event.stopImmediatePropagation(); return; }
    if (marked()) return;
    const top = [...layers].reverse().find((layer) => layer.value);
    if (!top) return;
    event.stopImmediatePropagation();
    top.value = false;
    if (anyOpen()) enter();
  };
  watch(anyOpen, (open) => {
    window.clearTimeout(timer);
    if (open) { enter(); return; }
    // One layer often gives way to another, or to a different page: only what is really over is undone.
    timer = window.setTimeout(() => {
      if (anyOpen() || !marked()) return;
      leaving = true;
      window.history.back();
    }, 80);
  });
  onMounted(() => {
    if (marked()) window.history.replaceState({ ...window.history.state, [MARK]: undefined }, '');
    window.addEventListener('popstate', back, { capture: true });
  });
  onBeforeUnmount(() => {
    window.clearTimeout(timer);
    window.removeEventListener('popstate', back, { capture: true });
  });
}
