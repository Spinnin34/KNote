import { withoutCalendarType } from '../src/domain/workspace/calendar-pages.js';
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { hideSolutions } from '../src/domain/components/block.js';
import { exists, loadImage, readBytes, storeImage } from './asset-store.js';
import type { KarmancosProfile } from './karmancos-auth.js';
import { editablePage, ownersSharingWith, pagesSharedWith } from './live.js';
import { getDatabase } from './mongodb.js';
import { authenticatedProfile, cloudError, cloudResponse, isRecord, isResponse, readJson, requireSameOrigin, safeId } from './cloud-http.js';

type ShareDocument = {
  owner: string; pageId: string; tokenHash: string; encryptedToken: string;
  createdAt: number; updatedAt: number; revokedAt?: number;
};
type PageDocument = { owner: string; pageId: string; page: Record<string, unknown> };
export type AssetDocument = { owner: string; assetId: string; pathname: string; contentType: string; size: number; createdAt: number };

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function shareKey(): Buffer {
  const secret = process.env.KNOTE_SESSION_SECRET?.trim() ?? '';
  if (secret.length < 32) throw new Error('KNOTE_SESSION_SECRET is not configured.');
  return Buffer.from(hkdfSync('sha256', Buffer.from(secret), Buffer.from('knote-share-v1'), Buffer.from('share-token'), 32));
}

function encryptShareToken(token: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', shareKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url');
}

function decryptShareToken(envelope: string): string | null {
  try {
    const payload = Buffer.from(envelope, 'base64url');
    if (payload.length < 29) return null;
    const decipher = createDecipheriv('aes-256-gcm', shareKey(), payload.subarray(0, 12));
    decipher.setAuthTag(payload.subarray(12, 28));
    return Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString('utf8');
  } catch { return null; }
}

function assetIdIsValid(value: unknown): value is string {
  return typeof value === 'string' && /^[\da-f-]{20,64}$/i.test(value);
}

function jsonBody(body: unknown): string {
  return JSON.stringify(body);
}

function jsonHeaders(): HeadersInit {
  return {
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'Content-Type': 'application/json; charset=utf-8',
  };
}

export interface ShareState { published: boolean; url: string | null }

export async function shareState(owner: string, pageId: string, origin: string): Promise<ShareState> {
  const share = await (await getDatabase()).collection<ShareDocument>('shares').findOne({ owner, pageId, revokedAt: { $exists: false } });
  const token = share ? decryptShareToken(share.encryptedToken) : null;
  return { published: Boolean(share), url: token ? `${origin}/p/${token}` : null };
}

/** Gives a page its public link, or returns the one it already has. Null when the page does not exist. */
export async function sharePage(owner: string, pageId: string, origin: string): Promise<ShareState | null> {
  const db = await getDatabase();
  if (!await db.collection<PageDocument>('pages').findOne({ owner, pageId })) return null;
  const shares = db.collection<ShareDocument>('shares');
  const existing = await shares.findOne({ owner, pageId, revokedAt: { $exists: false } });
  const token = (existing && decryptShareToken(existing.encryptedToken)) || randomBytes(32).toString('base64url');
  const now = Date.now();
  await shares.updateOne({ owner, pageId }, {
    $set: { tokenHash: tokenHash(token), encryptedToken: encryptShareToken(token), updatedAt: now },
    $setOnInsert: { owner, pageId, createdAt: now },
    $unset: { revokedAt: '' },
  }, { upsert: true });
  return { published: true, url: `${origin}/p/${token}` };
}

export async function stopSharingPage(owner: string, pageId: string): Promise<void> {
  await (await getDatabase()).collection<ShareDocument>('shares').updateOne({ owner, pageId, revokedAt: { $exists: false } }, { $set: { revokedAt: Date.now() } });
}

export async function getShare(request: Request, pageId: string): Promise<Response> {
  if (request.method !== 'GET') return cloudError('Método no permitido.', 405);
  const profile = await authenticatedProfile(request);
  if (isResponse(profile)) return profile;
  try { return cloudResponse(await shareState(profile.subject, pageId, new URL(request.url).origin)); } catch (error) {
    console.error('[KNote cloud] Share read failed', { errorType: error instanceof Error ? error.name : 'UnknownError' });
    return cloudError('No se pudo consultar el estado de publicación.', 503);
  }
}

