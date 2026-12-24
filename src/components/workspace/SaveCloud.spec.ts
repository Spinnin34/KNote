import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SaveCloud, { type SaveCloudState } from './SaveCloud.vue';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const cloud = (state: SaveCloudState) => mount(SaveCloud, { props: { id: 'cloud', state } });
const shown = (wrapper: ReturnType<typeof cloud>) => wrapper.get('.knote-save-cloud-trigger').attributes('data-state');

it('keeps the notice through the retries until one works', async () => {
  const wrapper = cloud('saved');
  await wrapper.setProps({ state: 'saving' });
  expect(shown(wrapper)).toBe('saving');
  await wrapper.setProps({ state: 'pending' });
  await wrapper.setProps({ state: 'saving' });
  expect(shown(wrapper)).toBe('pending');
  await wrapper.setProps({ state: 'saved' });
  await vi.advanceTimersByTimeAsync(700);
  expect(shown(wrapper)).toBe('saved');
});

it('says there is no connection, but never hides an error behind it', async () => {
  const wrapper = cloud('saved');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  window.dispatchEvent(new Event('offline'));
  await wrapper.vm.$nextTick();
  expect(shown(wrapper)).toBe('offline');
  await wrapper.setProps({ state: 'error' });
  expect(shown(wrapper)).toBe('error');
  expect(wrapper.text()).toContain('Sin guardar');
});
