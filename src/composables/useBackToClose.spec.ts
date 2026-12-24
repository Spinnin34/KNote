import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import { pushAddress, useBackToClose } from './useBackToClose';

beforeEach(() => { vi.stubGlobal('matchMedia', () => ({ matches: true })); window.history.replaceState(null, ''); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function layers() {
  const lower = ref(false);
  const upper = ref(false);
  const wrapper = mount({ setup: () => { useBackToClose([lower, upper]); return () => null; } });
  return { lower, upper, wrapper };
}
/** What the browser does on "back": the previous step is current again and the page is told. */
function goBack(): void {
  window.history.replaceState(null, '');
  window.dispatchEvent(new PopStateEvent('popstate'));
}

it('puts away the topmost layer first, one per step', async () => {
  const { lower, upper, wrapper } = layers();
  lower.value = true;
  await nextTick();
  upper.value = true;
  await nextTick();
  goBack();
  expect([lower.value, upper.value]).toEqual([true, false]);
  goBack();
  expect(lower.value).toBe(false);
  wrapper.unmount();
});

it('lets the page go back when nothing is open', () => {
  const { wrapper } = layers();
  const page = vi.fn();
  window.addEventListener('popstate', page);
  goBack();
  expect(page).toHaveBeenCalledOnce();
  window.removeEventListener('popstate', page);
  wrapper.unmount();
});

it('opening a page from a layer leaves a single step behind', async () => {
  const { lower, wrapper } = layers();
  lower.value = true;
  await nextTick();
  const push = vi.spyOn(window.history, 'pushState');
  pushAddress({ pageId: 'a' }, '#a');
  expect(push).not.toHaveBeenCalled();
  expect(window.history.state).toEqual({ pageId: 'a' });
  wrapper.unmount();
});
