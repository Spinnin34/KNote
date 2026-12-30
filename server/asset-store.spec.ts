// @vitest-environment node
import { expect, test } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exists, loadImage, storeImage, imageLimit, imageSize } from './asset-store';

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

test('reads the size of each kind of picture, as it is seen', () => {
  const read = (source: string) => imageSize(Buffer.from(source, 'base64'));
  expect(read('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFElEQVR4nGM07nnLAAZMEIqBgQEAHZoBsHp08NkAAAAASUVORK5CYII=')).toEqual({ width: 3, height: 2 });
  expect(read('R0lGODdhAwACAIEAADOM7QAAAAAAAAAAACwAAAAAAwACAAAIBgABCBwYEAA7')).toEqual({ width: 3, height: 2 });
  expect(read('UklGRjwAAABXRUJQVlA4IDAAAAAwAgCdASoDAAIAAUAmJaACdLoB+AH4AAToAAD+rhf/YOh/Vd97z/6MG/yi+WMAAAA=')).toEqual({ width: 3, height: 2 });
  expect(read('UklGRh4AAABXRUJQVlA4TBEAAAAvAkAAAAdQxs60vf+BiOh/AAA=')).toEqual({ width: 3, height: 2 });
  expect(read('UklGRkYAAABXRUJQVlA4WAoAAAAQAAAAAgAAAQAAQUxQSAcAAAAAZGRkZGRkAFZQOCAYAAAAMAEAnQEqAwACAALATCWkAANwAP734IAA')).toEqual({ width: 3, height: 2 });
  const photo = (orientation: number) => Buffer.concat([
    Buffer.from('ffd8ffe10022', 'hex'), Buffer.from('Exif\0\0MM\0*', 'latin1'), Buffer.from(`00000008 0001 0112 0003 00000001 000${orientation} 0000 00000000`.replaceAll(' ', ''), 'hex'),
    Buffer.from('ffc0001108000200030300', 'hex'), Buffer.alloc(12),
  ]);
  expect(imageSize(photo(1))).toEqual({ width: 3, height: 2 });
  expect(imageSize(photo(6))).toEqual({ width: 2, height: 3 });
  expect(imageSize(Buffer.from('ffd8ffe1ffff0000000000000000', 'hex'))).toBeNull();
  expect(imageSize(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
});
