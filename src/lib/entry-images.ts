import { getBlockImage, saveBlockImage } from '@/lib/block-images';
import { propertyValue, type Property } from '@/domain/database/properties';
import type { PageEntry, WorkspacePage } from '@/domain/workspace/types';

const PREFIX = 'knote-asset:';
const LONGEST_SIDE = 1600;
const urls = new Map<string, Promise<string | null>>();

/** Address to show an image kept in KNote or on the web. Anything else gives nothing. */
export async function entryImageUrl(source: string, token?: string): Promise<string | null> {
  if (/^https:\/\//i.test(source)) return source;
  if (!source.startsWith(PREFIX)) return null;
  const id = source.slice(PREFIX.length);
  if (!/^[\da-f-]{20,64}$/i.test(id)) return null;
  if (token) return `/api/public/${encodeURIComponent(token)}/assets/${encodeURIComponent(id)}`;
  let url = urls.get(id);
  if (!url) {
    url = getBlockImage(id).then((blob) => blob ? URL.createObjectURL(blob) : null).catch(() => null);
    urls.set(id, url);
    // One that has not arrived yet may be there the next time.
    void url.then((value) => { if (!value) urls.delete(id); });
  }
  return url;
}

/** Stores a picture at a size that suits a card and gives the value for its cell. */
export async function storeEntryImage(file: Blob): Promise<string> {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error('Ese archivo no es una imagen que se pueda abrir.'); }
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', .85));
  if (!blob) throw new Error('No se pudo preparar la imagen.');
  return PREFIX + await saveBlockImage(blob);
}

/** The picture of a card: the one in its property, or the first of its description. */
export function entryCover(page: WorkspacePage, entry: PageEntry, cover: string | undefined, properties: readonly Property[]): string {
  if (!cover) return '';
  if (cover === 'content') {
    const image = /<img\b[^>]*>/i.exec(entry.content ?? '')?.[0];
    if (!image) return '';
    const asset = /data-asset-id=["']([\da-f-]{20,64})["']/i.exec(image)?.[1];
    return asset ? PREFIX + asset : /\bsrc=["'](https:\/\/[^"']+)["']/i.exec(image)?.[1].replace(/&amp;/g, '&') ?? '';
  }
  const property = properties.find((item) => item.id === cover && item.kind === 'image');
  return property ? String(propertyValue(page, entry, property) ?? '') : '';
}
