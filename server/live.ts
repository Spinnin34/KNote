import { createHash, randomUUID } from 'node:crypto';
import type { Collection, Db } from 'mongodb';
import { applyPagePatch, OWNER_PAGE_FIELDS, SHARED_PAGE_FIELDS, type PagePatch } from '../src/domain/live/page-patch.js';
import type { DraftUpdate } from '../src/domain/live/board-drafts.js';
import { LIVE_CLIENT_HEADER } from '../src/domain/live/protocol.js';
import type { LiveCursor, LivePointer, LiveEvent, LiveInvitation, LiveLibrary, LiveMember, LivePerson, LiveSharedPage } from '../src/domain/live/protocol.js';
import type { WorkspacePage } from '../src/domain/workspace/types.js';
import { authenticatedProfile, cloudError, cloudResponse, isRecord, isResponse, readJson, requireSameOrigin, safeId, safePage } from './cloud-http.js';
import type { KarmancosProfile } from './karmancos-auth.js';
import { inOrder, liveConnections, recentAgents, sendTo, type LiveConnection, type LiveInput } from './live-hub.js';
import { getDatabase } from './mongodb.js';

type PersonDocument = { _id: string; subject: string; username: string | null; usernameKey: string | null; name: string; picture: string | null; seenAt: number };
type CollaboratorDocument = { _id: string; owner: string; pageId: string; member: string; status: 'pending' | 'accepted'; createdAt: number };
type StoredPage = { owner: string; pageId: string; page: Record<string, unknown>; revision: number; updatedAt: number };

const MEMBER_LIMIT = 30;
const people = (db: Db): Collection<PersonDocument> => db.collection<PersonDocument>('people');
const collaborators = (db: Db): Collection<CollaboratorDocument> => db.collection<CollaboratorDocument>('collaborators');
const storedPages = (db: Db): Collection<StoredPage> => db.collection<StoredPage>('pages');

export function personId(subject: string): string {
  return createHash('sha256').update('knote-person:' + subject).digest('hex').slice(0, 24);
}

function usernameKey(value: string): string {
  return value.trim().replace(/^@/, '').normalize('NFC').toLowerCase();
}

function publicPerson(person: Pick<PersonDocument, '_id' | 'username' | 'name' | 'picture'>): LivePerson {
  return { id: person._id, username: person.username, name: person.name, picture: person.picture };
}

function profilePerson(profile: KarmancosProfile): LivePerson {
  const name = [profile.givenName, profile.familyName].filter(Boolean).join(' ') || profile.fullName || profile.username || 'Alguien';
  const picture = profile.picture && /^https:\/\//i.test(profile.picture) ? profile.picture.slice(0, 2000) : null;
  return { id: personId(profile.subject), username: profile.username, name: name.slice(0, 120), picture };
}

/** People can be invited by username once they have opened KNote with their account. */
async function rememberPerson(db: Db, profile: KarmancosProfile): Promise<LivePerson> {
  const person = profilePerson(profile);
  const key = person.username ? usernameKey(person.username) : null;
  // A username that changed hands always points to whoever holds it now.
  if (key) await people(db).updateMany({ usernameKey: key, _id: { $ne: person.id } }, { $set: { usernameKey: null } });
  await people(db).updateOne({ _id: person.id }, {
    $set: { subject: profile.subject, username: person.username, usernameKey: key, name: person.name, picture: person.picture, seenAt: Date.now() },
  }, { upsert: true });
  return person;
}

/** The page itself and every folder above it. */
async function lineage(db: Db, owner: string, pageId: string): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | null = pageId;
  while (cursor && !ids.includes(cursor) && ids.length < 64) {
    const document: StoredPage | null = await storedPages(db).findOne({ owner, pageId: cursor }, { projection: { pageId: 1, 'page.parentId': 1 } });
    if (!document) break;
    ids.push(cursor);
    cursor = typeof document.page?.parentId === 'string' ? document.page.parentId : null;
  }
  return ids;
}

