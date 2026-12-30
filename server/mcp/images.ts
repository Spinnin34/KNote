import { randomUUID } from 'node:crypto';
import { imageLimit, imageSize, imageType, loadImage, readBytes, storeImage } from '../asset-store.js';
import { sharedAsset, type AssetDocument } from '../cloud-sharing.js';
import { getDatabase } from '../mongodb.js';
import { editablePage } from '../live.js';
import { leadsOutside } from '../oauth/client.js';
import { sharedPageRef } from '../../src/domain/live/shared-pages.js';
import { profileOf, ToolError, type Session } from './store.js';

/** Bigger pictures do not fit in the answer of a tool. */
const READ_LIMIT = 4 * 1024 * 1024;
/** All the pictures of a whiteboard together, when it is turned into one, and the formats its renderer reads. */
const BOARD_LIMIT = 24 * 1024 * 1024;
const DRAWABLE = new Set(['image/png', 'image/jpeg', 'image/gif']);
const PER_CALL = 30;
const AT_ONCE = 4;
const REDIRECTS = 5;
export const ASSET = 'knote-asset:';

/** A picture already stored, as a page needs to know it. */
export interface Picture { assetId: string; mimeType: string; width: number; height: number }

async function findAsset(session: Session, assetId: string, owner = session.owner): Promise<{ asset: AssetDocument; bytes: Buffer }> {
  const db = await getDatabase();
  const asset = await db.collection<AssetDocument>('assets').findOne({ owner, assetId })
    ?? await db.collection<AssetDocument>('assets').findOne({ owner: session.owner, assetId })
    ?? (session.access === 'create' ? null : await sharedAsset(db, session.owner, assetId));
  const bytes = asset && await loadImage(asset).catch(() => null);
  if (!asset || !bytes) throw new ToolError(`No existe la imagen ${ASSET}${assetId} o no tienes acceso a ella.`);
  return { asset, bytes };
}

export async function readImage(session: Session, assetId: string): Promise<{ data: string; mimeType: string }> {
  const { asset, bytes } = await findAsset(session, assetId);
  if (bytes.length > READ_LIMIT) throw new ToolError(`La imagen pesa ${(bytes.length / 1_048_576).toFixed(1)} MB y solo se pueden leer hasta 4 MB. Ábrela en KNote.`);
  return { data: bytes.toString('base64'), mimeType: asset.contentType };
}

/** The pictures of a whiteboard, to draw it. The ones that are too heavy or cannot be read are left out. */
export async function boardPictures(session: Session, files: Record<string, unknown>, used: ReadonlySet<string>): Promise<Map<string, string>> {
  const pictures = new Map<string, string>();
  let room = BOARD_LIMIT;
  for (const [id, file] of Object.entries(files)) {
    const source = (file as { dataURL?: unknown } | null)?.dataURL;
    if (!used.has(id) || typeof source !== 'string') continue;
    const bytes = source.startsWith(ASSET) ? await findAsset(session, source.slice(ASSET.length)).then((found) => found.bytes, () => null) : Buffer.from(/^data:image\/[\w+.-]+;base64,([\w+/=]+)$/.exec(source)?.[1] ?? '', 'base64');
    const type = bytes?.length ? imageType(bytes) : null;
    if (!bytes || !type || !DRAWABLE.has(type) || bytes.length > room) continue;
    room -= bytes.length;
    pictures.set(id, `data:${type};base64,${bytes.toString('base64')}`);
  }
  return pictures;
}

/** Pictures are kept with the page that shows them, in the space of its owner. */
async function ownerOf(session: Session, pageId: string | undefined): Promise<string> {
  const shared = pageId === undefined ? null : sharedPageRef(pageId);
  if (!shared) return session.owner;
  const page = await editablePage(await getDatabase(), await profileOf(session), shared.owner, shared.page);
  if (!page) throw new ToolError(`No tienes acceso a la página ${pageId}.`);
  return page.owner;
}

