import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import { defaultPreferences } from '@/domain/workspace/constants';
import WorkspaceTransfer from './WorkspaceTransfer.vue';

const mocks = vi.hoisted(() => ({ read: vi.fn(), create: vi.fn() }));
vi.mock('@/lib/block-images', () => ({ getBlockImage: mocks.read }));
vi.mock('@/lib/workspace-transfer', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/workspace-transfer')>(), createEncryptedTransfer: mocks.create,
}));
afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

it('asks before making a copy without some of its images', async () => {
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  const banner = 'knote-asset:00000000-0000-0000-0000-000000000001';
  const page = { id: 'viaje', title: 'Viaje', type: 'doc', parentId: null, banner, content: '', favorite: false, createdAt: 1, updatedAt: 1, entries: [] };
  const wrapper = mount(WorkspaceTransfer, { attachTo: document.body, props: { modelValue: true, snapshot: { pages: [page], todayTasks: [], preferences: defaultPreferences, databaseViewStates: {} } } });
  await flushPromises();
  const button = (text: string) => [...document.querySelectorAll('button')].find((item) => item.textContent?.trim() === text)!;
  for (const id of ['transfer-export-password', 'transfer-export-confirm']) {
    const input = document.getElementById(id) as HTMLInputElement;
    input.value = 'correct horse battery';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  await flushPromises();
  mocks.read.mockResolvedValue(null);
  mocks.create.mockResolvedValue(new Blob(['x']));
  button('Crear archivo cifrado').click();
  await flushPromises();
  expect(document.body.textContent).toContain('No se pudo incluir una imagen de «Viaje»');
  expect(mocks.create).not.toHaveBeenCalled();

  mocks.read.mockResolvedValue(new Blob(['x'], { type: 'image/png' }));
  button('Reintentar').click();
  await flushPromises();
  expect(mocks.create.mock.calls[0][1]).toHaveLength(1);
  expect(click).toHaveBeenCalledOnce();
  expect(wrapper.emitted('update:modelValue')).toEqual([[false]]);
  wrapper.unmount();
});