export async function canEditPage(db: Db, subject: string, owner: string, pageId: string): Promise<boolean> {
  if (subject === owner) return true;
  const granted = await collaborators(db).find({ owner, member: subject, status: 'accepted' }).toArray();
  if (!granted.length) return false;
  const roots = new Set(granted.map((item) => item.pageId));
  return (await lineage(db, owner, pageId)).some((id) => roots.has(id));
}

async function ownerFromId(db: Db, profile: KarmancosProfile, ownerId: unknown): Promise<string | null> {
  if (ownerId === personId(profile.subject)) return profile.subject;
  if (typeof ownerId !== 'string' || !/^[\da-f]{24}$/.test(ownerId)) return null;
  return (await people(db).findOne({ _id: ownerId }))?.subject ?? null;
}

/** Resolves a page someone names from their screen, or null when they have no access to it. */
export async function editablePage(db: Db, profile: KarmancosProfile, ownerId: unknown, pageId: unknown): Promise<{ owner: string; pageId: string } | null> {
  if (!safeId(pageId)) return null;
  const owner = await ownerFromId(db, profile, ownerId);
  return owner && await canEditPage(db, profile.subject, owner, pageId) ? { owner, pageId } : null;
}

async function audience(db: Db, owner: string, pageId: string): Promise<Set<string>> {
  const granted = await collaborators(db).find({ owner, status: 'accepted' }).toArray();
  if (!granted.length) return new Set([owner]);
  const above = new Set(await lineage(db, owner, pageId));
  return new Set([owner, ...granted.filter((item) => above.has(item.pageId)).map((item) => item.member)]);
}

type PageNode = { pageId: string; parentId: string | null };
async function pageTree(db: Db, owner: string): Promise<PageNode[]> {
  const documents = await storedPages(db).find({ owner }, { projection: { pageId: 1, 'page.parentId': 1 } }).toArray();
  return documents.map(({ pageId, page }) => ({ pageId, parentId: typeof page?.parentId === 'string' ? page.parentId : null }));
}
function parentMap(tree: readonly PageNode[]): Map<string, string | null> {
  return new Map(tree.map((node) => [node.pageId, node.parentId]));
}
function ancestors(parents: ReadonlyMap<string, string | null>, pageId: string): string[] {
  const ids: string[] = [];
  for (let id: string | null = pageId; id && parents.has(id) && !ids.includes(id); id = parents.get(id) ?? null) ids.push(id);
  return ids;
}

/** Every page of that owner the member can open, for finding the image of a shared page. */
export async function pagesSharedWith(db: Db, member: string, owner: string): Promise<string[]> {
  const granted = await collaborators(db).find({ owner, member, status: 'accepted' }).toArray();
  if (!granted.length) return [];
  const roots = new Set(granted.map((item) => item.pageId));
  const tree = await pageTree(db, owner);
  const parents = parentMap(tree);
  return tree.filter((node) => ancestors(parents, node.pageId).some((id) => roots.has(id))).map((node) => node.pageId);
}
export async function ownersSharingWith(db: Db, member: string): Promise<string[]> {
  const granted = await collaborators(db).find({ member, status: 'accepted' }).toArray();
  return [...new Set(granted.map((item) => item.owner))];
}

async function peopleBySubject(db: Db, subjects: Iterable<string>): Promise<Map<string, LivePerson>> {
  const documents = await people(db).find({ _id: { $in: [...new Set(subjects)].map(personId) } }).toArray();
  return new Map(documents.map((document) => [document.subject, publicPerson(document)]));
}

