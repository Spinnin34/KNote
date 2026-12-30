import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { readBytes } from '../asset-store.js';
import { cloudError, cloudResponse } from '../cloud-http.js';
import { addShapes, readScene } from './board.js';
import { findField } from './database.js';
import { ENTRY_PAGES, findEntry, updateEntry } from './entries.js';
import { ASSET, saveImage, type Picture } from './images.js';
import { blocksContent, contentBlocks, markdownToHtml, RICH_PREFIX } from './markdown.js';
import { changePage, isSafeError, readPage, ToolError, type Session } from './store.js';
import type { WorkspacePage } from '../../src/domain/workspace/types.js';

/** Where a picture goes once it is stored. */
export interface Placement {
  pageId?: string; placement: 'end' | 'cover' | 'none'; entryId?: string; field?: string; after?: number; revision?: number; alt: string; caption?: string; width?: number;
}
const MINUTES = 15;

/** Says what is wrong before anything is uploaded. */
function review(page: WorkspacePage, { placement, entryId, field, after, revision }: Placement): void {
  const name = `«${page.title.trim() || 'Sin título'}»`;
  if (placement !== 'end' && (entryId || field || after !== undefined)) throw new ToolError('entryId, field y after dicen dónde se coloca la imagen: úsalos con placement end.');
  if (placement === 'cover' && ['code', 'whiteboard'].includes(page.type)) throw new ToolError('El código y las pizarras no tienen portada.');
  if (placement !== 'end') return;
  if (field && !entryId) throw new ToolError('«field» necesita también «entryId»: la tarea o fila que lleva la imagen.');
  if (after !== undefined && (field || (!entryId && page.type !== 'doc'))) throw new ToolError('«after» solo sirve en un documento o en la descripción de una tarea.');
  if (after !== undefined && revision === undefined) throw new ToolError('Para usar «after» pasa también la «revision» que devolvió read_page: así la imagen no acaba en otro sitio.');
  if (entryId) {
    const { entry } = findEntry(page, entryId);
    if (field && findField(page, field).type !== 'image') throw new ToolError(`«${field}» no es una propiedad de imagen. Créala con update_database, o deja «field» fuera para ponerla en la descripción.`);
    if (after !== undefined) insert(entry.content ?? '', '', after);
    return;
  }
  if (ENTRY_PAGES.has(page.type)) throw new ToolError(`${name} es de tipo ${page.type}: di en qué tarea o fila va con «entryId», o usa placement cover para la portada.`);
  if (!['doc', 'whiteboard'].includes(page.type)) throw new ToolError(`${name} es de tipo ${page.type} y no lleva imágenes dentro.`);
  if (after !== undefined) insert(page.content, '', after);
}

function insert(content: string, markdown: string, after?: number): string {
  const blocks = contentBlocks(content).map(({ html }) => ({ html }));
  if (after !== undefined && after > blocks.length) throw new ToolError(`No existe el bloque ${after}. Hay ${blocks.length}.`);
  blocks.splice(after ?? blocks.length, 0, ...contentBlocks(RICH_PREFIX + markdownToHtml(markdown)).map(({ html }) => ({ html })));
  return blocksContent(blocks);
}

export async function checkPlacement(session: Session, where: Placement): Promise<void> {
  if (where.pageId !== undefined) { review((await readPage(session, where.pageId)).page, where); return; }
  if (where.placement === 'cover' || where.entryId || where.field || where.after !== undefined) throw new ToolError('Di en qué página va la imagen con «pageId».');
}

/** Stores a picture and puts it in its place. */
export async function placeImage(session: Session, where: Placement, bytes: Buffer): Promise<Record<string, unknown>> {
  await checkPlacement(session, where);
  const picture = await saveImage(session, where.pageId, bytes);
  const image = ASSET + picture.assetId;
  const stored = { image, width: picture.width, height: picture.height };
  if (where.pageId === undefined || where.placement === 'none') return { ...stored, placed: false };
  const { result, versionId } = await changePage(session, where.pageId, 'upload_image', (page) => { review(page, where); return put(page, where, image, picture); }, where.revision);
  return { ...stored, placed: true, ...result, ...(versionId ? { undoWith: versionId } : {}) };
}
function put(page: WorkspacePage, { placement, entryId, field, after, alt, caption, width }: Placement, image: string, picture: Picture): Record<string, unknown> {
  if (placement === 'cover') { page.banner = image; return {}; }
  if (entryId && field) { updateEntry(page, entryId, { fields: { [field]: image } }); return {}; }
  if (page.type === 'whiteboard') {
    const scene = readScene(page.content);
    const [id] = addShapes(scene, [{ type: 'image', image, ...(caption ? { text: caption } : {}) }], 'down', new Map([[image, picture]]));
    page.content = JSON.stringify({ ...scene, appState: scene.appState ?? {}, files: scene.files ?? {} });
    return { shapeId: id };
  }
  const clean = (value: string) => value.replace(/[[\]|\\\n"]/g, ' ');
  const markdown = `![${clean(alt)}${width ? `|${width}` : ''}](${image}${caption ? ` "${clean(caption)}"` : ''})`;
  const target = entryId ? findEntry(page, entryId).entry : page;
  target.content = insert(target.content ?? '', markdown, after);
  return {};
}

// ---- Files that are on the computer of whoever is connected: they do not fit in a message, so they are sent apart.

function uploadKey(): Buffer {
  const secret = process.env.KNOTE_SESSION_SECRET?.trim() ?? '';
  if (secret.length < 32) throw new Error('KNOTE_SESSION_SECRET is not configured.');
  return Buffer.from(hkdfSync('sha256', Buffer.from(secret), Buffer.from('knote-upload-v1'), Buffer.from('upload-ticket'), 32));
}
interface Ticket { session: Pick<Session, 'owner' | 'access'>; where: Placement; expires: number }

/** An address that stores one kind of thing, in one place, for a few minutes. What it says inside travels encrypted. */
export function uploadAddress(session: Session, where: Placement): { url: string; expires: string } {
  const expires = Date.now() + MINUTES * 60_000;
  const ticket: Ticket = { session: { owner: session.owner, access: session.access }, where, expires };
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', uploadKey(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(ticket), 'utf8'), cipher.final()]);
  return { url: `${session.origin}/api/mcp/upload/${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')}`, expires: new Date(expires).toISOString() };
}
function readTicket(value: string): Ticket | null {
  try {
    const bytes = Buffer.from(value, 'base64url');
    if (bytes.length < 29) return null;
    const decipher = createDecipheriv('aes-256-gcm', uploadKey(), bytes.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(bytes.subarray(12, 28));
    const ticket = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')) as Ticket;
    return ticket.expires > Date.now() ? ticket : null;
  } catch { return null; }
}

export async function handleUpload(request: Request, value: string): Promise<Response> {
  if (!['PUT', 'POST'].includes(request.method)) return cloudError('Usa PUT con el archivo como cuerpo de la petición.', 405);
  const ticket = readTicket(value);
  if (!ticket) return cloudError('Esta dirección no es válida o ha caducado. Pide otra con upload_image.', 401);
  if (!request.body) return cloudError('Falta el archivo: envíalo como cuerpo de la petición.', 400);
  const bytes = await readBytes(request.body);
  if (!bytes) return cloudError('La imagen supera los 12 MB.', 413);
  try {
    return cloudResponse(await placeImage({ ...ticket.session, origin: new URL(request.url).origin }, ticket.where, bytes));
  } catch (error) {
    if (isSafeError(error)) return cloudError(error.message, 400);
    throw error;
  }
}
