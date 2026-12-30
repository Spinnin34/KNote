import { randomUUID } from 'node:crypto';
import type { Db } from 'mongodb';
import { descendantPageIds } from '../../src/domain/workspace/page-order.js';
import type { WorkspacePage } from '../../src/domain/workspace/types.js';
import { sameJson } from '../cloud-http.js';
import type { StoredPage } from '../cloud-workspace.js';
import { inOrder } from '../live-hub.js';
import { getDatabase } from '../mongodb.js';
import { comparePages } from './changes.js';
import { ToolError } from './errors.js';
import { changePage, clone, HISTORY_DAYS, HISTORY_PER_PAGE, historyOf, insertPages, isSafeError, lastChange, pagesOf, replacePage, type Session } from './store.js';

/** A named moment of several pages, like a commit of the whole folder. The pages themselves are stored once, however many checkpoints have them. */
interface Checkpoint {
  _id: string; owner: string; name: string; note?: string; agent?: string; whole: boolean; createdAt: number; expiresAt: Date;
  pages: { pageId: string; title: string; revision: number; snapshot: string }[];
}
interface Snapshot { _id: string; owner: string; pageId: string; revision: number; updatedAt: number; page: Record<string, unknown>; expiresAt: Date }

export const CHECKPOINTS = 20;
const AT_ONCE = 10;
const checkpointsOf = (db: Db) => db.collection<Checkpoint>('checkpoints');
const snapshotsOf = (db: Db) => db.collection<Snapshot>('checkpoint_pages');
const expiry = (now: number) => new Date(now + HISTORY_DAYS * 86_400_000);
const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
const named = (title: unknown) => String(title ?? '').trim() || 'Sin título';
const asPage = (document: { page: Record<string, unknown> }) => document.page as unknown as WorkspacePage;

async function ownDocuments(db: Db, session: Session): Promise<StoredPage[]> { return pagesOf(db).find({ owner: session.owner }).toArray(); }

/** The pages named, with everything inside the folders. */
function scope(pages: readonly WorkspacePage[], ids: readonly string[]): Set<string> {
  const chosen = new Set<string>();
  for (const id of ids) {
    chosen.add(id);
    for (const inside of descendantPageIds(pages, id)) chosen.add(inside);
  }
  return chosen;
}

async function save(db: Db, session: Session, documents: readonly StoredPage[], { name, note, whole }: { name: string; note?: string; whole: boolean }) {
  const { owner } = session;
  return inOrder(`${owner}\ncheckpoints`, async () => {
    const now = Date.now();
    const known = new Map((await snapshotsOf(db).find({ owner }, { projection: { page: 0 } }).toArray()).map((item) => [`${item.pageId}\n${item.revision}\n${item.updatedAt}`, item._id]));
    const pages: Checkpoint['pages'] = [];
    const reused: string[] = [];
    for (let at = 0; at < documents.length; at += AT_ONCE) {
      pages.push(...await Promise.all(documents.slice(at, at + AT_ONCE).map(async ({ pageId, page, revision, updatedAt }) => {
        let snapshot = known.get(`${pageId}\n${revision}\n${updatedAt}`);
        if (snapshot) reused.push(snapshot);
        else {
          snapshot = randomUUID();
          await snapshotsOf(db).insertOne({ _id: snapshot, owner, pageId, revision, updatedAt, page, expiresAt: expiry(now) });
        }
        return { pageId, title: named(page.title), revision, snapshot };
      })));
    }
    if (reused.length) await snapshotsOf(db).updateMany({ owner, _id: { $in: reused } }, { $set: { expiresAt: expiry(now) } });
    const checkpoint: Checkpoint = { _id: randomUUID(), owner, name, ...(note ? { note } : {}), ...(session.agent ? { agent: session.agent.name } : {}), whole, createdAt: now, expiresAt: expiry(now), pages };
    await checkpointsOf(db).insertOne(checkpoint);

    const all = await checkpointsOf(db).find({ owner }).sort({ createdAt: -1 }).toArray();
    const dropped = all.slice(CHECKPOINTS);
    if (dropped.length) await checkpointsOf(db).deleteMany({ owner, _id: { $in: dropped.map((item) => item._id) } });
    const used = new Set(all.slice(0, CHECKPOINTS).flatMap((item) => item.pages.map((page) => page.snapshot)));
    const unused = [...known.values()].filter((id) => !used.has(id));
    if (unused.length) await snapshotsOf(db).deleteMany({ owner, _id: { $in: unused } });
    return { checkpoint, dropped: dropped.map((item) => item.name) };
  });
}

