import { expect, it, vi } from 'vitest';
import { getPublicAsset, getPublicPage, getShare } from '../../server/cloud-sharing';

const findOne = vi.hoisted(() => vi.fn());
const find = vi.hoisted(() => vi.fn());

vi.mock('../../server/mongodb.js', () => ({
  getDatabase: async () => ({ collection: () => ({ findOne, find }) }),
}));

vi.mock('../../server/asset-store.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../server/asset-store')>(),
  loadImage: async () => Buffer.from([1]),
}));

vi.mock('../../server/cloud-http.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../server/cloud-http')>(),
  authenticatedProfile: () => ({ subject: 'owner' }),
}));

it('reports an active share even when its encrypted link cannot be recovered', async () => {
  findOne.mockResolvedValueOnce({ encryptedToken: 'invalid' });
  const response = await getShare(new Request('https://knote.test/api/shares/doc'), 'doc');

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ published: true, url: null });
  expect(findOne).toHaveBeenCalledWith({ owner: 'owner', pageId: 'doc', revokedAt: { $exists: false } });
});

const token = 'a'.repeat(43);
const assetId = '0123456789abcdef01234567';

it.each(['doc', 'code', 'whiteboard', 'board', 'database', 'calendar', 'tasks'])('serves a published %s page without private metadata', async (type) => {
  const page = { id: 'p', type, title: 'Plan', content: 'texto', parentId: 'secret-folder', favorite: true, entries: [{ id: 'e', title: 'Paso' }] };
  findOne.mockResolvedValueOnce({ owner: 'owner', pageId: 'p' }).mockResolvedValueOnce({ page });
  const body = await (await getPublicPage(new Request('https://knote.test'), token)).json();
  expect(body).toMatchObject({ type, title: 'Plan', content: 'texto' });
  expect(body).not.toHaveProperty('parentId');
  if (['board', 'database', 'calendar', 'tasks'].includes(type)) expect(body.entries).toEqual(page.entries);
});

it('serves published whiteboards without a banner', async () => {
  const content = JSON.stringify({ elements: [{ type: 'rectangle' }] });
  findOne
    .mockResolvedValueOnce({ owner: 'owner', pageId: 'board' })
    .mockResolvedValueOnce({ page: { type: 'whiteboard', title: 'Flujo', content, banner: 'knote-asset:x' } });
  const response = await getPublicPage(new Request('https://knote.test/api/public/t'), token);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ type: 'whiteboard', title: 'Flujo', content, banner: null });
});

it('lists the pages of a published folder without links to private ones', async () => {
  findOne.mockResolvedValueOnce({ owner: 'owner', pageId: 'folder' })
    .mockResolvedValueOnce({ page: { type: 'folder', title: 'Curso', content: '' } });
  find.mockReturnValueOnce({ toArray: async () => [
    { pageId: 'b', page: { title: 'Segunda', type: 'doc', createdAt: 2 } },
    { pageId: 'a', page: { title: 'Primera', type: 'code', createdAt: 1 } },
  ] }).mockReturnValueOnce({ toArray: async () => [] });
  const body = await (await getPublicPage(new Request('https://knote.test'), token)).json();
  expect(body.children).toEqual([
    { title: 'Primera', type: 'code', url: null },
    { title: 'Segunda', type: 'doc', url: null },
  ]);
});

it('serves images used inside nested tasks, and no others', async () => {
  const page = { type: 'board', content: '', entries: [{ content: '', subtasks: [{ content: `<img data-asset-id="${assetId}">` }] }] };
  const asset = { contentType: 'image/png', size: 1 };
  const request = new Request('https://knote.test');
  findOne.mockResolvedValueOnce({ owner: 'owner', pageId: 'p' }).mockResolvedValueOnce(asset).mockResolvedValueOnce({ page });
  expect((await getPublicAsset(request, token, assetId)).status).toBe(200);
  findOne.mockResolvedValueOnce({ owner: 'owner', pageId: 'p' }).mockResolvedValueOnce(asset).mockResolvedValueOnce({ page: { ...page, entries: [] } });
  expect((await getPublicAsset(request, token, assetId)).status).toBe(404);
});