export async function publishPage(request: Request, pageId: string): Promise<Response> {
  if (request.method !== 'POST') return cloudError('Método no permitido.', 405);
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const profile = await authenticatedProfile(request);
  if (isResponse(profile)) return profile;
  try {
    const share = await sharePage(profile.subject, pageId, new URL(request.url).origin);
    return share ? cloudResponse(share) : cloudError('La página ya no existe en la nube.', 404);
  } catch (error) {
    console.error('[KNote cloud] Publish failed', { errorType: error instanceof Error ? error.name : 'UnknownError' });
    return cloudError('No se pudo publicar la página.', 503);
  }
}

export async function unpublishPage(request: Request, pageId: string): Promise<Response> {
  if (request.method !== 'DELETE') return cloudError('Método no permitido.', 405);
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const profile = await authenticatedProfile(request);
  if (isResponse(profile)) return profile;
  try {
    await stopSharingPage(profile.subject, pageId);
    return cloudResponse({ published: false });
  } catch (error) {
    console.error('[KNote cloud] Unpublish failed', { errorType: error instanceof Error ? error.name : 'UnknownError' });
    return cloudError('No se pudo poner la página en privado.', 503);
  }
}

const entryPageTypes = new Set(['board', 'database', 'tasks']);

/** Descriptions can hold questions too, at any depth. */
function withoutAnswers(entries: unknown): unknown[] {
  return Array.isArray(entries) ? entries.map((entry: unknown) => !isRecord(entry) ? entry : {
    ...entry, ...(typeof entry.content === 'string' ? { content: hideSolutions(entry.content) } : {}), ...(Array.isArray(entry.subtasks) ? { subtasks: withoutAnswers(entry.subtasks) } : {}),
  }) : [];
}

/** Publishing a folder lists its pages; only those published on their own can be opened. */
async function publicChildren(db: Awaited<ReturnType<typeof getDatabase>>, share: ShareDocument) {
  const children = await db.collection<PageDocument>('pages').find({ owner: share.owner, 'page.parentId': share.pageId }, {
    projection: { pageId: 1, 'page.title': 1, 'page.type': 1, 'page.sortOrder': 1, 'page.createdAt': 1 },
  }).toArray();
  if (!children.length) return [];
  const shares = await db.collection<ShareDocument>('shares')
    .find({ owner: share.owner, pageId: { $in: children.map((child) => child.pageId) }, revokedAt: { $exists: false } }).toArray();
  const tokens = new Map(shares.map((child) => [child.pageId, decryptShareToken(child.encryptedToken)]));
  const order = ({ page }: PageDocument) => Number(page.sortOrder ?? page.createdAt) || 0;
  return children.sort((left, right) => order(left) - order(right)).map(({ pageId, page }) => {
    const token = tokens.get(pageId);
    return { title: page.title, type: withoutCalendarType(page).type, url: token ? `/p/${token}` : null };
  });
}

function referencesAsset(value: unknown, assetId: string): boolean {
  if (!isRecord(value)) return false;
  if (value.banner === `knote-asset:${assetId}`) return true;
  // Documents point to their images with an attribute; whiteboards, with the source of a file.
  if (typeof value.content === 'string' && (value.content.includes(`data-asset-id="${assetId}"`)
    || value.content.includes(`"knote-asset:${assetId}"`) || value.content.includes(`&quot;knote-asset:${assetId}&quot;`))) return true;
  if (isRecord(value.fields) && Object.values(value.fields).includes(`knote-asset:${assetId}`)) return true;
  return [value.entries, value.subtasks].some((items) => Array.isArray(items) && items.some((item) => referencesAsset(item, assetId)));
}

