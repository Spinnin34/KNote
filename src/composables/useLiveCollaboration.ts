import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue';
import { applyPagePatch, clone, diffPage, mergePage, OWNER_PAGE_FIELDS, sameValue, SHARED_PAGE_FIELDS, type PagePatch } from '@/domain/live/page-patch';
import type { LiveCursor, LiveEvent, LiveInvitation, LiveLibrary, LiveMember, LivePageRef, LivePerson } from '@/domain/live/protocol';
import { isSharedPageId, personColor, sharedPageId, sharedPageRef } from '@/domain/live/shared-pages';
import { mapOffset, textHunks } from '@/domain/live/text-merge';
import { normalizePages } from '@/domain/workspace/normalizers';
import type { WorkspacePage } from '@/domain/workspace/types';
import { getBlockImage } from '@/lib/block-images';
import { CloudRequestError } from '@/lib/cloud-workspace-api';
import { useLivePointer } from '@/composables/useLivePointer';
import { answerInvitation, fetchLiveLibrary, fetchLivePage, leaveSharedPage, sendLiveChange, sendLivePresence, uploadMissingAssets } from '@/lib/live-api';
import { pageAssetIds } from '@/lib/page-assets';

export interface LiveVisitor { client: string; person: LivePerson; color: string; cursor: LiveCursor | null }
export type LivePageState = 'saved' | 'saving' | 'pending' | 'error';

interface LiveOptions {
  pages: Ref<WorkspacePage[]>;
  selectedId: Ref<string>;
  /** The version of an own page the regular sync last agreed on with the server. */
  ownVersion: (pageId: string) => { page: WorkspacePage; revision: number } | null;
  /** Hands an own page's new version to the regular sync, so that it is not taken for a conflict. */
  acceptOwnVersion: (page: WorkspacePage, revision: number) => void;
  /** Resolves when the regular sync has nothing on its way to the server. */
  settled: () => Promise<void>;
  /** An own page is not shared any more: the regular sync takes care of it again. */
  released: () => void;
  onInvitation: (invitation: LiveInvitation) => void;
  onLost: (page: WorkspacePage) => void;
  onError: (page: WorkspacePage, message: string) => void;
}

interface PageSync {
  ref: LivePageRef;
  base: WorkspacePage;
  revision: number;
  busy: boolean;
  dirty: boolean;
  failures: number;
  crossings: number;
  timer?: number;
  waiting: LiveEvent[];
}

const PUSH_DELAY = 110;
const POLL_INTERVAL = 4_000;
const PRESENCE_INTERVAL = 90;
const SOCKET_PRESENCE_INTERVAL = 25;
const PRESENCE_REFRESH = 25_000;

/**
 * Writes only what is different and keeps the objects of tasks and fields, so that
 * the rest of the screen, and whoever is in the middle of using it, stay as they are.
 */
function writeFields(target: object, source: object): void {
  const [current, next] = [target as Record<string, unknown>, source as Record<string, unknown>];
  for (const key of new Set([...Object.keys(current), ...Object.keys(next)])) {
    if (sameValue(current[key], next[key])) continue;
    if (next[key] === undefined) delete current[key];
    else current[key] = keepItems(current[key], next[key]);
  }
}
function keepItems(current: unknown, next: unknown): unknown {
  const hasId = (item: unknown): item is { id: string } => typeof (item as { id?: unknown } | null)?.id === 'string';
  if (!Array.isArray(current) || !Array.isArray(next) || !next.length || !next.every(hasId) || !current.every(hasId)) return clone(next);
  const known = new Map(current.map((item) => [item.id, item]));
  return next.map((item) => {
    const existing = known.get(item.id);
    if (!existing) return clone(item);
    writeFields(existing, item);
    return existing;
  });
}

/** A title someone else changes while it is being written here must not send the caret to its end. */
function keepFieldCaret(): void {
  const field = document.activeElement;
  if (!(field instanceof HTMLTextAreaElement || (field instanceof HTMLInputElement && field.selectionStart !== null))) return;
  const { value, selectionStart, selectionEnd, selectionDirection } = field;
  void nextTick(() => {
    if (field.value === value || document.activeElement !== field) return;
    const hunks = textHunks(value, field.value, false);
    field.setSelectionRange(mapOffset(selectionStart ?? 0, hunks), mapOffset(selectionEnd ?? 0, hunks), selectionDirection ?? undefined);
  });
}

