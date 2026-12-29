import { mount } from '@vue/test-utils';
import { defineComponent, ref } from 'vue';
import { expect, it, vi } from 'vitest';
import { defaultPreferences } from '@/domain/workspace/constants';
import { normalizePages } from '@/domain/workspace/normalizers';
import type { DatabaseViewState, TodayTask, WorkspacePage } from '@/domain/workspace/types';
import type { CloudSnapshot } from '@/lib/cloud-cache';
import { useCloudWorkspace } from './useCloudWorkspace';

const cloud = vi.hoisted(() => ({ fetch: vi.fn(), putPage: vi.fn(), putState: vi.fn(), deletePage: vi.fn() }));
vi.mock('@/lib/cloud-cache', () => ({ readCloudLocalState: async () => null, writeCloudLocalState: async () => undefined }));
vi.mock('@/lib/cloud-workspace-api', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/cloud-workspace-api')>(),
  fetchCloudWorkspace: cloud.fetch, putCloudPage: cloud.putPage, putCloudState: cloud.putState, deleteCloudPage: cloud.deletePage,
}));

const page = (id: string, content = 'uno dos tres', more: Partial<WorkspacePage> = {}): WorkspacePage => ({
  id, title: id, type: 'doc', parentId: null, content, favorite: false, createdAt: 1, updatedAt: 1, entries: [], ...more,
});
const task = (id: string, title = id): TodayTask => ({ id, title, done: false, group: '' });

async function open(initial: WorkspacePage[], today: TodayTask[] = []) {
  const pages = ref(normalizePages(initial));
  const todayTasks = ref(today);
  const remote = (list: WorkspacePage[], revisions: Record<string, number>, tasks = today, stateRevision = 1) => cloud.fetch.mockResolvedValue({
    snapshot: { pages: list, todayTasks: tasks, preferences: defaultPreferences, databaseViewStates: {} }, revisions, stateRevision, conflicts: [],
  });
  cloud.putPage.mockImplementation(async (_page: WorkspacePage, revision: number) => ({ revision: revision + 1 }));
  cloud.putState.mockImplementation(async (_state: unknown, revision: number) => ({ revision: revision + 1 }));
  remote(initial, Object.fromEntries(initial.map((item) => [item.id, 1])));
  const holder: { workspace?: ReturnType<typeof useCloudWorkspace> } = {};
  const app = mount(defineComponent({ setup() {
    holder.workspace = useCloudWorkspace({
      pages, todayTasks, preferences: ref({ ...defaultPreferences }), databaseViewStates: ref<Record<string, DatabaseViewState>>({}), notify: vi.fn(),
      applySnapshot: (value: CloudSnapshot) => { pages.value = normalizePages(value.pages); },
    });
    return () => null;
  } }));
  await holder.workspace!.connect('owner', { pages: [], todayTasks: [], preferences: defaultPreferences, databaseViewStates: {} }, false);
  return { app, pages, todayTasks, remote, workspace: holder.workspace! };
}
const find = (pages: WorkspacePage[], id: string) => pages.find((item) => item.id === id);

it('shows what an agent created, edited and deleted without saving anything back', async () => {
  const { app, pages, todayTasks, remote, workspace } = await open([page('a'), page('b'), page('c')], [task('t')]);
  const kept = find(pages.value, 'a');
  remote([page('a', 'uno dos cuatro'), page('b'), page('d')], { a: 2, b: 1, d: 1 }, [task('t'), task('n')], 2);
  expect(await workspace.pull()).toEqual(['c']);
  expect(pages.value.map((item) => item.id)).toEqual(['a', 'b', 'd']);
  expect(find(pages.value, 'a')).toBe(kept);
  expect(kept?.content).toBe('uno dos cuatro');
  expect(todayTasks.value.map((item) => item.id)).toEqual(['t', 'n']);
  await workspace.flush();
  expect([cloud.putPage, cloud.putState, cloud.deletePage].flatMap((mock) => mock.mock.calls)).toEqual([]);
  app.unmount();
});

it('combines what is being written here with the work of the agent', async () => {
  const { app, pages, todayTasks, remote, workspace } = await open([page('a'), page('b')], [task('t')]);
  find(pages.value, 'a')!.content = 'cero uno dos tres';
  find(pages.value, 'b')!.content = 'mío';
  todayTasks.value = [task('t'), task('local')];
  remote([page('a', 'uno dos tres cuatro')], { a: 2 }, [task('t', 'nuevo')], 2);
  expect(await workspace.pull()).toEqual([]);
  expect(find(pages.value, 'a')?.content).toBe('cero uno dos tres cuatro');
  await vi.waitFor(() => expect(cloud.putState).toHaveBeenCalled());
  expect(cloud.putPage.mock.calls.map(([item, revision]) => [item.id, item.content, revision])).toEqual([['a', 'cero uno dos tres cuatro', 2], ['b', 'mío', 0]]);
  expect(cloud.putState.mock.calls[0][0].todayTasks.map((item: TodayTask) => item.title)).toEqual(['nuevo', 'local']);
  app.unmount();
});

it('does not undo the agent with a copy taken before its changes arrived', async () => {
  const { app, pages, remote, workspace } = await open([page('a'), page('b')]);
  remote([page('a', 'del agente'), page('b'), page('d')], { a: 2, b: 1, d: 1 });
  const pulled = workspace.pull();
  find(pages.value, 'b')!.content = 'mío';
  const saved = workspace.flush();
  await Promise.all([pulled, saved]);
  await workspace.settled();
  expect(cloud.putPage.mock.calls.map(([item]) => item.id)).toEqual(['b']);
  expect(cloud.deletePage).not.toHaveBeenCalled();
  expect(find(pages.value, 'a')?.content).toBe('del agente');
  app.unmount();
});