export async function saveCheckpoint(session: Session, { name, note, ids }: { name: string; note?: string; ids?: readonly string[] }) {
  const db = await getDatabase();
  const documents = await ownDocuments(db, session);
  const missing = ids?.find((id) => !documents.some((document) => document.pageId === id));
  if (missing) throw new ToolError(`No existe la página ${missing} en el espacio de esta cuenta. Los puntos de guardado solo incluyen páginas propias.`);
  const wanted = ids && scope(documents.map(asPage), ids);
  const chosen = wanted ? documents.filter((document) => wanted.has(document.pageId)) : documents;
  if (!chosen.length) throw new ToolError('No hay ninguna página que guardar.');
  const { checkpoint, dropped } = await save(db, session, chosen, { name, note, whole: !ids });
  return { checkpoint: checkpoint._id, name, pages: chosen.length, savedAt: new Date(checkpoint.createdAt).toISOString(), keptUntil: checkpoint.expiresAt.toISOString().slice(0, 10), ...(dropped.length ? { dropped } : {}) };
}

export async function listCheckpoints(session: Session) {
  const found = await checkpointsOf(await getDatabase()).find({ owner: session.owner }).sort({ createdAt: -1 }).toArray();
  return found.map(({ _id, name, note, agent, whole, createdAt, pages }) => ({
    checkpoint: _id, name, ...(note ? { note } : {}), ...(agent ? { by: agent } : {}), savedAt: new Date(createdAt).toISOString(), pages: pages.length, ...(whole ? { wholeWorkspace: true } : {}),
  }));
}

/** By its id or by its name. With several of the same name, the latest. */
async function findCheckpoint(db: Db, session: Session, wanted: string): Promise<Checkpoint | null> {
  const all = await checkpointsOf(db).find({ owner: session.owner }).sort({ createdAt: -1 }).toArray();
  return all.find((item) => item._id === wanted) ?? all.find((item) => fold(item.name) === fold(wanted)) ?? null;
}
async function requireCheckpoint(db: Db, session: Session, wanted: string): Promise<Checkpoint> {
  const found = await findCheckpoint(db, session, wanted);
  if (found) return found;
  const names = (await listCheckpoints(session)).map((item) => `«${item.name}»`);
  throw new ToolError(`No existe el punto de guardado «${wanted}». ${names.length ? `Hay: ${names.join(', ')}.` : 'Todavía no hay ninguno: se crean con save_checkpoint.'}`);
}

/** How a page was in a checkpoint, or null when that name is not of a checkpoint. */
export async function pageInCheckpoint(session: Session, wanted: string, pageId: string): Promise<WorkspacePage | null> {
  const db = await getDatabase();
  const checkpoint = await findCheckpoint(db, session, wanted);
  if (!checkpoint) return null;
  const item = checkpoint.pages.find((page) => page.pageId === pageId);
  const snapshot = item && await snapshotsOf(db).findOne({ _id: item.snapshot, owner: session.owner });
  if (!snapshot) throw new ToolError(`La página ${pageId} no estaba en el punto de guardado «${checkpoint.name}».`);
  return asPage(snapshot);
}

interface Target { pageId: string; page: WorkspacePage; revision: number; incomplete?: boolean }
interface Moment { name: string; at: number; targets: Target[]; whole: boolean }

