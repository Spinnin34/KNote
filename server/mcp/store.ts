import { randomUUID } from 'node:crypto';
import type { Db } from 'mongodb';
import { diffPage, OWNER_PAGE_FIELDS, SHARED_PAGE_FIELDS } from '../../src/domain/live/page-patch.js';
import type { LiveLibrary } from '../../src/domain/live/protocol.js';
import { sharedPageId, sharedPageRef } from '../../src/domain/live/shared-pages.js';
import { withoutCalendarType } from '../../src/domain/workspace/calendar-pages.js';
import type { DatabaseViewState, TodayTask, WorkspacePage, WorkspacePreferences } from '../../src/domain/workspace/types.js';
import { safePage, sameJson } from '../cloud-http.js';
import { stopSharingPage } from '../cloud-sharing.js';
import { defaultState, validateState, type StoredPage, type WorkspaceState } from '../cloud-workspace.js';
import type { KarmancosProfile } from '../karmancos-auth.js';
import { inOrder } from '../live-hub.js';
import { editablePage, forgetPageSharing, knownProfile, library, pageReplaced, personId, sharingChanged, workspaceChanged } from '../live.js';
import { getDatabase } from '../mongodb.js';
import { moveToTrash } from '../trash.js';
import { summarize } from './changes.js';
import { ToolError } from './errors.js';
import { MarkdownError } from './markdown.js';

export { ToolError };
export function isSafeError(error: unknown): error is Error {
  return error instanceof ToolError || error instanceof MarkdownError;
}

/** 'create' is what keys issued before there were levels allow: reading, and adding private documents. */
export type Access = 'read' | 'create' | 'edit' | 'full';
/** `agent` says which application is connected, so that the user can see it work. */
export interface Session { owner: string; access: Access; origin: string; agent?: { id: string; name: string } }

type HistoryDocument = {
  _id: string; owner: string; pageId: string; by: string; action: string; deleted: boolean;
  title: string; page: Record<string, unknown>; revision: number; createdAt: number; expiresAt: Date;
  /** The application that made the change, and what it did. Missing in the oldest ones. */
  agent?: string; added?: number; removed?: number; sample?: string[];
  /** First revision since which only this account's agents have changed the page. */
  streakFrom?: number;
};
export const HISTORY_DAYS = 30;
export const HISTORY_PER_PAGE = 50;
const CONTENT_LIMIT = 2_000_000;
export const pagesOf = (db: Db) => db.collection<StoredPage>('pages');
export const historyOf = (db: Db) => db.collection<HistoryDocument>('page_history');
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Pages are stored as they were sent, and calendars used to be a type of their own. */
const readable = (page: Record<string, unknown>): WorkspacePage => withoutCalendarType(page) as unknown as WorkspacePage;

export function profileOf(session: Session): Promise<KarmancosProfile> { return knownProfile(session.owner); }

export interface PageVersion { id: string; page: WorkspacePage; revision: number; mine: boolean }
interface Target { owner: string; pageId: string; mine: boolean }

/** Own pages by their id; those of other people by the id they have in the app, while they are shared. */
async function locate(session: Session, id: string): Promise<Target> {
  const shared = sharedPageRef(id);
  if (!shared) return { owner: session.owner, pageId: id, mine: true };
  if (session.access !== 'create') {
    const target = await editablePage(await getDatabase(), await profileOf(session), shared.owner, shared.page);
    if (target) return { ...target, mine: target.owner === session.owner };
  }
  throw new ToolError(`No tienes acceso a la página ${id}.`);
}
const missing = (id: string) => new ToolError(`No existe la página ${id}. Usa list_pages o search para encontrar su id.`);

export async function readPage(session: Session, id: string): Promise<PageVersion> {
  const { owner, pageId, mine } = await locate(session, id);
  const document = await pagesOf(await getDatabase()).findOne({ owner, pageId });
  if (!document) throw missing(id);
  return { id, page: readable(document.page), revision: document.revision, mine };
}

