import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, it } from 'vitest';
import type { CloudConflict } from '@/lib/cloud-workspace-api';
import CloudConflictDialog from './CloudConflictDialog.vue';

afterEach(() => { document.body.innerHTML = ''; });
const page = (content: string) => ({ id: 'a', title: 'Viaje', type: 'doc', parentId: null, content: `knote-rich-v1:<p>Plan</p><p>${content}</p>`, favorite: false, createdAt: 1, updatedAt: 1, entries: [] });

async function open(conflict: Partial<CloudConflict>) {
  const wrapper = mount(CloudConflictDialog, { attachTo: document.body, props: {
    modelValue: true, total: 1, ago: () => 'Hace 1 h', conflict: { id: 'c', kind: 'page', pageId: 'a', localVersion: page('Hostal'), cloudVersion: page('Camping'), createdAt: 1, ...conflict } as CloudConflict,
  } });
  await flushPromises();
  return { wrapper, side: (name: string) => document.querySelector(`section[aria-label="${name}"]`)! };
}

it('shows what each version says and marks only what is different', async () => {
  const { wrapper, side } = await open({});
  expect(document.body.textContent).toContain('Dos versiones de «Viaje»');
  expect([...side('En la nube').querySelectorAll('mark')].map((item) => item.textContent)).toEqual(['Camping']);
  expect([...side('En este dispositivo').querySelectorAll('mark')].map((item) => item.textContent)).toEqual(['Hostal']);
  wrapper.unmount();
});

it('says when the page was deleted on one side, and compares the tasks of today', async () => {
  const deleted = await open({ cloudVersion: null });
  expect(deleted.side('En la nube').textContent).toContain('se eliminó');
  deleted.wrapper.unmount();
  const tasks = (title: string) => ({ todayTasks: [{ id: 't', title, done: false, group: '' }] });
  const { wrapper, side } = await open({ kind: 'state', pageId: null, cloudVersion: tasks('Pan'), localVersion: tasks('Leche') });
  expect(side('En este dispositivo').querySelector('mark')?.textContent).toContain('Leche');
  wrapper.unmount();
});
