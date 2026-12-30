import { hideSolutions } from '@/domain/components/block';
import { normalizePages } from '@/domain/workspace/normalizers';
import { walkTasks } from '@/domain/workspace/task-tree';
import type { WorkspacePage } from '@/domain/workspace/types';
import { getBlockImage } from '@/lib/block-images';
import { pageAssetIds } from '@/lib/page-assets';

/** A PDF of KNote can carry the page it was made from, so that bringing it back gives the page itself and not a guess. */
export const SOURCE_NAME = 'knote.json';
const FORMAT = 'knote-page', VERSION = 1;
const MOST = 24 * 1024 * 1024;
const IMAGE = /^image\/(?:png|jpeg|webp|gif|avif)$/;
const KEPT = ['title', 'type', 'content', 'icon', 'iconColor', 'banner', 'entries', 'fields', 'views', 'database', 'tagOptions'] as const;

interface Packed { format: typeof FORMAT; version: number; page: Partial<WorkspacePage>; assets: { id: string; type: string; data: string }[] }
export interface PageSource { page: WorkspacePage; assets: { id: string; blob: Blob }[] }

function encode(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

/** Nothing when its pictures weigh too much to go inside. Exams go without their solutions, as in a link. */
export async function packSource(page: WorkspacePage, { details = true } = {}): Promise<string | null> {
  const copy = JSON.parse(JSON.stringify(Object.fromEntries(KEPT.map((key) => [key, page[key]])))) as Partial<WorkspacePage>;
  copy.content = hideSolutions(copy.content ?? '');
  // It must not say more than the pages do.
  for (const entry of walkTasks(copy.entries)) entry.content = details ? hideSolutions(entry.content ?? '') : '';
  const assets: Packed['assets'] = [];
  let weight = 0;
  for (const id of pageAssetIds(copy)) {
    const blob = await getBlockImage(id).catch(() => null);
    if (!blob || !IMAGE.test(blob.type)) continue;
    weight += blob.size;
    if (weight > MOST) return null;
    assets.push({ id, type: blob.type, data: encode(new Uint8Array(await blob.arrayBuffer())) });
  }
  return JSON.stringify({ format: FORMAT, version: VERSION, page: copy, assets } satisfies Packed);
}

/** Reads it back. The file may come from anyone, so the page goes through the same checks as one that is stored. */
export function readSource(file: Uint8Array): PageSource | null {
  if (file.length > MOST * 1.6) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(file)) as Partial<Packed>;
    if (data?.format !== FORMAT || typeof data.version !== 'number' || data.version > VERSION || !data.page || typeof data.page !== 'object') return null;
    const [page] = normalizePages([Object.fromEntries(KEPT.map((key) => [key, data.page![key]]))]);
    if (!page || page.type === 'folder' || page.type === 'whiteboard') return null;
    const assets = (Array.isArray(data.assets) ? data.assets : []).flatMap((asset) => {
      if (!asset || typeof asset.id !== 'string' || !/^[\da-f-]{20,64}$/i.test(asset.id) || !IMAGE.test(asset.type) || typeof asset.data !== 'string') return [];
      try { return [{ id: asset.id, blob: new Blob([Uint8Array.from(atob(asset.data), (character) => character.charCodeAt(0))], { type: asset.type }) }]; } catch { return []; }
    });
    return { page, assets };
  } catch { return null; }
}