function membersOf(owner: string, above: readonly string[], granted: readonly CollaboratorDocument[], known: ReadonlyMap<string, LivePerson>, includePending: boolean): LiveMember[] {
  const person = (subject: string): LivePerson => known.get(subject) ?? { id: personId(subject), username: null, name: 'Alguien', picture: null };
  const members = new Map<string, LiveMember>([[owner, { ...person(owner), role: 'owner', status: 'accepted', inherited: false }]]);
  for (const id of above) for (const item of granted) {
    if (item.pageId !== id || (item.status === 'pending' && !includePending)) continue;
    const previous = members.get(item.member);
    if (!previous || (previous.status === 'pending' && item.status === 'accepted')) {
      members.set(item.member, { ...person(item.member), role: 'editor', status: item.status, inherited: id !== above[0] });
    }
  }
  return [...members.values()];
}

/** The collaborator's copy says nothing about how the owner organises their own space. */
function sharedView(page: Record<string, unknown>, root: boolean): WorkspacePage {
  const view = { ...page, favorite: false, parentId: root ? null : page.parentId ?? null } as Record<string, unknown>;
  if (root) delete view.sortOrder;
  return view as unknown as WorkspacePage;
}

export async function library(profile: KarmancosProfile): Promise<Response> {
  const db = await getDatabase();
  const me = await rememberPerson(db, profile);
  const subject = profile.subject;
  const [mine, received] = await Promise.all([
    collaborators(db).find({ owner: subject }).toArray(),
    collaborators(db).find({ member: subject }).toArray(),
  ]);
  const accepted = received.filter((item) => item.status === 'accepted');
  const owners = [...new Set(accepted.map((item) => item.owner))];
  const theirs = owners.length ? await collaborators(db).find({ owner: { $in: owners } }).toArray() : [];
  const known = await peopleBySubject(db, [subject, ...mine.map((item) => item.member), ...received.map((item) => item.owner), ...theirs.map((item) => item.member)]);

  const own: LiveLibrary['own'] = [];
  if (mine.length) {
    const roots = new Set(mine.map((item) => item.pageId));
    const parents = parentMap(await pageTree(db, subject));
    const covered = [...parents.keys()].filter((id) => ancestors(parents, id).some((above) => roots.has(above)));
    const documents = await storedPages(db).find({ owner: subject, pageId: { $in: covered } }, { projection: { pageId: 1, revision: 1 } }).toArray();
    for (const { pageId, revision } of documents) own.push({ page: pageId, revision, people: membersOf(subject, ancestors(parents, pageId), mine, known, true) });
  }

  const shared: LiveSharedPage[] = [];
  for (const owner of owners) {
    const roots = new Set(accepted.filter((item) => item.owner === owner).map((item) => item.pageId));
    const parents = parentMap(await pageTree(db, owner));
    const covered = [...parents.keys()].filter((id) => ancestors(parents, id).some((above) => roots.has(above)));
    const documents = await storedPages(db).find({ owner, pageId: { $in: covered } }).toArray();
    const granted = theirs.filter((item) => item.owner === owner);
    for (const { pageId, page, revision } of documents) {
      const above = ancestors(parents, pageId);
      const root = !above.slice(1).some((id) => roots.has(id));
      shared.push({ owner: personId(owner), page: pageId, revision, root, content: sharedView(page, root), people: membersOf(owner, above, granted, known, false) });
    }
  }

  const invitations: LiveInvitation[] = [];
  for (const item of received) {
    if (item.status !== 'pending') continue;
    const document = await storedPages(db).findOne({ owner: item.owner, pageId: item.pageId }, { projection: { 'page.title': 1, 'page.type': 1 } });
    const from = known.get(item.owner);
    if (document && from) invitations.push({ id: item._id, from, title: String(document.page.title ?? ''), type: document.page.type as WorkspacePage['type'], createdAt: item.createdAt });
  }
  return cloudResponse({ me, own, shared, invitations } satisfies LiveLibrary);
}

function leave(connection: LiveConnection, subjects: ReadonlySet<string>): void {
  sendTo(subjects, { type: 'presence', client: connection.client, person: connection.person, at: null, cursor: null }, connection.client);
}