/** How the pages were at a checkpoint. */
async function atCheckpoint(db: Db, session: Session, wanted: string): Promise<Moment> {
  const checkpoint = await requireCheckpoint(db, session, wanted);
  const snapshots = new Map((await snapshotsOf(db).find({ owner: session.owner, _id: { $in: checkpoint.pages.map((page) => page.snapshot) } }).toArray()).map((item) => [item._id, item]));
  const targets = checkpoint.pages.flatMap(({ pageId, revision, snapshot }) => { const saved = snapshots.get(snapshot); return saved ? [{ pageId, revision, page: asPage(saved) }] : []; });
  return { name: checkpoint.name, at: checkpoint.createdAt, targets, whole: checkpoint.whole };
}
/** How the pages were before the first change agents made from a moment on. */
async function atMoment(db: Db, session: Session, at: number): Promise<Moment> {
  const versions = await historyOf(db).find({ owner: session.owner }, { projection: { page: 0 } }).sort({ createdAt: 1 }).toArray();
  const byPage = new Map<string, typeof versions>();
  for (const version of versions) byPage.set(version.pageId, [...byPage.get(version.pageId) ?? [], version]);
  const firsts = [...byPage.values()].flatMap((all) => {
    const first = all.find((version) => version.by === session.owner && version.createdAt >= at);
    return first ? [{ id: first._id, incomplete: all.length >= HISTORY_PER_PAGE && all[0] === first }] : [];
  });
  const saved = new Map((await historyOf(db).find({ _id: { $in: firsts.map((item) => item.id) } }).toArray()).map((version) => [version._id, version]));
  const targets = firsts.flatMap(({ id, incomplete }): Target[] => {
    const version = saved.get(id);
    // What did not exist then is left alone: it is reported, not deleted.
    if (!version || Number(version.page.createdAt) >= at) return [];
    return [{ pageId: version.pageId, revision: version.revision, page: asPage(version), ...(incomplete ? { incomplete } : {}) }];
  });
  return { name: new Date(at).toISOString(), at, targets, whole: true };
}

/** The same content, whatever the order it was written in and whenever that was. */
function sameContent(left: WorkspacePage, right: WorkspacePage): boolean {
  const sorted = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sorted);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, sorted(item)]));
  };
  return sameJson(sorted({ ...left, updatedAt: 0 }), sorted({ ...right, updatedAt: 0 }));
}
async function newest(db: Db, session: Session, pageId: string) {
  const [last] = await historyOf(db).find({ owner: session.owner, pageId }, { projection: { page: 0 } }).sort({ createdAt: -1 }).limit(1).toArray();
  return last;
}

export interface Rewind { checkpoint?: string; since?: string; ids?: readonly string[]; overUserEdits: boolean; preview: boolean }

/** What a page or a group of them looked like at a moment, against what they look like now. */
async function survey(db: Db, session: Session, { checkpoint, since, ids }: Pick<Rewind, 'checkpoint' | 'since' | 'ids'>) {
  if (Boolean(checkpoint) === Boolean(since)) throw new ToolError('Indica a dónde volver: «checkpoint» o «since», uno de los dos.');
  const moment = checkpoint ? await atCheckpoint(db, session, checkpoint) : await atMoment(db, session, Date.parse(since!));
  const documents = await ownDocuments(db, session);
  const now = new Map(documents.map((document) => [document.pageId, document]));
  const known = [...documents.map(asPage), ...moment.targets.filter((target) => !now.has(target.pageId)).map((target) => target.page)];
  const wanted = ids && scope(known, ids);
  if (wanted) for (const target of moment.targets) if (ids.includes(target.page.parentId ?? '')) wanted.add(target.pageId);
  const targets = moment.targets.filter((target) => !wanted || wanted.has(target.pageId));
  const lost = ids?.find((id) => !known.some((page) => page.id === id));
  if (lost) throw new ToolError(`No existe la página ${lost} ni ahora ni en ese momento.`);

  const different = await Promise.all(targets.map(async (target) => {
    const current = now.get(target.pageId);
    // A page the user deleted does not come back on its own.
    if (!current) { const last = await newest(db, session, target.pageId); return { ...target, current: null, byHand: !(last?.deleted && last.by === session.owner) }; }
    if (sameContent(asPage(current), target.page)) return null;
    const last = await lastChange(db, current, session.owner);
    return { ...target, current, byHand: !last || (last.streakFrom ?? last.revision) > target.revision };
  }));
  const createdSince = documents.filter((document) => Number(document.page.createdAt) >= moment.at && !moment.targets.some((target) => target.pageId === document.pageId) && (!wanted || wanted.has(document.pageId)));
  return { moment, documents, different: different.filter((item) => item !== null), createdSince: createdSince.map((document) => ({ id: document.pageId, title: named(document.page.title) })) };
}
const difference = (before: WorkspacePage, after: WorkspacePage) => { const { added, removed } = comparePages(before, after); return `+${added} -${removed}`; };