async function store(owner: string, bytes: Buffer): Promise<Picture> {
  if (!bytes.length || bytes.length > imageLimit) throw new ToolError('La imagen está vacía o supera los 12 MB.');
  const mimeType = imageType(bytes);
  const size = imageSize(bytes);
  const stored = mimeType && size && await storeImage(owner, bytes, mimeType);
  if (!stored) throw new ToolError('Eso no es una imagen PNG, JPEG, GIF o WebP que se pueda leer. Los SVG y otros formatos hay que convertirlos antes.');
  const assetId = randomUUID();
  await (await getDatabase()).collection<AssetDocument>('assets').insertOne({ owner, assetId, createdAt: Date.now(), ...stored });
  return { assetId, mimeType, ...size };
}
export async function saveImage(session: Session, pageId: string | undefined, bytes: Buffer): Promise<Picture> {
  return store(await ownerOf(session, pageId), bytes);
}

/** The address is chosen by whoever asks, so every step on the way to the picture is checked. */
export async function downloadImage(address: string): Promise<Buffer> {
  const failed = (reason: string) => new ToolError(`No se pudo descargar ${address.slice(0, 200)}: ${reason}.`);
  let url: URL;
  try { url = new URL(address); } catch { throw failed('no es una dirección válida'); }
  const signal = AbortSignal.timeout(20_000);
  for (let hop = 0; hop <= REDIRECTS; hop += 1) {
    if (!await leadsOutside(url).catch(() => false)) throw failed('solo se admiten direcciones https públicas que existan');
    let response: Response;
    try { response = await fetch(url, { redirect: 'manual', headers: { Accept: 'image/png,image/jpeg,image/webp,image/gif', 'User-Agent': 'KNote' }, signal }); }
    catch { throw failed('el sitio no responde'); }
    const next = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
    if (next) {
      await response.body?.cancel();
      try { url = new URL(next, url); } catch { throw failed('redirige a una dirección que no es válida'); }
      continue;
    }
    if (!response.ok || !response.body) throw failed(`el sitio contesta ${response.status}`);
    const bytes = await readBytes(response.body).catch(() => { throw failed('la descarga se cortó'); });
    if (!bytes) throw failed('supera los 12 MB');
    if (!imageType(bytes)) throw failed('no lleva a una imagen PNG, JPEG, GIF o WebP. Usa la dirección del archivo, no la de la página que lo enseña');
    return bytes;
  }
  throw failed('redirige demasiadas veces');
}

/** Makes sure that each picture, on the web or already in KNote, is stored where its page can show it. */
export async function resolvePictures(session: Session, pageId: string | undefined, sources: readonly (string | null | undefined)[]): Promise<Map<string, Picture>> {
  const wanted = [...new Set(sources.filter((source): source is string => Boolean(source)))];
  const found = new Map<string, Picture>();
  if (!wanted.length) return found;
  if (wanted.length > PER_CALL) throw new ToolError(`Son ${wanted.length} imágenes distintas y caben ${PER_CALL} por llamada. Repártelas en varias.`);
  const owner = await ownerOf(session, pageId);
  const resolve = async (source: string): Promise<Picture> => {
    if (!source.startsWith(ASSET)) return store(owner, await downloadImage(source));
    const { asset, bytes } = await findAsset(session, source.slice(ASSET.length), owner);
    if (asset.owner !== owner) return store(owner, bytes);
    const size = imageSize(bytes);
    if (!size) throw new ToolError(`No se pudo leer el tamaño de ${source}.`);
    return { assetId: asset.assetId, mimeType: asset.contentType, ...size };
  };
  for (let at = 0; at < wanted.length; at += AT_ONCE) {
    const batch = wanted.slice(at, at + AT_ONCE);
    (await Promise.all(batch.map(resolve))).forEach((picture, index) => found.set(batch[index], picture));
  }
  return found;
}