export async function ownPages(session: Session): Promise<WorkspacePage[]> {
  const documents = await pagesOf(await getDatabase()).find({ owner: session.owner }).toArray();
  return documents.map((document) => readable(document.page));
}
export async function liveLibrary(session: Session): Promise<LiveLibrary> {
  return await (await library(await profileOf(session))).json() as LiveLibrary;
}
/** Pages other people share with this account. */
export async function sharedPages(session: Session): Promise<WorkspacePage[]> {
  if (session.access === 'create') return [];
  const { shared } = await liveLibrary(session);
  return shared.map(({ owner, page, content }) => ({
    ...withoutCalendarType(content), id: `shared-${owner}-${page}`, parentId: content.parentId ? `shared-${owner}-${content.parentId}` : null,
  }));
}
export async function allPages(session: Session): Promise<WorkspacePage[]> {
  return (await Promise.all([ownPages(session), sharedPages(session)])).flat();
}

function checkPage(page: WorkspacePage): void {
  if (page.content.length > CONTENT_LIMIT) throw new ToolError('La página supera los 2 MB permitidos. Repártela en varias.');
  if (!safePage(page)) throw new ToolError('El resultado no es una página válida: revisa el título (máximo 500 caracteres) y el número de tareas.');
}

/** The latest change by an agent, when nobody has touched the page since. */
export async function lastChange(db: Db, stored: Pick<StoredPage, 'owner' | 'pageId' | 'revision'>, by: string): Promise<HistoryDocument | null> {
  const [last] = await historyOf(db).find({ owner: stored.owner, pageId: stored.pageId, revision: stored.revision - 1, by }, { projection: { page: 0 } }).sort({ createdAt: -1 }).limit(1).toArray();
  return last ?? null;
}

async function remember(db: Db, session: Session, stored: StoredPage, action: string, next: WorkspacePage | null): Promise<string> {
  const _id = randomUUID();
  const now = Date.now();
  const deleted = !next;
  const last = await lastChange(db, stored, session.owner);
  await historyOf(db).insertOne({
    _id, owner: stored.owner, pageId: stored.pageId, by: session.owner, action, deleted, title: String(stored.page.title ?? ''),
    page: stored.page, revision: stored.revision, createdAt: now, expiresAt: new Date(now + HISTORY_DAYS * 86_400_000),
    ...(session.agent ? { agent: session.agent.name } : {}), ...(next ? summarize(stored.page as unknown as WorkspacePage, next) : {}),
    streakFrom: last ? last.streakFrom ?? last.revision : stored.revision,
  });
  return _id;
}
async function prune(db: Db, owner: string, pageId: string): Promise<void> {
  const versions = await historyOf(db).find({ owner, pageId }, { projection: { _id: 1, createdAt: 1 } }).sort({ createdAt: -1 }).toArray();
  const old = versions.slice(HISTORY_PER_PAGE).map((version) => version._id);
  if (old.length) await historyOf(db).deleteMany({ _id: { $in: old } });
}

export interface Changed<T> { result: T; page: WorkspacePage; revision: number; versionId: string | null }

/**
 * Edits a page on its latest version. The previous one goes to the history, and whoever has it open sees the change.
 * With `expected`, a page that changed since it was read is left alone.
 */
export async function changePage<T>(session: Session, id: string, action: string, edit: (page: WorkspacePage) => T, expected?: number): Promise<Changed<T>> {
  const { owner, pageId, mine } = await locate(session, id);
  const db = await getDatabase();
  return inOrder(`${owner}\n${pageId}`, async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const current = await pagesOf(db).findOne({ owner, pageId });
      if (!current) throw missing(id);
      if (expected !== undefined && current.revision !== expected) {
        throw new ToolError(`La página cambió desde que la leíste (revisión ${current.revision}, esperabas ${expected}). Vuelve a leerla antes de editarla.`);
      }
      const before = readable(current.page);
      const page = clone(before);
      const result = edit(page);
      if (sameJson(before, clone(page))) return { result, page: before, revision: current.revision, versionId: null };
      if (!mine && diffPage(before, { ...page, updatedAt: before.updatedAt }, OWNER_PAGE_FIELDS.filter((field) => !(SHARED_PAGE_FIELDS as readonly string[]).includes(field)))) {
        throw new ToolError('Solo quien creó la página puede moverla o marcarla como favorita.');
      }
      page.updatedAt = Date.now();
      checkPage(page);
      const versionId = await remember(db, session, current, action, page);
      const revision = current.revision + 1;
      const written = await pagesOf(db).updateOne({ owner, pageId, revision: current.revision }, {
        $set: { page: clone(page) as unknown as Record<string, unknown>, revision, updatedAt: page.updatedAt },
      });
      if (!written.matchedCount) { await historyOf(db).deleteOne({ _id: versionId }); continue; }
      await prune(db, owner, pageId);
      void pageReplaced(owner, pageId, revision);
      if ((before.parentId ?? null) !== page.parentId) void sharingChanged(owner);
      workspaceChanged(owner);
      return { result, page, revision, versionId };
    }
    throw new ToolError('La página está cambiando en este momento. Vuelve a intentarlo.');
  });
}