async function leavePage(db: Db, connection: LiveConnection): Promise<void> {
  const page = connection.page;
  if (!page) return;
  connection.page = null;
  connection.cursor = null;
  connection.audience = null;
  leave(connection, await audience(db, page.owner, page.pageId));
}

// Answers read from the database before a change in sharing are not remembered after it.
let sharingVersion = 0;

async function viewers(connection: LiveConnection): Promise<Set<string>> {
  const page = connection.page;
  if (connection.audience || !page) return connection.audience ?? new Set();
  const version = sharingVersion;
  const found = await audience(await getDatabase(), page.owner, page.pageId);
  if (version === sharingVersion && connection.page === page) connection.audience = found;
  return found;
}

/** Tells everyone involved that pages were shared, moved, added or removed, and shows out whoever lost access. */
export async function sharingChanged(owner: string, also: readonly string[] = []): Promise<void> {
  sharingVersion += 1;
  for (const connection of liveConnections.values()) if (connection.page?.owner === owner) connection.audience = null;
  if (!liveConnections.size) return;
  try {
    const db = await getDatabase();
    const granted = await collaborators(db).find({ owner }).toArray();
    if (!granted.length && !also.length) return;
    const subjects = new Set([owner, ...granted.map((item) => item.member), ...also]);
    for (const connection of [...liveConnections.values()]) {
      const page = connection.page;
      if (page?.owner !== owner || await canEditPage(db, connection.subject, owner, page.pageId)) continue;
      connection.page = null;
      connection.cursor = null;
      connection.audience = null;
      leave(connection, subjects);
    }
    sendTo(subjects, { type: 'library' });
  } catch (error) { logFailure('notify', error); }
}

/** The owner saved the page as a whole: whoever has it open asks for the new version. */
export async function pageReplaced(owner: string, pageId: string, revision: number): Promise<void> {
  if (!liveConnections.size) return;
  try {
    const db = await getDatabase();
    const subjects = await audience(db, owner, pageId);
    if (subjects.size > 1) sendTo(subjects, { type: 'stale', owner: personId(owner), page: pageId, revision });
  } catch (error) { logFailure('notify', error); }
}

/** The account as KNote last saw it, for whoever acts on its behalf without a browser session. */
export async function knownProfile(subject: string): Promise<KarmancosProfile> {
  const person = await people(await getDatabase()).findOne({ _id: personId(subject) });
  return { subject, username: person?.username ?? null, givenName: person?.name ?? null, familyName: null, fullName: null, picture: person?.picture ?? null };
}

/** The person's own screens bring in what changed outside them. */
export function workspaceChanged(owner: string): void {
  sendTo(new Set([owner]), { type: 'workspace' });
}
/** One of their screens saved something: the others bring it in. An older screen does not say which one it is, so nobody is told. */
export function deviceSaved(request: Request, owner: string): void {
  const client = request.headers.get(LIVE_CLIENT_HEADER);
  if (client) sendTo(new Set([owner]), { type: 'workspace', device: true }, client);
}

export async function forgetPageSharing(owner: string, pageId: string): Promise<void> {
  const db = await getDatabase();
  const removed = await collaborators(db).find({ owner, pageId }).toArray();
  if (removed.length) await collaborators(db).deleteMany({ owner, pageId });
  await sharingChanged(owner, removed.map((item) => item.member));
}

function logFailure(stage: string, error: unknown): void {
  console.error('[KNote live] Request failed', { stage, errorType: error instanceof Error ? error.name : 'UnknownError' });
}

const encoder = new TextEncoder();
const HEARTBEAT_MS = 15_000;
const MAX_PENDING_BYTES = 8 * 1024 * 1024;

