import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export const imageLimit = 12 * 1024 * 1024;

function directory(owner: string) {
  const root = process.env.KNOTE_ASSET_DIR?.trim() || '../knote-data/images';
  return resolve(root, createHash('sha256').update(owner).digest('hex'));
}

function location(asset: { owner: string; pathname: string }) {
  if (!/^[a-f0-9]{64}$/.test(asset.pathname)) return null;
  return resolve(directory(asset.owner), asset.pathname);
}

export async function exists(asset: { owner: string; pathname: string; size: number }) {
  const file = location(asset);
  return !!file && await stat(file).then(info => info.isFile() && info.size === asset.size, () => false);
}

export async function loadImage(asset: { owner: string; pathname: string; size: number }) {
  const file = location(asset);
  if (!file || asset.size > imageLimit || asset.size < 1) return null;
  const bytes = await readFile(file);
  return bytes.length === asset.size ? bytes : null;
}

function imageType(data: Buffer) {
  if (data.length < 12) return null;
  if (data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (data.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (/^GIF8[79]a$/.test(data.toString('latin1', 0, 6))) return 'image/gif';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export async function storeImage(owner: string, data: Buffer, contentType: string) {
  if (data.length > imageLimit || imageType(data) !== contentType) return null;
  const dir = directory(owner);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const pathname = createHash('sha256').update(data).digest('hex');
  const temp = resolve(dir, randomUUID());
  try {
    await writeFile(temp, data, { mode: 0o600, flag: 'wx' });
    await rename(temp, resolve(dir, pathname));
  } finally {
    await rm(temp, { force: true });
  }
  return { pathname, size: data.length, contentType };
}