/** `revisions` go on counting from where a page that comes back was. */
export async function insertPages(session: Session, pages: WorkspacePage[], revisions: ReadonlyMap<string, number> = new Map()): Promise<void> {
  pages.forEach(checkPage);
  const db = await getDatabase();
  for (const page of pages) {
    await pagesOf(db).insertOne({ owner: session.owner, pageId: page.id, page: clone(page) as unknown as Record<string, unknown>, revision: revisions.get(page.id) ?? 1, updatedAt: page.updatedAt });
  }
  await sharingChanged(session.owner);
  workspaceChanged(session.owner);
}

/** Deletes own pages. Each one can be brought back from the history, or by the user from the trash. */
export async function deletePages(session: Session, ids: readonly string[]): Promise<{ id: string; title: string; versionId: string }[]> {
  const db = await getDatabase();
  const { owner } = session;
  const deleted: { id: string; title: string; versionId: string }[] = [];
  for (const pageId of ids) {
    await inOrder(`${owner}\n${pageId}`, async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const current = await pagesOf(db).findOne({ owner, pageId });
        if (!current) return;
        const versionId = await remember(db, session, current, 'delete_pages', null);
        await moveToTrash(db, current, session.agent?.name);
        const { deletedCount } = await pagesOf(db).deleteOne({ owner, pageId, revision: current.revision });
        if (!deletedCount) { await historyOf(db).deleteOne({ _id: versionId }); continue; }
        await stopSharingPage(owner, pageId);
        await forgetPageSharing(owner, pageId);
        deleted.push({ id: pageId, title: String(current.page.title ?? ''), versionId });
        return;
      }
      throw new ToolError(`La página ${pageId} está cambiando en este momento. Vuelve a intentarlo.`);
    });
  }
  if (deleted.length) workspaceChanged(owner);
  return deleted;
}

export async function pageHistory(session: Session, id: string | undefined, limit: number) {
  const db = await getDatabase();
  const target = id === undefined ? { owner: session.owner }
    // On someone else's page, only what this account's agents replaced.
    : await locate(session, id).then(({ owner, pageId, mine }) => ({ owner, pageId, ...(mine ? {} : { by: session.owner }) }));
  const versions = await historyOf(db).find(target, { projection: { page: 0 } }).sort({ createdAt: -1 }).limit(limit).toArray();
  const current = new Map((await pagesOf(db).find({ owner: { $in: [...new Set(versions.map((version) => version.owner))] }, pageId: { $in: [...new Set(versions.map((version) => version.pageId))] } }, { projection: { owner: 1, pageId: 1, revision: 1 } }).toArray())
    .map((document) => [`${document.owner}\n${document.pageId}`, document.revision]));
  const newer = new Map<string, number>();
  return versions.map(({ _id, owner, pageId, title, action, agent, added, removed, sample, deleted, revision, createdAt }) => {
    const key = `${owner}\n${pageId}`;
    const following = newer.get(key) ?? current.get(key);
    newer.set(key, revision);
    return {
      versionId: _id, pageId, title, replacedBy: action, ...(agent ? { by: agent } : {}), deleted, revision, savedAt: new Date(createdAt).toISOString(),
      ...(added === undefined ? {} : { changed: `+${added} -${removed}`, lines: sample }),
      // Changes by hand have no version of their own, but they leave a gap.
      ...(!deleted && following !== undefined && following !== revision + 1 ? { editedByHandAfter: true } : {}),
    };
  });
}

/** A version this account may see: of its own pages, or one its agents replaced on a page that is still shared with it. */
export async function readVersion(session: Session, versionId: string): Promise<{ pageId: string; page: WorkspacePage; savedAt: number }> {
  const version = await historyOf(await getDatabase()).findOne({ _id: versionId });
  if (!version || (version.owner !== session.owner && version.by !== session.owner)) throw new ToolError('Esa versión no existe o ya ha caducado (se guardan 30 días).');
  const pageId = version.owner === session.owner ? version.pageId : sharedPageId({ owner: personId(version.owner), page: version.pageId });
  if (version.owner !== session.owner) await locate(session, pageId);
  return { pageId, page: readable(version.page), savedAt: version.createdAt };
}