async function openStream(request: Request, profile: KarmancosProfile, client: string): Promise<Response> {
  const db = await getDatabase();
  const person = profilePerson(profile);
  const previous = liveConnections.get(client);
  if (previous && previous.subject !== profile.subject) return cloudError('Conexión no válida.', 409);
  previous?.close();
  let connection: LiveConnection | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (text: string) => {
        // A connection that stopped reading is dropped; it catches up when it comes back.
        if ((controller.desiredSize ?? 0) < -MAX_PENDING_BYTES) { connection?.close(); return; }
        try { controller.enqueue(encoder.encode(text)); } catch { connection?.close(); }
      };
      let beats = 0;
      const created: LiveConnection = {
        client, subject: profile.subject, person, page: null, cursor: null, audience: null, pointerTurn: 0, input: null,
        behind: () => (controller.desiredSize ?? 0) <= 0,
        send: (event: LiveEvent) => write(`data: ${JSON.stringify(event)}\n\n`),
        close: () => {
          clearInterval(heartbeat);
          created.input?.close();
          if (liveConnections.get(client) === created) liveConnections.delete(client);
          void leavePage(db, created).catch((error: unknown) => logFailure('leave', error));
          try { controller.close(); } catch { /* It was already closed. */ }
        },
      };
      connection = created;
      liveConnections.set(client, created);
      write('retry: 2000\n\n');
      created.send({ type: 'ready' });
      recentAgents(profile.subject).forEach((event) => created.send(event));
      heartbeat = setInterval(() => {
        write(': ping\n\n');
        beats += 1;
        // Signing out elsewhere also ends the live connection.
        if (beats % 4 === 0) void authenticatedProfile(request).then((current) => { if (isResponse(current)) created.close(); });
      }, HEARTBEAT_MS);
    },
    cancel() { connection?.close(); },
  }, new ByteLengthQueuingStrategy({ highWaterMark: 64 * 1024 }));

  request.signal.addEventListener('abort', () => connection?.close(), { once: true });
  void greet(db, connection!).catch((error: unknown) => logFailure('greet', error));
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

/** A new screen learns who is already working on the pages it can see. */
async function greet(db: Db, connection: LiveConnection): Promise<void> {
  for (const other of [...liveConnections.values()]) {
    if (other === connection || !other.page || !await canEditPage(db, connection.subject, other.page.owner, other.page.pageId)) continue;
    if (other.page) connection.send(presenceEvent(other));
  }
}

function presenceEvent(connection: LiveConnection): LiveEvent {
  const { client, person, page, cursor } = connection;
  return { type: 'presence', client, person, at: page ? { owner: page.ownerId, page: page.pageId } : null, cursor };
}

function readCursor(value: unknown): LiveCursor | null {
  if (!isRecord(value)) return null;
  const cursor: LiveCursor = {};
  for (const key of ['at', 'from'] as const) if (typeof value[key] === 'number' && Number.isFinite(value[key])) cursor[key] = value[key];
  if (value.inEntry === true) cursor.inEntry = true;
  if (typeof value.entry === 'string') cursor.entry = value.entry.slice(0, 128);
  if (Array.isArray(value.selected)) cursor.selected = value.selected.filter((id): id is string => typeof id === 'string').slice(0, 200).map((id) => id.slice(0, 64));
  return cursor;
}

async function presence(profile: KarmancosProfile, body: Record<string, unknown>): Promise<Response> {
  const connection = typeof body.client === 'string' ? liveConnections.get(body.client) : undefined;
  if (!connection || connection.subject !== profile.subject) return cloudResponse({ connected: false });
  const db = await getDatabase();
  if (body.page === null) {
    await leavePage(db, connection);
    return cloudResponse({ connected: true });
  }
  const current = connection.page;
  if (!current || current.ownerId !== body.owner || current.pageId !== body.page) {
    const target = await editablePage(db, profile, body.owner, body.page);
    if (!target) return cloudError('Ya no tienes acceso a esta página.', 403);
    await leavePage(db, connection);
    connection.page = { ...target, ownerId: String(body.owner) };
  }
  connection.cursor = readCursor(body.cursor);
  await showCursor(connection);
  return cloudResponse({ connected: true });
}

