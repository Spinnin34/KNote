// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TRASH_DAYS } from '../src/domain/workspace/trash';
import { createMemoryDatabase } from './testing/memory-database';

const state = vi.hoisted(() => ({ database: null as unknown }));
vi.mock('./mongodb.js', () => ({ getDatabase: async () => state.database }));
vi.mock('./cloud-http.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./cloud-http')>(),
  authenticatedProfile: async (request: Request) => {
    const username = request.headers.get('x-user')!;
    return { subject: 'subject-' + username, username, givenName: username, familyName: null, fullName: null, picture: null };
  },
}));
const { handleCloudRequest } = await import('./cloud-router');
const { changePage, deletePages, pageHistory } = await import('./mcp/store');

const origin = 'https://knote.test';
async function call(user: string, path: string, method = 'GET', body?: unknown, from = origin) {
  const response = await handleCloudRequest(new Request(origin + path, { method, headers: { origin: from, 'x-user': user }, ...(body ? { body: JSON.stringify(body) } : {}) }));
  return { status: response.status, body: await response.json() as { items: { id: string; by?: string }[]; page: unknown } };
}
const page = (id: string, more = {}) => ({ id, title: 'Título ' + id, type: 'doc', parentId: null, content: 'texto', favorite: false, createdAt: 1, updatedAt: 1, entries: [], ...more });
const save = (value: ReturnType<typeof page>, revision = 0) => call('ana', `/api/workspace/pages/${value.id}`, 'PUT', { page: value, revision });
const remove = (id: string, revision = 1) => call('ana', `/api/workspace/pages/${id}`, 'DELETE', { revision });
const trash = async (user = 'ana') => (await call(user, '/api/workspace/trash')).body.items;
const agent = { owner: 'subject-ana', access: 'full' as const, origin, agent: { id: 'codex', name: 'Codex' } };

beforeEach(() => { state.database = createMemoryDatabase(); });
afterEach(() => { vi.useRealTimers(); });

it('keeps a page deleted by hand, whole, for its owner only', async () => {
  const original = page('plan', { icon: 'star', iconColor: '#ff4d6d' });
  await save(original);
  await remove('plan');
  const [item] = await trash();
  expect(item).toEqual({ id: 'plan', title: 'Título plan', type: 'doc', parentId: null, icon: 'star', iconColor: '#ff4d6d', deletedAt: expect.any(Number) });
  expect((await call('ana', '/api/workspace/trash/plan')).body.page).toEqual(original);
  expect(await trash('bea')).toEqual([]);
  expect((await call('bea', '/api/workspace/trash/plan')).status).toBe(404);
  await call('bea', '/api/workspace/trash', 'DELETE', { ids: ['plan'] });
  expect(await trash()).toHaveLength(1);
});

it('hides a page that came back, and keeps its latest version when it is deleted again', async () => {
  await save(page('plan'));
  await remove('plan');
  await save(page('plan', { content: 'nuevo' }));
  expect(await trash()).toEqual([]);
  await remove('plan');
  expect(await trash()).toHaveLength(1);
  expect((await call('ana', '/api/workspace/trash/plan')).body.page).toMatchObject({ content: 'nuevo' });
});

it('does not list a page whose deletion was refused', async () => {
  await save(page('plan'));
  await save(page('plan', { content: 'otro' }), 1);
  expect((await remove('plan', 1)).status).toBe(409);
  expect(await trash()).toEqual([]);
});

it('also holds what an assistant deletes, and says which one', async () => {
  await save(page('plan'));
  await deletePages(agent, ['plan']);
  expect(await trash()).toMatchObject([{ id: 'plan', by: 'Codex' }]);
});

it('forgets every copy of a page deleted for good, but not the history of one that came back', async () => {
  await save(page('gone'));
  await save(page('back'));
  for (const id of ['gone', 'back']) await changePage(agent, id, 'edit_content', (value) => { value.content += '!'; });
  await remove('gone', 2);
  await remove('back', 2);
  await save(page('back'));
  expect((await call('ana', '/api/workspace/trash', 'DELETE', { ids: ['gone', 'back'] }, 'https://evil.test')).status).toBe(403);
  expect((await call('ana', '/api/workspace/trash', 'DELETE', { ids: [{ $ne: 1 }] })).status).toBe(400);
  expect((await call('ana', '/api/workspace/trash', 'DELETE', { ids: ['gone', 'back'] })).status).toBe(200);
  expect(await trash()).toEqual([]);
  expect((await call('ana', '/api/workspace/trash/gone')).status).toBe(404);
  expect((await pageHistory(agent, undefined, 10)).map((version) => version.pageId)).toEqual(['back']);
});

it('lets go of a page once its time is over', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  await save(page('plan'));
  await remove('plan');
  vi.setSystemTime(Date.now() + (TRASH_DAYS - 1) * 86_400_000);
  expect(await trash()).toHaveLength(1);
  vi.setSystemTime(Date.now() + 86_400_000);
  expect(await trash()).toEqual([]);
  expect((await call('ana', '/api/workspace/trash/plan')).status).toBe(404);
});