export async function getPublicPage(_request: Request, token: string): Promise<Response> {
  if (!/^[\da-zA-Z_-]{40,64}$/.test(token)) return cloudError('Página no disponible.', 404);
  try {
    const db = await getDatabase();
    const share = await db.collection<ShareDocument>('shares').findOne({ tokenHash: tokenHash(token), revokedAt: { $exists: false } });
    if (!share) return cloudError('Página no disponible.', 404);
    const document = await db.collection<PageDocument>('pages').findOne({ owner: share.owner, pageId: share.pageId });
    if (!document) return cloudError('Página no disponible.', 404);
    const { type, title, content, banner, entries, fields, views, database } = withoutCalendarType(document.page);
    return new Response(jsonBody({
      type, title, content: type === 'doc' || entryPageTypes.has(String(type)) || type === 'folder' ? hideSolutions(String(content ?? '')) : content, banner: type === 'whiteboard' || type === 'code' ? null : banner ?? null,
      ...(entryPageTypes.has(String(type)) ? { entries: withoutAnswers(entries), fields: fields ?? [], ...(views ? { views } : {}), ...(database ? { database } : {}) } : {}),
      ...(type === 'folder' ? { children: await publicChildren(db, share) } : {}),
    }), { headers: jsonHeaders() });
  } catch (error) {
    console.error('[KNote cloud] Public page read failed', { errorType: error instanceof Error ? error.name : 'UnknownError' });
    return cloudError('No se pudo cargar la página publicada.', 503);
  }
}

async function streamPrivateAsset(request: Request, asset: AssetDocument, headersExtra?: HeadersInit): Promise<Response> {
  try {
    const bytes = await loadImage(asset);
    if (!bytes) return cloudError('Imagen no disponible.', 404);
    const headers = new Headers({
      'Content-Type': asset.contentType,
      'Content-Length': String(asset.size),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Referrer-Policy': 'no-referrer',
    });
    new Headers(headersExtra).forEach((value, name) => headers.set(name, value));
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
    return new Response(new Uint8Array(bytes), { status: 200, headers });
  } catch {
    return cloudError('Imagen no disponible.', 404);
  }
}

/** An image of someone else's page can be seen by whoever that page is shared with. */
export async function sharedAsset(db: Awaited<ReturnType<typeof getDatabase>>, subject: string, assetId: string): Promise<AssetDocument | null> {
  const owners = await ownersSharingWith(db, subject);
  if (!owners.length) return null;
  for (const asset of await db.collection<AssetDocument>('assets').find({ assetId, owner: { $in: owners } }).toArray()) {
    const pageIds = await pagesSharedWith(db, subject, asset.owner);
    const pages = await db.collection<PageDocument>('pages').find({ owner: asset.owner, pageId: { $in: pageIds } }).toArray();
    if (pages.some(({ page }) => referencesAsset(page, assetId))) return asset;
  }
  return null;
}

/** Images added to a shared page are stored with the page, in its owner's space. */
async function assetOwner(request: Request, profile: KarmancosProfile): Promise<string | null> {
  const query = new URL(request.url).searchParams;
  if (!query.has('owner')) return profile.subject;
  return (await editablePage(await getDatabase(), profile, query.get('owner'), query.get('page')))?.owner ?? null;
}

export async function getPrivateAsset(request: Request, assetId: string): Promise<Response> {
  if (!['GET', 'HEAD'].includes(request.method)) return cloudError('Método no permitido.', 405);
  const profile = await authenticatedProfile(request);
  if (isResponse(profile)) return profile;
  if (!assetIdIsValid(assetId)) return cloudError('Imagen no disponible.', 404);
  try {
    const db = await getDatabase();
    const asset = await db.collection<AssetDocument>('assets').findOne({ owner: profile.subject, assetId })
      ?? await sharedAsset(db, profile.subject, assetId);
    if (!asset) return cloudError('Imagen no disponible.', 404);
    return streamPrivateAsset(request, asset);
  } catch (error) {
    console.error('[KNote cloud] Asset read failed', { errorType: error instanceof Error ? error.name : 'UnknownError' });
    return cloudError('No se pudo cargar la imagen.', 503);
  }
}

