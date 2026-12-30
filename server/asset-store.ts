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

export function imageType(data: Buffer) {
  if (data.length < 12) return null;
  if (data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (data.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (/^GIF8[79]a$/.test(data.toString('latin1', 0, 6))) return 'image/gif';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Reads what arrives without ever holding more than the limit. Nothing if there is more. */
export async function readBytes(body: ReadableStream<Uint8Array>, limit = imageLimit): Promise<Buffer | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = body.getReader();
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.byteLength;
    if (size > limit) { await reader.cancel(); return null; }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks);
}

/** Phones store photos lying down and say how to turn them. From 5 on, that swaps width and height. */
function turned(exif: Buffer): boolean {
  if (exif.toString('latin1', 0, 6) !== 'Exif\0\0') return false;
  const tiff = exif.subarray(6);
  const little = tiff.toString('latin1', 0, 2) === 'II';
  const short = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const start = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  for (let entry = 0; entry < short(start); entry += 1) {
    const at = start + 2 + entry * 12;
    if (short(at) === 0x0112) return short(at + 8) >= 5 && short(at + 8) <= 8;
  }
  return false;
}
function jpegSize(data: Buffer): { width: number; height: number } | null {
  let swap = false;
  for (let at = 2; at + 9 < data.length;) {
    if (data[at] !== 0xff) return null;
    const marker = data[at + 1];
    if (marker === 0xff) { at += 1; continue; }
    const length = data.readUInt16BE(at + 2);
    if (marker === 0xe1) try { swap ||= turned(data.subarray(at + 4, at + 2 + length)); } catch { /* A damaged note about the photo does not matter. */ }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const [height, width] = [data.readUInt16BE(at + 5), data.readUInt16BE(at + 7)];
      return swap ? { width: height, height: width } : { width, height };
    }
    at += 2 + length;
  }
  return null;
}
/** Size in pixels, as it is seen, read from the start of the file. */
export function imageSize(data: Buffer): { width: number; height: number } | null {
  try {
    const type = imageType(data);
    let size: { width: number; height: number } | null = null;
    if (type === 'image/png') size = { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
    if (type === 'image/gif') size = { width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
    if (type === 'image/jpeg') size = jpegSize(data);
    if (type === 'image/webp') {
      const kind = data.toString('latin1', 12, 16);
      if (kind === 'VP8X') size = { width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 };
      if (kind === 'VP8L') { const bits = data.readUInt32LE(21); size = { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }; }
      if (kind === 'VP8 ') size = { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
    }
    return size && size.width > 0 && size.height > 0 ? size : null;
  } catch { return null; }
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