/** Which pages have changed since a checkpoint, and how much. */
export async function sinceCheckpoint(session: Session, checkpoint: string) {
  const { moment, different, createdSince } = await survey(await getDatabase(), session, { checkpoint });
  return {
    from: moment.name, savedAt: new Date(moment.at).toISOString(),
    pages: different.map(({ pageId, page, current, byHand }) => ({ id: pageId, title: named(page.title), ...(current ? { changed: difference(page, asPage(current)) } : { deleted: true }), ...(byHand ? { byHand: true } : {}) })),
    createdSince,
  };
}

/** Takes pages back to how they were. What they have now is saved first as another checkpoint, so that this can also be undone. */
export async function goBack(session: Session, options: Rewind) {
  const db = await getDatabase();
  const { moment, documents, different, createdSince } = await survey(db, session, options);
  const skipped = different.filter((item) => item.byHand && !options.overUserEdits);
  const chosen = different.filter((item) => !skipped.includes(item));
  const report = {
    to: moment.name,
    ...(skipped.length ? { skipped: skipped.map(({ pageId, page }) => ({ id: pageId, title: named(page.title), reason: 'The user also edited or deleted it by hand afterwards. Ask before repeating with overUserEdits' })) } : {}),
    ...(createdSince.length ? { createdSince } : {}),
    ...(chosen.some((item) => item.incomplete) ? { notes: [`Some pages have more than ${HISTORY_PER_PAGE} changes since then, and the first ones are no longer stored: ${chosen.filter((item) => item.incomplete).map((item) => named(item.page.title)).join(', ')}`] } : {}),
  };
  if (options.preview) return { preview: true, ...report, wouldChange: chosen.map(({ pageId, page, current }) => ({ id: pageId, title: named(page.title), ...(current ? { changes: difference(asPage(current), page) } : { comesBack: true }) })) };
  if (!chosen.length) return { ...report, restored: [] };

  const present = chosen.flatMap((item) => (item.current ? [item.current] : []));
  const backup = present.length ? (await save(db, session, present, { name: `Antes de volver a «${moment.name}»`.slice(0, 120), whole: false })).checkpoint : null;

  // Pages also go back to their folder, unless it is gone or that would put a folder inside itself.
  const parents = new Map(documents.map((document) => [document.pageId, asPage(document).parentId ?? null]));
  const back = new Set(chosen.map((item) => item.pageId));
  for (const { pageId, current } of chosen) if (!current) parents.set(pageId, null);
  for (const { pageId, page } of chosen) {
    const wanted = page.parentId ?? null;
    if (wanted !== null && !parents.has(wanted) && !back.has(wanted)) continue;
    let above = wanted;
    const seen = new Set<string>();
    while (above !== null && above !== pageId && !seen.has(above)) { seen.add(above); above = parents.get(above) ?? null; }
    if (above !== pageId) parents.set(pageId, wanted);
  }
  const place = (item: { pageId: string; page: WorkspacePage }) => ({ parentId: parents.get(item.pageId) ?? null, sortOrder: item.page.sortOrder });

  const gone = chosen.filter((item) => !item.current);
  const revisions = new Map<string, number>();
  for (const { pageId } of gone) {
    const last = await newest(db, session, pageId);
    if (last) revisions.set(pageId, last.revision + 1);
  }
  if (gone.length) await insertPages(session, gone.map((item) => { const page = clone(item.page); replacePage(page, item.page, place(item)); page.updatedAt = Date.now(); return page; }), revisions);
  const restored = gone.map(({ pageId, page }) => ({ id: pageId, title: named(page.title), recreated: true }));
  const failed: { id: string; title: string; reason: string }[] = [];
  for (const item of chosen) {
    if (!item.current) continue;
    const entry = { id: item.pageId, title: named(item.page.title) };
    try {
      await changePage(session, item.pageId, 'go_back', (page) => { replacePage(page, item.page, place(item)); }, item.current.revision);
      restored.push(entry as typeof restored[number]);
    } catch (error) {
      if (!isSafeError(error)) throw error;
      failed.push({ ...entry, reason: error.message });
    }
  }
  return { ...report, restored, ...(failed.length ? { failed } : {}), ...(backup ? { undoWith: backup._id } : {}) };
}
