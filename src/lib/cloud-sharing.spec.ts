import { expect, it, vi } from 'vitest';
import { getPublicPage, getShare, isShareablePage } from '../../server/cloud-sharing';

const findOne = vi.hoisted(() => vi.fn());

vi.mock('../../server/mongodb.js', () => ({
  getDatabase: async () => ({ collection: () => ({ findOne }) }),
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

it('serves published whiteboards with their type and without a banner', async () => {
  const content = JSON.stringify({ elements: [{ type: 'rectangle' }] });
  findOne
    .mockResolvedValueOnce({ owner: 'owner', pageId: 'board' })
    .mockResolvedValueOnce({ page: { type: 'whiteboard', title: 'Flujo', content, banner: 'knote-asset:x' } });
  const response = await getPublicPage(new Request('https://knote.test/api/public/t'), 'a'.repeat(43));

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ type: 'whiteboard', title: 'Flujo', content, banner: null });
});

it('keeps other page types private', async () => {
  findOne
    .mockResolvedValueOnce({ owner: 'owner', pageId: 'code' })
    .mockResolvedValueOnce({ page: { type: 'code', title: 'Script', content: 'print(1)' } });
  const response = await getPublicPage(new Request('https://knote.test/api/public/t'), 'a'.repeat(43));

  expect(response.status).toBe(404);
  expect(isShareablePage({ type: 'doc' }) && isShareablePage({ type: 'whiteboard' })).toBe(true);
  expect(isShareablePage({ type: 'database' })).toBe(false);
});
