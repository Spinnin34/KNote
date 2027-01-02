import { ref } from 'vue';
import { beforeEach, expect, it, vi } from 'vitest';
import type { WorkspacePage } from '@/domain/workspace/types';
import { CloudRequestError } from '@/lib/cloud-workspace-api';
import { useTrash } from './useTrash';

const mocks = vi.hoisted(() => ({ list: vi.fn(), read: vi.fn(), purge: vi.fn(), stored: [] as { page: WorkspacePage; deletedAt: number }[], add: vi.fn(), remove: vi.fn() }));
vi.mock('@/lib/cloud-workspace-api', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/cloud-workspace-api')>(),
  fetchCloudTrash: mocks.list, fetchCloudTrashPage: mocks.read, purgeCloudTrash: mocks.purge,
}));
vi.mock('@/lib/trash-store', () => ({ addTrashPages: mocks.add, removeTrashPages: mocks.remove, listTrashPages: async () => mocks.stored }));

const page = (id: string, parentId: string | null = null): WorkspacePage => ({
  id, title: id, type: parentId ? 'doc' : 'folder', parentId, content: '', favorite: false, createdAt: 1, updatedAt: 1, entries: [],
});
function open(cloud: boolean) {
  const pages = ref<WorkspacePage[]>([]);
  const calls = { notify: vi.fn(), freed: vi.fn(), flush: vi.fn(async () => undefined) };
  const trash = useTrash({ pages, cloudActive: ref(cloud), ...calls, restore: (found) => { pages.value.push(...found); } });
  return { pages, trash, ...calls };
}
beforeEach(() => { vi.resetAllMocks(); mocks.stored = []; });

it('brings back a folder of this device with what it had inside', async () => {
  const { pages, trash } = open(false);
  await trash.keep([page('folder'), page('note', 'folder')]);
  expect(mocks.add).toHaveBeenCalledOnce();
  mocks.stored = [page('folder'), page('note', 'folder')].map((value) => ({ page: value, deletedAt: Date.now() }));
  await trash.load();
  expect(trash.groups.value).toHaveLength(1);
  await expect(trash.bringBack(trash.groups.value[0])).resolves.toBe(true);
  expect(pages.value.map(({ id, parentId }) => [id, parentId])).toEqual([['folder', null], ['note', 'folder']]);
  expect(trash.groups.value).toEqual([]);
});

it('leaves a page at the root when its folder no longer exists', async () => {
  const { pages, trash } = open(false);
  mocks.stored = [{ page: page('note', 'folder'), deletedAt: Date.now() }];
  await trash.load();
  await trash.bringBack(trash.groups.value[0]);
  expect(pages.value).toMatchObject([{ id: 'note', parentId: null }]);
});

it('uses the trash of the account when there is one, after sending what was waiting', async () => {
  const { trash, flush, pages } = open(true);
  await trash.keep([page('note')]);
  expect(mocks.add).not.toHaveBeenCalled();
  mocks.list.mockResolvedValue([{ id: 'note', title: 'note', type: 'doc', parentId: null, deletedAt: Date.now() }]);
  await trash.load();
  expect(flush.mock.invocationCallOrder[0]).toBeLessThan(mocks.list.mock.invocationCallOrder[0]);
  mocks.read.mockRejectedValueOnce(new CloudRequestError('No se pudo conectar con KNote.', 0));
  await expect(trash.bringBack(trash.groups.value[0])).resolves.toBe(false);
  expect(pages.value).toEqual([]);
  await vi.waitFor(() => expect(trash.groups.value).toHaveLength(1));
  await trash.purge(trash.groups.value);
  expect(mocks.purge).toHaveBeenCalledWith(['note']);
  expect(trash.groups.value).toEqual([]);
});

it('says when the trash cannot be opened, instead of showing it empty', async () => {
  const { trash } = open(true);
  mocks.list.mockRejectedValue(new CloudRequestError('No se pudo conectar con KNote.', 0));
  await trash.load();
  expect(trash.failure.value).toBe('No se pudo conectar con KNote.');
  expect(trash.loading.value).toBe(false);
});

it('warns when a copy could not be kept, while it can still be undone', async () => {
  const { trash, notify } = open(false);
  mocks.add.mockRejectedValue(new Error('full'));
  await trash.keep([page('note')]);
  expect(notify).toHaveBeenCalledOnce();
});
