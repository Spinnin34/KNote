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

it('opens as the cloud itself growing and follows the state while open', async () => {
  const wrapper = cloud('saved');
  await wrapper.get('button').trigger('click');
  await vi.advanceTimersByTimeAsync(10);
  const panel = document.querySelector<HTMLElement>('#cloud')!;
  const copied = () => panel.querySelector<HTMLElement>('.menu-origin .knote-save-cloud-trigger')?.dataset.state;
  expect(panel.dataset.unified).toBeTruthy();
  expect(copied()).toBe('saved');
  await wrapper.setProps({ state: 'error' });
  await wrapper.vm.$nextTick();
  expect(copied()).toBe('error');
  expect(panel.textContent).toContain('No se pudo guardar');
  wrapper.unmount();
});
