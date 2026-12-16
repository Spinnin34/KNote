// @vitest-environment node
import { expect, test } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exists, loadImage, storeImage, imageLimit } from './asset-store';

test('private image storage isolates owners and validates size, type and paths', async () => {
  const root = await mkdtemp(join(tmpdir(), 'knote-assets-'));
  const previous = process.env.KNOTE_ASSET_DIR;
  process.env.KNOTE_ASSET_DIR = root;
  try {
    const bytes = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
    const saved = await storeImage('a', bytes, 'image/gif');
    if (!saved) throw Error('Image was not saved');
    expect(await loadImage({ owner: 'a', ...saved })).toEqual(bytes);
    expect(await exists({ owner: 'b', ...saved })).toBe(false);
    expect(await loadImage({ owner: 'a', ...saved, pathname: '../.env' })).toBeNull();
    expect(await storeImage('a', bytes, 'image/png')).toBeNull();
    expect(await storeImage('a', Buffer.alloc(imageLimit + 1), 'image/gif')).toBeNull();
  } finally {
    if (previous === undefined) delete process.env.KNOTE_ASSET_DIR;
    else process.env.KNOTE_ASSET_DIR = previous;
    await rm(root, { recursive: true, force: true });
  }
});