async function showCursor(connection: LiveConnection): Promise<void> {
  const subjects = await viewers(connection);
  if (connection.page) sendTo(subjects, presenceEvent(connection), connection.client);
}

function readPointer(value: unknown): LivePointer | null {
  if (!isRecord(value) || !Number.isFinite(value.x) || !Number.isFinite(value.y)) return null;
  return { x: value.x as number, y: value.y as number, ...(value.down === true ? { down: true } : {}), ...(value.laser === true ? { laser: true } : {}) };
}

/** Everyone on the page was checked when they entered it, so a pointer goes straight to them. */
function showPointer(connection: LiveConnection, value: unknown, time: unknown): void {
  const pointer = readPointer(value);
  sendToPage(connection, { type: 'pointer', client: connection.client, ...readTime(time), pointer }, !pointer);
}

const readTime = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? { time: value } : {};

/** What is being drawn right now. It is never stored: the edit that follows it is. */
function showDraft(connection: LiveConnection, value: unknown, time: unknown): void {
  if (!isRecord(value) || !Array.isArray(value.updates) || !Array.isArray(value.gone)) return;
  const updates = value.updates.filter((update): update is DraftUpdate => isRecord(update) && isRecord(update.element)
    && typeof update.element.id === 'string' && Number.isSafeInteger(update.element.version) && Number.isSafeInteger(update.element.versionNonce)
    && (update.from === undefined || Number.isSafeInteger(update.from)));
  const gone = value.gone.filter((id): id is string => typeof id === 'string');
  const { ownerId, pageId } = connection.page!;
  sendToPage(connection, { type: 'draft', client: connection.client, ...readTime(time), owner: ownerId, page: pageId, updates, gone }, false);
}

function sendToPage(connection: LiveConnection, event: LiveEvent, always: boolean): void {
  const page = connection.page;
  if (!page) return;
  const text = JSON.stringify(event);
  for (const other of liveConnections.values()) {
    if (other.subject === connection.subject || other.page?.owner !== page.owner || other.page.pageId !== page.pageId) continue;
    // Only the latest position matters: it does not queue behind old ones.
    if (!always && (other.input?.behind ?? other.behind)()) continue;
    if (other.input?.send) other.input.send(text);
    else other.send(event);
  }
}

/** For networks without WebSocket: positions may arrive out of order. */
function pointer(profile: KarmancosProfile, body: Record<string, unknown>): Response {
  const connection = typeof body.client === 'string' ? liveConnections.get(body.client) : undefined;
  if (!connection || connection.subject !== profile.subject) return cloudResponse({ connected: false });
  if (typeof body.turn === 'number' && body.turn > connection.pointerTurn) {
    connection.pointerTurn = body.turn;
    showPointer(connection, body.pointer, body.time);
  }
  return cloudResponse({ connected: true });
}

export function openLiveInput(client: string, subject: string, input: LiveInput): boolean {
  const connection = liveConnections.get(client);
  if (!connection || connection.subject !== subject) return false;
  connection.input?.close();
  connection.input = input;
  return true;
}
export function closeLiveInput(client: string, input: LiveInput): void {
  const connection = liveConnections.get(client);
  if (connection?.input === input) connection.input = null;
}
export function liveInput(client: string, input: LiveInput, text: string): void {
  const connection = liveConnections.get(client);
  if (!connection?.page || connection.input !== input) return;
  let message: unknown;
  try { message = JSON.parse(text); } catch { return; }
  // What was sent while leaving a page does not belong to the next one.
  if (!isRecord(message) || message.page !== connection.page.pageId || message.owner !== connection.page.ownerId) return;
  if ('pointer' in message) showPointer(connection, message.pointer, message.time);
  else if ('draft' in message) showDraft(connection, message.draft, message.time);
  else if ('cursor' in message) {
    connection.cursor = readCursor(message.cursor);
    void showCursor(connection).catch((error: unknown) => logFailure('cursor', error));
  }
}

