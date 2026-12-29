import { randomUUID } from 'node:crypto';
import { imageLimit, loadImage, storeImage } from '../asset-store.js';
import { sharedAsset, type AssetDocument } from '../cloud-sharing.js';
import { getDatabase } from '../mongodb.js';
import { editablePage } from '../live.js';
import { sharedPageRef } from '../../src/domain/live/shared-pages.js';
import { profileOf, ToolError, type Session } from './store.js';

/** Bigger pictures do not fit in the answer of a tool. */
const READ_LIMIT = 4 * 1024 * 1024;

export async function readImage(session: Session, assetId: string): Promise<{ data: string; mimeType: string }> {
  const db = await getDatabase();
  const asset = await db.collection<AssetDocument>('assets').findOne({ owner: session.owner, assetId })
    ?? (session.access === 'create' ? null : await sharedAsset(db, session.owner, assetId));
  const bytes = asset && await loadImage(asset).catch(() => null);
  if (!bytes) throw new ToolError('No existe esa imagen o no tienes acceso a ella.');
  if (bytes.length > READ_LIMIT) throw new ToolError(`La imagen pesa ${(bytes.length / 1_048_576).toFixed(1)} MB y solo se pueden leer hasta 4 MB. Ábrela en KNote.`);
  return { data: bytes.toString('base64'), mimeType: asset!.contentType };
}

/** Stores a picture with the page that will show it, in its owner's space. */
export async function saveImage(session: Session, pageId: string, data: string, mimeType: string): Promise<string> {
  const bytes = Buffer.from(data.replace(/^data:[^,]*,/, ''), 'base64');
  if (!bytes.length || bytes.length > imageLimit) throw new ToolError('La imagen está vacía o supera los 12 MB.');
  const shared = sharedPageRef(pageId);
  const owner = shared ? (await editablePage(await getDatabase(), await profileOf(session), shared.owner, shared.page))?.owner : session.owner;
  if (!owner) throw new ToolError(`No tienes acceso a la página ${pageId}.`);
  const stored = await storeImage(owner, bytes, mimeType);
  if (!stored) throw new ToolError('Se necesita una imagen PNG, JPEG, GIF o WebP en base64, con su mimeType correcto.');
  const assetId = randomUUID();
  await (await getDatabase()).collection<AssetDocument>('assets').insertOne({ owner, assetId, createdAt: Date.now(), ...stored });
  return assetId;
}
