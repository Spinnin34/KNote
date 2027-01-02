import type { Db } from 'mongodb';
import { describeDeleted, TRASH_DAYS, trashExpired, type TrashItem } from '../src/domain/workspace/trash.js';
import type { WorkspacePage } from '../src/domain/workspace/types.js';
import { authenticatedProfile, cloudError, cloudResponse, isRecord, isResponse, readJson, requireSameOrigin, safeId } from './cloud-http.js';
import type { StoredPage } from './cloud-workspace.js';
import { getDatabase } from './mongodb.js';

/** One per page: deleting it again takes the place of the previous copy. */
type TrashDocument = { owner: string; pageId: string; item: TrashItem; page: Record<string, unknown>; deletedAt: number; expiresAt: Date };
const TRASH_LIST_LIMIT = 1_000;
const trashOf = (db: Db) => db.collection<TrashDocument>('trash');

/** Keeps a copy of a page that is about to be deleted. If the deletion fails the page is still there, and its copy is not shown. */
export async function moveToTrash(db: Db, { owner, pageId, page }: Pick<StoredPage, 'owner' | 'pageId' | 'page'>, by?: string): Promise<void> {
  const deletedAt = Date.now();
  await trashOf(db).replaceOne({ owner, pageId }, {
    owner, pageId, page, deletedAt, expiresAt: new Date(deletedAt + TRASH_DAYS * 86_400_000),
    item: { ...describeDeleted(page as unknown as WorkspacePage, deletedAt), ...(by ? { by } : {}) },
  }, { upsert: true });
}

async function existing(db: Db, owner: string, ids: string[]): Promise<Set<string>> {
  const pages = await db.collection<StoredPage>('pages').find({ owner, pageId: { $in: ids } }, { projection: { pageId: 1 } }).toArray();
  return new Set(pages.map(({ pageId }) => pageId));
}

async function listTrash(owner: string): Promise<Response> {
  const db = await getDatabase();
  const stored = await trashOf(db).find({ owner }, { projection: { item: 1, pageId: 1 } }).sort({ deletedAt: -1 }).limit(TRASH_LIST_LIMIT).toArray();
  const back = await existing(db, owner, stored.map(({ pageId }) => pageId));
  return cloudResponse({ items: stored.filter(({ pageId, item }) => !back.has(pageId) && !trashExpired(item.deletedAt)).map(({ item }) => item) });
}

async function readTrash(owner: string, pageId: string): Promise<Response> {
  const stored = await trashOf(await getDatabase()).findOne({ owner, pageId });
  if (!stored || trashExpired(stored.deletedAt)) return cloudError('Esa página ya no está en la papelera.', 404);
  return cloudResponse({ page: stored.page });
}

async function purgeTrash(request: Request, owner: string): Promise<Response> {
  const body = await readJson(request);
  if (isResponse(body)) return body;
  if (!isRecord(body) || !Array.isArray(body.ids) || body.ids.length > TRASH_LIST_LIMIT || !body.ids.every(safeId)) return cloudError('Las páginas no son válidas.', 400);
  const db = await getDatabase();
  // A page that came back in the meantime keeps its history.
  const back = await existing(db, owner, body.ids);
  const gone = { owner, pageId: { $in: body.ids.filter((id) => !back.has(id)) } };
  await Promise.all(['trash', 'page_history', 'checkpoint_pages'].map((name) => db.collection(name).deleteMany(gone)));
  return cloudResponse({ deleted: true });
}

export async function handleTrashRoute(request: Request, path: string): Promise<Response | null> {
  const parts = path.split('/').filter(Boolean);
  if (parts[0] !== 'api' || parts[1] !== 'workspace' || parts[2] !== 'trash' || parts.length > 4) return null;
  const purge = request.method === 'DELETE' && parts.length === 3;
  if (!purge && request.method !== 'GET') return cloudError('Método no permitido.', 405);
  const originError = purge ? requireSameOrigin(request) : null;
  if (originError) return originError;
  const pageId = parts[3] === undefined ? null : decodeURIComponent(parts[3]);
  if (pageId !== null && !safeId(pageId)) return cloudError('Identificador de página no válido.', 400);
  const profile = await authenticatedProfile(request);
  if (isResponse(profile)) return profile;
  if (purge) return purgeTrash(request, profile.subject);
  return pageId === null ? listTrash(profile.subject) : readTrash(profile.subject, pageId);
}