async function change(profile: KarmancosProfile, body: Record<string, unknown>): Promise<Response> {
  if (!isRecord(body.patch) || !Number.isSafeInteger(body.revision) || typeof body.client !== 'string') return cloudError('El cambio no es válido.', 400);
  const db = await getDatabase();
  const target = await editablePage(db, profile, body.owner, body.page);
  if (!target) return cloudError('Ya no tienes acceso a esta página.', 403);
  const { owner, pageId } = target;
  const isOwner = owner === profile.subject;
  const fields: readonly string[] = isOwner ? OWNER_PAGE_FIELDS : SHARED_PAGE_FIELDS;
  const patch = body.patch as PagePatch;

  return inOrder(`${owner}\n${pageId}`, async () => {
    const current = await storedPages(db).findOne({ owner, pageId });
    if (!current) return cloudError('La página ya no existe.', 404);
    const outdated = async () => cloudResponse(await currentVersion(db, profile, owner, pageId), 409);
    if (current.revision !== body.revision) return outdated();
    let page: Record<string, unknown>;
    try { page = applyPagePatch(current.page, patch, fields); }
    catch { return outdated(); }
    if (typeof page.content === 'string' && page.content.length > 2_000_000) return cloudError('La página supera el tamaño permitido.', 413);
    if (!safePage(page) || page.id !== pageId || page.type !== current.page.type) return cloudError('El cambio no es válido.', 400);
    const revision = current.revision + 1;
    const result = await storedPages(db).updateOne({ owner, pageId, revision: current.revision }, { $set: { page, revision, updatedAt: Date.now() } });
    if (!result.matchedCount) return outdated();

    const moved = page.parentId !== current.page.parentId;
    const visible: PagePatch = { ...patch, set: { ...patch.set } };
    for (const key of ['favorite', 'parentId', 'sortOrder']) {
      delete visible.set![key];
      if (visible.unset) visible.unset = visible.unset.filter((name) => name !== key);
    }
    const subjects = await audience(db, owner, pageId);
    const event = { type: 'change' as const, client: body.client as string, owner: personId(owner), page: pageId, from: current.revision, revision };
    // Only the owner's other devices need to know how they arrange their space.
    sendTo(new Set([owner]), { ...event, patch }, event.client);
    subjects.delete(owner);
    sendTo(subjects, { ...event, patch: visible }, event.client);
    if (moved) await sharingChanged(owner);
    return cloudResponse({ revision });
  });
}

async function currentVersion(db: Db, profile: KarmancosProfile, owner: string, pageId: string): Promise<{ page: WorkspacePage | null; revision: number }> {
  const document = await storedPages(db).findOne({ owner, pageId });
  if (!document) return { page: null, revision: 0 };
  if (owner === profile.subject) return { page: document.page as unknown as WorkspacePage, revision: document.revision };
  const roots = new Set((await collaborators(db).find({ owner, member: profile.subject, status: 'accepted' }).toArray()).map((item) => item.pageId));
  const root = !(await lineage(db, owner, pageId)).slice(1).some((id) => roots.has(id));
  return { page: sharedView(document.page, root), revision: document.revision };
}

export async function invite(profile: KarmancosProfile, body: Record<string, unknown>): Promise<Response> {
  const key = typeof body.username === 'string' ? usernameKey(body.username) : '';
  if (!key || key.length > 120) return cloudError('Escribe un nombre de usuario.', 400);
  if (!safeId(body.page)) return cloudError('La página no es válida.', 400);
  const db = await getDatabase();
  const owner = profile.subject;
  const pageId = body.page;
  if (!await storedPages(db).findOne({ owner, pageId }, { projection: { pageId: 1 } })) return cloudError('Espera a que la página termine de guardarse y vuelve a intentarlo.', 404);
  const guest = await people(db).findOne({ usernameKey: key });
  if (!guest) return cloudError(`No encontramos a @${key}. Comprueba el nombre o pídele que entre una vez en KNote con su cuenta.`, 404);
  if (guest.subject === owner) return cloudError('Esta página ya es tuya.', 400);
  const existing = await collaborators(db).find({ owner, pageId }).toArray();
  if (existing.some((item) => item.member === guest.subject)) return cloudError(`@${guest.username} ya está en la lista.`, 409);
  if (existing.length >= MEMBER_LIMIT) return cloudError(`Una página admite hasta ${MEMBER_LIMIT} personas invitadas.`, 400);
  try {
    await collaborators(db).insertOne({ _id: randomUUID(), owner, pageId, member: guest.subject, status: 'pending', createdAt: Date.now() });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
  }
  await rememberPerson(db, profile);
  await sharingChanged(owner);
  return cloudResponse({ person: publicPerson(guest) });
}

