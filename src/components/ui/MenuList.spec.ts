import { mount } from '@vue/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import MenuList from './MenuList.vue';
import type { MenuItem } from './menu';

const items: MenuItem[] = [
  { id: 'open', label: 'Abrir' },
  { id: 'edit', label: 'Editar' },
  { id: 'export', label: 'Exportar' },
  { id: 'move', label: 'Mover a', type: 'submenu', children: [{ id: 'here', label: 'Aquí', disabled: true, hint: 'Está aquí' }, { id: 'there', label: 'Otra carpeta' }] },
];
const show = () => mount(MenuList, { props: { id: 'menu', label: 'Acciones', items }, attachTo: document.body });
const focused = () => document.activeElement?.querySelector('.menu-item-text > span')?.textContent;
const press = async (wrapper: ReturnType<typeof show>, key: string) => {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  await wrapper.vm.$nextTick();
  await wrapper.vm.$nextTick();
};
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

it('goes in and out of a submenu with the keyboard, one step at a time', async () => {
  const wrapper = show();
  wrapper.vm.focusFirst();
  await wrapper.vm.$nextTick();
  await press(wrapper, 'End');
  await press(wrapper, 'ArrowRight');
  expect(focused()).toBe('Otra carpeta');
  await press(wrapper, 'Escape');
  expect(focused()).toBe('Mover a');
  expect(wrapper.emitted('dismiss')).toBeUndefined();
  await press(wrapper, 'Escape');
  expect(wrapper.emitted('dismiss')).toHaveLength(1);
  wrapper.unmount();
});
it('finds options by their first letter, one after another', async () => {
  const wrapper = show();
  wrapper.vm.focusFirst();
  await wrapper.vm.$nextTick();
  await press(wrapper, 'e');
  expect(focused()).toBe('Editar');
  await press(wrapper, 'e');
  expect(focused()).toBe('Exportar');
  wrapper.unmount();
});
it('on a phone the submenu takes the place of the menu and its row leads back', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const wrapper = show();
  await wrapper.get('[aria-haspopup]').trigger('click');
  await wrapper.vm.$nextTick();
  expect(wrapper.attributes('data-drilled')).toBe('true');
  expect(focused()).toBe('Otra carpeta');
  await wrapper.get('[aria-haspopup]').trigger('click');
  await wrapper.vm.$nextTick();
  expect(wrapper.attributes('data-drilled')).toBeUndefined();
  expect(focused()).toBe('Mover a');
  wrapper.unmount();
});