function localPage(source: WorkspacePage, ref: LivePageRef, shared: boolean): WorkspacePage {
  const [page] = normalizePages([source]);
  if (!shared) return clone(page);
  return clone({ ...page, id: sharedPageId(ref), parentId: page.parentId ? sharedPageId({ owner: ref.owner, page: page.parentId }) : null });
}

export function useLiveCollaboration(options: LiveOptions) {
  const { pages, selectedId } = options;
  const client = crypto.randomUUID();
  const me = shallowRef<LivePerson | null>(null);
  const invitations = ref<LiveInvitation[]>([]);
  const members = ref<Record<string, LiveMember[]>>({});
  const pageStates = ref<Record<string, LivePageState>>({});
  const connected = ref(false);
  const visitors = ref(new Map<string, { person: LivePerson; pageId: string; cursor: LiveCursor | null }>());
  const syncs = new Map<string, PageSync>();
  let ownIds = new Set<string>();
  let library: LiveLibrary | null = null;
  let source: EventSource | undefined;
  let running = false;
  let session = 0;
  let reconnectTimer: number | undefined;
  let pollTimer: number | undefined;
  let reconnectDelay = 1_000;
  let refreshing: Promise<void> | null = null;
  let refreshAgain = false;

  const findPage = (id: string) => pages.value.find((page) => page.id === id);
  const refOf = (id: string): LivePageRef | null => sharedPageRef(id) ?? (me.value && ownIds.has(id) ? { owner: me.value.id, page: id } : null);
  const localId = (page: LivePageRef) => page.owner === me.value?.id ? page.page : sharedPageId(page);
  const isLive = (id: string) => ownIds.has(id) || isSharedPageId(id);
  const activeRef = computed(() => (members.value[selectedId.value] ? refOf(selectedId.value) : null));

  function setState(id: string, state: LivePageState): void {
    if (pageStates.value[id] !== state) pageStates.value = { ...pageStates.value, [id]: state };
  }

  function writePage(id: string, next: WorkspacePage): void {
    const page = findPage(id);
    if (!page) return;
    keepFieldCaret();
    writeFields(page, next);
  }

  function agree(id: string, sync: PageSync, page: WorkspacePage, revision: number): void {
    sync.base = page;
    sync.revision = revision;
    if (!isSharedPageId(id)) options.acceptOwnVersion(clone(page), revision);
  }

  function absorb(id: string, sync: PageSync, remote: WorkspacePage, revision: number): void {
    const page = findPage(id);
    if (!page) return;
    const merged = mergePage(sync.base, clone(page), remote);
    agree(id, sync, remote, revision);
    writePage(id, merged);
    if (diffPage(remote, merged, fieldsOf(id))) schedule(id);
    else { sync.dirty = false; setState(id, 'saved'); }
  }

  const fieldsOf = (id: string): readonly string[] => isSharedPageId(id) ? SHARED_PAGE_FIELDS : OWNER_PAGE_FIELDS;

  function schedule(id: string, delay = PUSH_DELAY): void {
    const sync = syncs.get(id);
    if (!sync) return;
    sync.dirty = true;
    setState(id, sync.failures ? 'pending' : 'saving');
    if (sync.timer !== undefined || sync.busy) return;
    sync.timer = window.setTimeout(() => { sync.timer = undefined; void push(id); }, delay);
  }

  async function push(id: string, leaving = false): Promise<void> {
    const sync = syncs.get(id);
    const page = findPage(id);
    if (!sync || !page || sync.busy || !running) return;
    if (sync.timer !== undefined) { window.clearTimeout(sync.timer); sync.timer = undefined; }
    const snapshot = clone(page);
    let patch: PagePatch | null = diffPage(sync.base, snapshot, fieldsOf(id));
    sync.dirty = false;
    if (!patch) { setState(id, 'saved'); return; }
    // A page saved by an old version may not repeat a small edit exactly; the whole fields always do.
    if (sync.crossings > 6) patch = { set: { ...patch.set, ...(patch.content ? { content: snapshot.content } : {}), ...(patch.entries ? { entries: snapshot.entries } : {}) }, unset: patch.unset };
    const turn = session;
    sync.busy = true;
    setState(id, 'saving');
    try {
      const known = new Set(pageAssetIds(sync.base));
      const added = pageAssetIds(snapshot).filter((asset) => !known.has(asset));
      if (added.length) await uploadMissingAssets(sync.ref, added, getBlockImage);
      const result = await sendLiveChange(client, sync.ref, sync.revision, patch, leaving && JSON.stringify(patch).length < 50_000);
      if (turn !== session) return;
      sync.failures = 0;
      if ('revision' in result) {
        sync.crossings = 0;
        agree(id, sync, snapshot, result.revision);
      } else if (result.crossed.page) {
        sync.crossings += 1;
        absorb(id, sync, localPage(result.crossed.page, sync.ref, isSharedPageId(id)), result.crossed.revision);
      } else void refresh();
    } catch (error) {
      if (turn !== session) return;
      sync.dirty = true;
      sync.failures += 1;
      const status = error instanceof CloudRequestError ? error.status : 0;
      if (status === 403 || status === 404) void refresh();
      else if (status === 413 || status === 400) {
        setState(id, 'error');
        if (sync.failures === 1) options.onError(page, error instanceof Error ? error.message : 'No se pudo guardar el cambio.');
      } else {
        setState(id, 'pending');
        sync.timer = window.setTimeout(() => { sync.timer = undefined; void push(id); }, Math.min(30_000, 1_000 * 2 ** Math.min(sync.failures, 5)));
      }
      return;
    } finally {
      sync.busy = false;
      if (turn === session) for (const event of sync.waiting.splice(0)) receive(event);
    }
    const current = findPage(id);
    if (current && (sync.dirty || diffPage(sync.base, current, fieldsOf(id)))) schedule(id);
    else setState(id, 'saved');
  }

  async function catchUp(id: string, sync: PageSync): Promise<void> {
    if (sync.busy) { sync.waiting.push({ type: 'stale', ...sync.ref, revision: sync.revision + 1 }); return; }
    sync.busy = true;
    const turn = session;
    try {
      const { page, revision } = await fetchLivePage(sync.ref);
      if (turn === session && page && revision >= sync.revision) absorb(id, sync, localPage(page, sync.ref, isSharedPageId(id)), revision);
    } catch (error) {
      if (turn === session && error instanceof CloudRequestError && [403, 404].includes(error.status)) void refresh();
    } finally {
      sync.busy = false;
      if (turn === session) {
        for (const event of sync.waiting.splice(0)) receive(event);
        if (sync.dirty) schedule(id);
      }
    }
  }

  function receive(event: LiveEvent): void {
    if (event.type === 'ready') {
      window.clearInterval(pollTimer);
      pollTimer = undefined;
      reconnectDelay = 1_000;
      connected.value = true;
      visitors.value = new Map();
      pointer.connect();
      void refresh().then(() => announce(true));
    } else if (event.type === 'library') void refresh();
    else if (event.type === 'draft') { if (localId(event) === selectedId.value) pointer.receiveDraft(event, event.client, event.time); }
    else if (event.type === 'pointer') pointer.receive(event.client, event.pointer, event.time);
    else if (event.type === 'presence') {
      if (!event.at || visitors.value.get(event.client)?.pageId !== localId(event.at)) pointer.receive(event.client, null);
      const next = new Map(visitors.value);
      const joined = event.at !== null && next.get(event.client)?.pageId !== localId(event.at);
      if (event.at) next.set(event.client, { person: event.person, pageId: localId(event.at), cursor: event.cursor });
      else next.delete(event.client);
      visitors.value = next;
      // Someone who just arrived needs to know where I am.
      if (joined && event.at && localId(event.at) === selectedId.value) announce(true);
    } else {
      const id = localId(event);
      const sync = syncs.get(id);
      if (!sync || event.revision <= sync.revision || (event.type === 'change' && event.client === client)) return;
      if (sync.busy) { sync.waiting.push(event); return; }
      if (event.type === 'change' && event.from === sync.revision) {
        try {
          const patch = event.patch;
          const remote = applyPagePatch({ ...sync.base }, patch, OWNER_PAGE_FIELDS);
          absorb(id, sync, clone(normalizePages([remote])[0]), event.revision);
          return;
        } catch { /* The whole page is requested instead. */ }
      }
      void catchUp(id, sync);
    }
  }

  function drop(id: string): void {
    window.clearTimeout(syncs.get(id)?.timer);
    syncs.delete(id);
    if (pageStates.value[id]) {
      const next = { ...pageStates.value };
      delete next[id];
      pageStates.value = next;
    }
  }

  async function applyLibrary(next: LiveLibrary): Promise<void> {
    const turn = session;
    me.value = next.me;
    const known = new Set(invitations.value.map((item) => item.id));
    invitations.value = next.invitations;
    next.invitations.filter((item) => !known.has(item.id)).forEach(options.onInvitation);

    const previousOwn = ownIds;
    ownIds = new Set(next.own.map((item) => item.page));
    if ([...ownIds].some((id) => !syncs.has(id))) await options.settled();
    if (turn !== session) return;

    const nextMembers: Record<string, LiveMember[]> = {};
    for (const item of next.own) nextMembers[item.page] = item.people;
    const kept = new Set<string>();
    const arrived: WorkspacePage[] = [];
    for (const item of next.shared) {
      const ref = { owner: item.owner, page: item.page };
      const id = sharedPageId(ref);
      const page = localPage(item.content, ref, true);
      kept.add(id);
      nextMembers[id] = item.people;
      const sync = syncs.get(id);
      if (!sync || !findPage(id)) {
        syncs.set(id, { ref, base: page, revision: item.revision, busy: false, dirty: false, failures: 0, crossings: 0, waiting: [] });
        arrived.push(clone(page));
      } else if (item.revision > sync.revision) {
        if (sync.busy) sync.waiting.push({ type: 'stale', ...ref, revision: item.revision });
        else absorb(id, sync, page, item.revision);
      } else {
        // Moving a page between shared folders does not count as an edit.
        const local = findPage(id)!;
        if (local.parentId !== page.parentId) { local.parentId = page.parentId; sync.base = { ...sync.base, parentId: page.parentId }; }
      }
    }
    members.value = nextMembers;
    const lost = pages.value.filter((page) => isSharedPageId(page.id) && !kept.has(page.id));
    if (lost.length || arrived.length) {
      const lostIds = new Set(lost.map((page) => page.id));
      const arrivedIds = new Set(arrived.map((page) => page.id));
      pages.value = [...pages.value.filter((page) => !lostIds.has(page.id) && !arrivedIds.has(page.id)), ...arrived];
      lost.forEach((page) => { drop(page.id); options.onLost(page); });
    }

    for (const item of next.own) {
      const page = findPage(item.page);
      if (!page) continue;
      let sync = syncs.get(item.page);
      if (!sync) {
        const agreed = options.ownVersion(item.page);
        sync = {
          ref: { owner: next.me.id, page: item.page }, base: clone(normalizePages([agreed?.page ?? page])[0]), revision: agreed?.revision ?? 0,
          busy: false, dirty: false, failures: 0, crossings: 0, waiting: [],
        };
        syncs.set(item.page, sync);
      }
      if (item.revision > sync.revision) void catchUp(item.page, sync);
      else if (diffPage(sync.base, page, OWNER_PAGE_FIELDS)) schedule(item.page);
    }
    const released = [...previousOwn].filter((id) => !ownIds.has(id));
    released.forEach(drop);
    if (released.length) options.released();
  }

  function refresh(): Promise<void> {
    if (refreshing) { refreshAgain = true; return refreshing; }
    const turn = session;
    refreshing = (async () => {
      do {
        refreshAgain = false;
        try {
          const next = await fetchLiveLibrary();
          if (turn !== session) return;
          library = next;
          if (running) await applyLibrary(next);
        } catch { if (turn === session && running && !connected.value) scheduleReconnect(); }
      } while (refreshAgain && turn === session);
    })().finally(() => { refreshing = null; });
    return refreshing;
  }

  function scheduleReconnect(): void {
    if (!running || reconnectTimer !== undefined) return;
    reconnectTimer = window.setTimeout(() => { reconnectTimer = undefined; openStream(); }, reconnectDelay);
    reconnectDelay = Math.min(20_000, reconnectDelay * 1.8);
  }

  function openStream(): void {
    source?.close();
    if (!running) return;
    const opened = new EventSource('/api/live/stream?client=' + client);
    source = opened;
    opened.onmessage = (message) => {
      if (source !== opened) return;
      try { receive(JSON.parse(message.data as string) as LiveEvent); } catch (error) { console.error('[KNote live]', error); }
    };
    opened.onerror = () => {
      if (source !== opened) return;
      connected.value = false;
      visitors.value = new Map();
      pointer.disconnect();
      startPolling();
      if (opened.readyState === EventSource.CLOSED) scheduleReconnect();
    };
    // Some networks hold the stream back: the pages still stay up to date by asking for them.
    window.setTimeout(() => { if (source === opened && !connected.value) startPolling(); }, 8_000);
  }

  function startPolling(): void {
    if (pollTimer !== undefined || !running) return;
    pollTimer = window.setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine && (members.value[selectedId.value] || !library)) void refresh(); }, POLL_INTERVAL);
  }

  // Presence: only the latest position matters, so one request is on its way at most.
  let cursor: LiveCursor | null = null;
  let presenceTimer: number | undefined;
  let presenceBusy = false;
  let announced = '';
  let joinedPage: string | null = null;
  let presenceSentAt = 0;

  function announce(force = false): void {
    if (force) announced = '';
    if (!running || !connected.value || presenceTimer !== undefined || presenceBusy) return;
    presenceTimer = window.setTimeout(() => { presenceTimer = undefined; void sendPresence(); }, force ? 0 : pointer.ready() ? SOCKET_PRESENCE_INTERVAL : PRESENCE_INTERVAL);
  }

  async function sendPresence(): Promise<void> {
    const page = activeRef.value;
    const id = page ? selectedId.value : null;
    const text = JSON.stringify([id, page ? cursor : null]);
    if (!running || !connected.value || text === announced || (!page && !joinedPage)) return;
    // Nobody is watching: joining the page is all the others need to know.
    if (id === joinedPage && announced && !pageVisitors.value.length && Date.now() - presenceSentAt < PRESENCE_REFRESH) return;
    // The server already knows the page: only the position travels.
    if (page && id === joinedPage && announced && pointer.send({ ...page, cursor })) { announced = text; presenceSentAt = Date.now(); return; }
    announced = text;
    joinedPage = id;
    presenceSentAt = Date.now();
    presenceBusy = true;
    try {
      const alive = await sendLivePresence(client, page, page ? cursor : null);
      if (!alive && connected.value) { connected.value = false; joinedPage = null; openStream(); }
    } catch { announced = ''; }
    finally { presenceBusy = false; }
    if (JSON.stringify([activeRef.value ? selectedId.value : null, activeRef.value ? cursor : null]) !== text) announce();
  }

  function setCursor(next: LiveCursor | null): void {
    if (sameValue(cursor, next)) return;
    cursor = next;
    announce();
  }

  const pageVisitors = computed<LiveVisitor[]>(() => {
    const everyone = (members.value[selectedId.value] ?? []).map((person) => person.id);
    return [...visitors.value].filter(([, visitor]) => visitor.pageId === selectedId.value && visitor.person.id !== me.value?.id)
      .map(([id, visitor]) => ({ client: id, person: visitor.person, color: personColor(visitor.person.id, everyone), cursor: visitor.cursor }));
  });
  const pointer = useLivePointer(client, () => (connected.value && activeRef.value && joinedPage === selectedId.value && pageVisitors.value.length ? activeRef.value : null), receive);

  /** People on each page, for the navigation. */
  const presentPeople = computed(() => {
    const result = new Map<string, LivePerson[]>();
    for (const { person, pageId } of visitors.value.values()) {
      if (person.id === me.value?.id) continue;
      const people = result.get(pageId) ?? [];
      if (!people.some((item) => item.id === person.id)) result.set(pageId, [...people, person]);
    }
    return result;
  });

  watch([selectedId, activeRef], ([id], [previous]) => {
    if (id !== previous) cursor = null;
    announce();
  }, { flush: 'post' });

  const heartbeat = window.setInterval(() => { if (joinedPage && document.visibilityState === 'visible') announce(true); }, PRESENCE_REFRESH);
  function wakeUp(): void {
    if (!running || document.visibilityState === 'hidden') return;
    if (!connected.value) { window.clearTimeout(reconnectTimer); reconnectTimer = undefined; openStream(); }
    void refresh();
    for (const [id, sync] of syncs) if (sync.dirty) schedule(id);
  }
  function flush(): void {
    for (const [id, sync] of syncs) if (sync.dirty || sync.timer !== undefined) void push(id, true);
  }
  function warnBeforeLeaving(event: BeforeUnloadEvent): void {
    const unsaved = [...syncs].some(([id, sync]) => isSharedPageId(id) && (sync.busy || sync.dirty));
    flush();
    if (unsaved && !connected.value) event.preventDefault();
  }
  window.addEventListener('online', wakeUp);
  document.addEventListener('visibilitychange', wakeUp);
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', warnBeforeLeaving);

  /** Learns which pages are shared before the regular sync starts, so that both never save the same page. */
  async function prepare(): Promise<void> {
    await refresh();
    if (library) { me.value = library.me; ownIds = new Set(library.own.map((item) => item.page)); }
  }
  async function start(): Promise<void> {
    if (running) return;
    running = true;
    if (library) await applyLibrary(library);
    openStream();
  }
  function stop(): void {
    pointer.disconnect();
    session += 1;
    running = false;
    library = null;
    refreshing = null;
    source?.close();
    source = undefined;
    window.clearTimeout(reconnectTimer);
    window.clearInterval(pollTimer);
    window.clearTimeout(presenceTimer);
    reconnectTimer = pollTimer = presenceTimer = undefined;
    syncs.forEach((sync) => window.clearTimeout(sync.timer));
    syncs.clear();
    ownIds = new Set();
    me.value = null;
    invitations.value = [];
    members.value = {};
    pageStates.value = {};
    visitors.value = new Map();
    connected.value = false;
    joinedPage = null;
    announced = '';
    if (pages.value.some((page) => isSharedPageId(page.id))) pages.value = pages.value.filter((page) => !isSharedPageId(page.id));
  }

  /** Local edits enter here. Returns whether the page is someone else's and needs no other saving. */
  function touched(id: string): boolean {
    if (syncs.has(id)) schedule(id);
    return isSharedPageId(id);
  }
  function touchOwnPages(): void {
    for (const id of ownIds) {
      const [sync, page] = [syncs.get(id), findPage(id)];
      if (sync && page && !sync.dirty && diffPage(sync.base, page, OWNER_PAGE_FIELDS)) schedule(id);
    }
  }

  /** Waits, for a moment at most, until everything written on shared pages has reached the server. */
  async function drain(): Promise<void> {
    flush();
    for (let turn = 0; turn < 20 && [...syncs.values()].some((sync) => sync.busy || sync.dirty); turn += 1) await new Promise((resolve) => { window.setTimeout(resolve, 100); });
  }

  async function answer(invitation: LiveInvitation, accept: boolean): Promise<string | null> {
    const page = await answerInvitation(invitation.id, accept);
    invitations.value = invitations.value.filter((item) => item.id !== invitation.id);
    await refresh();
    return accept ? sharedPageId(page) : null;
  }
  async function leave(id: string): Promise<void> {
    const page = sharedPageRef(id);
    if (!page) return;
    await leaveSharedPage(page);
    pages.value = pages.value.filter((item) => item.id !== id);
    drop(id);
    await refresh();
  }

  onBeforeUnmount(() => {
    flush();
    session += 1;
    running = false;
    source?.close();
    pointer.disconnect();
    window.clearInterval(heartbeat);
    window.clearInterval(pollTimer);
    window.clearTimeout(reconnectTimer);
    window.clearTimeout(presenceTimer);
    syncs.forEach((sync) => window.clearTimeout(sync.timer));
    window.removeEventListener('online', wakeUp);
    document.removeEventListener('visibilitychange', wakeUp);
    window.removeEventListener('pagehide', flush);
    window.removeEventListener('beforeunload', warnBeforeLeaving);
  });

  return {
    me, invitations, members, pageStates, connected, visitors: pageVisitors, presentPeople,
    isLive, prepare, start, stop, refresh, touched, touchOwnPages, setCursor, pointers: pointer.pointers, onPointer: pointer.onPointer, setPointer: pointer.set, sendDraft: pointer.sendDraft, onDraft: pointer.onDraft, playTime: pointer.playTime, answer, leave, drain,
  };
}