export async function answer(profile: KarmancosProfile, body: Record<string, unknown>): Promise<Response> {
  if (typeof body.id !== 'string' || typeof body.accept !== 'boolean') return cloudError('La respuesta no es válida.', 400);
  const db = await getDatabase();
  const filter = { _id: body.id, member: profile.subject, status: 'pending' as const };
  const invitation = await collaborators(db).findOne(filter);
  if (!invitation) return cloudError('Esta invitación ya no está disponible.', 404);
  if (body.accept) await collaborators(db).updateOne(filter, { $set: { status: 'accepted' } });
  else await collaborators(db).deleteOne(filter);
  await sharingChanged(invitation.owner, [profile.subject]);
  return cloudResponse({ owner: personId(invitation.owner), page: invitation.pageId });
}

/** The owner removes someone, or a guest leaves on their own. */
export async function remove(profile: KarmancosProfile, body: Record<string, unknown>): Promise<Response> {
  if (!safeId(body.page)) return cloudError('La página no es válida.', 400);
  const db = await getDatabase();
  const leaving = body.owner !== undefined;
  const owner = leaving ? await ownerFromId(db, profile, body.owner) : profile.subject;
  const member = leaving ? profile.subject : (await people(db).findOne({ _id: String(body.person) }))?.subject;
  if (!owner || !member) return cloudError('No encontramos a esa persona.', 404);
  await collaborators(db).deleteOne({ owner, pageId: body.page, member });
  await sharingChanged(owner, [member]);
  return cloudResponse({ removed: true });
}

export async function handleLiveRoute(request: Request, path: string): Promise<Response | null> {
  if (path !== '/api/live' && !path.startsWith('/api/live/')) return null;
  const action = path.slice('/api/live/'.length);
  const reading = !action || action === 'stream' || action === 'page';
  if (request.method !== (reading ? 'GET' : 'POST')) return cloudError('Método no permitido.', 405);
  if (!reading) {
    const originError = requireSameOrigin(request);
    if (originError) return originError;
  }
  const profile = await authenticatedProfile(request);
  if (isResponse(profile)) return profile;
  const query = new URL(request.url).searchParams;
  if (!action) return library(profile);
  if (action === 'stream') {
    const client = query.get('client') ?? '';
    return /^[\w-]{16,64}$/.test(client) ? openStream(request, profile, client) : cloudError('Conexión no válida.', 400);
  }
  if (action === 'page') {
    const db = await getDatabase();
    const target = await editablePage(db, profile, query.get('owner'), query.get('page'));
    return target ? cloudResponse(await currentVersion(db, profile, target.owner, target.pageId)) : cloudError('Ya no tienes acceso a esta página.', 403);
  }
  const body = await readJson(request);
  if (isResponse(body)) return body;
  if (!isRecord(body)) return cloudError('La petición no es válida.', 400);
  if (action === 'change') return change(profile, body);
  if (action === 'presence') return presence(profile, body);
  if (action === 'pointer') return pointer(profile, body);
  if (action === 'invite') return invite(profile, body);
  if (action === 'answer') return answer(profile, body);
  if (action === 'remove') return remove(profile, body);
  return cloudError('Ruta no encontrada.', 404);
}