/** Fills a page with an earlier one, keeping nothing of what it had. */
export function replacePage(page: WorkspacePage, saved: WorkspacePage, place: Pick<WorkspacePage, 'parentId' | 'sortOrder'>): void {
  for (const key of Object.keys(page)) delete (page as unknown as Record<string, unknown>)[key];
  Object.assign(page, clone(saved), { parentId: place.parentId });
  if (place.sortOrder === undefined) delete page.sortOrder; else page.sortOrder = place.sortOrder;
}

/** Puts a page back as it was. What it had until now goes to the history too, so this can also be undone. */
export async function restoreVersion(session: Session, versionId: string): Promise<{ id: string; title: string; recreated: boolean }> {
  const db = await getDatabase();
  const version = await historyOf(db).findOne({ _id: versionId });
  if (!version || (version.owner !== session.owner && version.by !== session.owner)) throw new ToolError('Esa versión no existe o ya ha caducado (se guardan 30 días).');
  const saved = readable(version.page);
  if (version.owner !== session.owner) {
    const id = sharedPageId({ owner: personId(version.owner), page: version.pageId });
    await changePage(session, id, 'restore_version', (page) => {
      const [source, target] = [clone(saved), page] as unknown as Record<string, unknown>[];
      for (const key of SHARED_PAGE_FIELDS) { if (source[key] === undefined) delete target[key]; else target[key] = source[key]; }
    });
    return { id, title: saved.title, recreated: false };
  }
  if (await pagesOf(db).findOne({ owner: session.owner, pageId: version.pageId })) {
    await changePage(session, version.pageId, 'restore_version', (page) => {
      // The page stays where it is now: its old folder may be gone.
      replacePage(page, saved, { parentId: page.parentId, sortOrder: page.sortOrder });
    });
    return { id: version.pageId, title: saved.title, recreated: false };
  }
  const parent = saved.parentId && await pagesOf(db).findOne({ owner: session.owner, pageId: saved.parentId });
  await insertPages(session, [{ ...clone(saved), parentId: parent ? saved.parentId : null, updatedAt: Date.now() }], new Map([[version.pageId, version.revision + 1]]));
  return { id: version.pageId, title: saved.title, recreated: true };
}

export interface SpaceState { todayTasks: TodayTask[]; preferences: WorkspacePreferences; databaseViewStates: Record<string, DatabaseViewState> }

export async function readState(session: Session): Promise<SpaceState> {
  const stored = await (await getDatabase()).collection<WorkspaceState>('user_state').findOne({ owner: session.owner }) ?? defaultState(session.owner);
  const { todayTasks, preferences, databaseViewStates } = stored;
  return clone({ todayTasks, preferences, databaseViewStates }) as unknown as SpaceState;
}

/** Today's list, the look of the space and the views of its tables live together, apart from the pages. */
export async function changeState<T>(session: Session, edit: (state: SpaceState) => T): Promise<T> {
  const { owner } = session;
  const states = (await getDatabase()).collection<WorkspaceState>('user_state');
  return inOrder(`${owner}\nstate`, async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const current = await states.findOne({ owner });
      const { todayTasks, preferences, databaseViewStates } = current ?? defaultState(owner);
      const before = clone({ todayTasks, preferences, databaseViewStates });
      const next = clone(before) as unknown as SpaceState;
      const result = edit(next);
      if (sameJson(before, clone(next))) return result;
      if (!validateState(next)) throw new ToolError('El resultado no es válido: la lista de hoy admite 500 tareas de hasta 500 caracteres.');
      const value = clone(next) as unknown as Pick<WorkspaceState, 'todayTasks' | 'preferences' | 'databaseViewStates'>;
      const now = Date.now();
      if (current) {
        const { matchedCount } = await states.updateOne({ owner, revision: current.revision }, { $set: { ...value, revision: current.revision + 1, updatedAt: now } });
        if (!matchedCount) continue;
      } else {
        try { await states.insertOne({ owner, ...value, revision: 1, updatedAt: now }); }
        catch (error) { if ((error as { code?: number }).code === 11000) continue; throw error; }
      }
      workspaceChanged(owner);
      return result;
    }
    throw new ToolError('El espacio está cambiando en este momento. Vuelve a intentarlo.');
  });
}