export async function getPublicAsset(_request: Request, token: string, assetId: string): Promise<Response> {
  if (!/^[\da-zA-Z_-]{40,64}$/.test(token) || !assetIdIsValid(assetId)) return cloudError('Imagen no disponible.', 404);
  try {
    const db = await getDatabase();
    const share = await db.collection<ShareDocument>('shares').findOne({ tokenHash: tokenHash(token), revokedAt: { $exists: false } });
    if (!share) return cloudError('Imagen no disponible.', 404);
    const [asset, page] = await Promise.all([
      db.collection<AssetDocument>('assets').findOne({ owner: share.owner, assetId }),
      db.collection<PageDocument>('pages').findOne({ owner: share.owner, pageId: share.pageId }),
    ]);
    if (!asset || !page) return cloudError('Imagen no disponible.', 404);
    if (!referencesAsset(page.page, assetId)) return cloudError('Imagen no disponible.', 404);
    return streamPrivateAsset(_request, asset, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow, noarchive' });
  } catch (error) {
    console.error('[KNote cloud] Public asset read failed', { errorType: error instanceof Error ? error.name : 'UnknownError' });
    return cloudError('No se pudo cargar la imagen.', 503);
  }
}

export async function checkAssets(request: Request): Promise<Response> {
  if (request.method !== 'POST') return cloudError('Método no permitido.', 405);
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const profile = await authenticatedProfile(request);
  if (isResponse(profile)) return profile;
  const body = await readJson(request);
  if (isResponse(body)) return body;
  if (!isRecord(body) || !Array.isArray(body.ids) || body.ids.length > 500 || !body.ids.every(assetIdIsValid)) return cloudError('La lista de imágenes no es válida.', 400);
  const owner = await assetOwner(request, profile);
  if (!owner) return cloudError('Ya no tienes acceso a esta página.', 403);
  const assets = await (await getDatabase()).collection<AssetDocument>('assets')
    .find({ owner, assetId: { $in: body.ids as string[] } }).toArray();
  const existing = await Promise.all(assets.map(async asset => await exists(asset) ? asset.assetId : null));
  return cloudResponse({ existing: existing.filter(Boolean) });
}

export async function handleAssetUpload(request: Request): Promise<Response> {
  if (request.method !== 'POST') return cloudError('Método no permitido.', 405);
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const profile = await authenticatedProfile(request);
  if (isResponse(profile)) return profile;
  const assetId = new URL(request.url).searchParams.get('id');
  if (!assetIdIsValid(assetId) || !request.body) return cloudError('Imagen no válida.', 400);
  const owner = await assetOwner(request, profile);
  if (!owner) return cloudError('Ya no tienes acceso a esta página.', 403);
  const bytes = await readBytes(request.body);
  if (!bytes) return cloudError('La imagen supera los 12 MB.', 413);
  const assets = (await getDatabase()).collection<AssetDocument>('assets');
  // A guest can add images to the owner's space, never replace one.
  if (owner !== profile.subject && await assets.findOne({ owner, assetId })) return cloudResponse({ registered: true });
  const metadata = await storeImage(owner, bytes, request.headers.get('content-type') ?? '');
  if (!metadata) return cloudError('Se requiere una imagen PNG, JPEG, GIF o WebP.', 400);
  await assets.updateOne({ owner, assetId }, {
    $set: metadata, $setOnInsert: { owner, assetId, createdAt: Date.now() },
  }, { upsert: true });
  return cloudResponse({ registered: true });
}

export async function handleSharingRoute(request: Request, path: string): Promise<Response | null> {
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'api' && parts[1] === 'shares' && parts.length === 3 && safeId(parts[2])) {
    if (request.method === 'GET') return getShare(request, parts[2]);
    if (request.method === 'POST') return publishPage(request, parts[2]);
    if (request.method === 'DELETE') return unpublishPage(request, parts[2]);
  }
  if (parts[0] === 'api' && parts[1] === 'public' && parts.length === 3) return getPublicPage(request, parts[2]);
  if (parts[0] === 'api' && parts[1] === 'public' && parts.length === 5 && parts[3] === 'assets') return getPublicAsset(request, parts[2], parts[4]);
  if (path === '/api/assets/upload') return handleAssetUpload(request);
  if (path === '/api/assets/check') return checkAssets(request);
  if (parts[0] === 'api' && parts[1] === 'assets' && parts.length === 3) return getPrivateAsset(request, parts[2]);
  return null;
}
