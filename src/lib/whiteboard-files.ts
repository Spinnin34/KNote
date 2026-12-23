import { getBlockImage, saveBlockImage } from '@/lib/block-images';

export interface BoardFile { id: string; mimeType: string; created: number; dataURL: string }
type StoredFiles = Record<string, unknown> | undefined;

const ASSET = 'knote-asset:';
const MAX_SIDE = 2_400;
const storedTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
export const BOARD_IMAGE_LIMIT = 25 * 1024 * 1024;

export function boardAssetId(file: unknown): string | null {
  const source = (file as BoardFile | undefined)?.dataURL;
  return typeof source === 'string' && source.startsWith(ASSET) ? source.slice(ASSET.length) : null;
}
export function boardFiles(files: StoredFiles): BoardFile[] {
  return Object.values(files ?? {}).filter((file): file is BoardFile => Boolean(file) && typeof file === 'object'
    && typeof (file as BoardFile).id === 'string' && typeof (file as BoardFile).dataURL === 'string');
}

export function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('No se pudo leer la imagen.'));
    reader.readAsDataURL(blob);
  });
}
function dataUrlToBlob(source: string): Blob {
  const [head, body] = [source.slice(0, source.indexOf(',')), source.slice(source.indexOf(',') + 1)];
  const type = /^data:([^;,]+)/.exec(head)?.[1] ?? 'application/octet-stream';
  const text = head.endsWith(';base64') ? atob(body) : decodeURIComponent(body);
  return new Blob([Uint8Array.from(text, (character) => character.charCodeAt(0))], { type });
}

/** Turns the images a stored board points to into images that can be drawn. Those that cannot be read are left out. */
export async function resolveBoardFiles(files: StoredFiles, load: (assetId: string) => Promise<Blob | null> = getBlockImage): Promise<BoardFile[]> {
  const resolved = await Promise.all(boardFiles(files).map(async (file) => {
    const assetId = boardAssetId(file);
    if (!assetId) return file.dataURL.startsWith('data:image/') ? file : null;
    const blob = await load(assetId).catch(() => null);
    return blob && storedTypes.has(blob.type) ? { ...file, mimeType: blob.type, dataURL: await readAsDataUrl(blob) } : null;
  }));
  return resolved.filter((file) => file !== null);
}

export async function imageSize(blob: Blob): Promise<{ width: number; height: number; source: HTMLImageElement; release: () => void }> {
  const url = URL.createObjectURL(blob);
  const source = new Image();
  source.src = url;
  try { await source.decode(); }
  catch { URL.revokeObjectURL(url); throw new Error('El navegador no puede abrir esta imagen.'); }
  return { width: source.naturalWidth || 512, height: source.naturalHeight || 512, source, release: () => URL.revokeObjectURL(url) };
}

/** Photos are reduced so that a board with many of them stays light; small images are kept untouched. */
export async function optimizeBoardImage(blob: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const { width, height, source, release } = await imageSize(blob);
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    const size = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
    if (scale === 1 && storedTypes.has(blob.type) && blob.size <= 400_000) return { blob, ...size };
    const canvas = document.createElement('canvas');
    Object.assign(canvas, size);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No se pudo preparar la imagen.');
    context.drawImage(source, 0, 0, size.width, size.height);
    const reduced = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', .88));
    if (!reduced) throw new Error('No se pudo comprimir la imagen.');
    return { blob: scale === 1 && storedTypes.has(blob.type) && blob.size <= reduced.size ? blob : reduced, ...size };
  } finally { release(); }
}

/** Stores a picture that is still embedded in the board and returns the reference that takes its place. */
export function storeEmbeddedFile(file: BoardFile): { reference: BoardFile; saved: Promise<unknown> } {
  const assetId = crypto.randomUUID();
  const image = Promise.resolve().then(() => optimizeBoardImage(dataUrlToBlob(file.dataURL))).then((result) => result.blob);
  return { reference: { id: file.id, mimeType: file.mimeType, created: file.created, dataURL: ASSET + assetId }, saved: saveBlockImage(image, assetId) };
}
export const assetReference = (id: string, mimeType: string, assetId: string): BoardFile => ({ id, mimeType, created: Date.now(), dataURL: ASSET + assetId });
