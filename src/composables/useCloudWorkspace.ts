import { combinePages, combineState, mergeState, type SharedState } from '@/domain/live/combine';
import { mergePage, sameValue } from '@/domain/live/page-patch';
import { ownPages } from '@/domain/live/shared-pages';
import { keepFieldCaret, writeFields } from '@/domain/live/write-fields';
import { normalizeDatabaseViewStates, normalizePages, normalizePreferences, normalizeTodayTasks } from '@/domain/workspace/normalizers';
import { onBeforeUnmount, ref, type Ref } from 'vue';
import type { ToastItem } from '@/components/ui/ToastViewport.vue';
import type { DatabaseViewState, TodayTask, WorkspacePage, WorkspacePreferences } from '@/domain/workspace/types';
import { getBlockImage } from '@/lib/block-images';
import { deleteCloudLocalState, readCloudLocalState, writeCloudLocalState, type CloudLocalState, type CloudSnapshot } from '@/lib/cloud-cache';
import {
  checkCloudAssets, CloudConflictError, CloudRequestError, deleteCloudPage, fetchCloudWorkspace, mergeCloudWorkspace,
  putCloudPage, putCloudState, resolveCloudConflict, uploadCloudAsset,
  type CloudConflict, type CloudWorkspaceResponse,
} from '@/lib/cloud-workspace-api';
import { isDesktopRuntime } from '@/lib/desktop-vault';
import { pageAssetIds } from '@/lib/page-assets';

type CloudStatus = 'local' | 'loading' | 'synced' | 'syncing' | 'pending' | 'conflict' | 'error';
export type CloudSaveResult = 'synced' | 'pending' | 'retry' | 'conflict';

interface CloudWorkspaceOptions {
  pages: Ref<WorkspacePage[]>;
  todayTasks: Ref<TodayTask[]>;
  preferences: Ref<WorkspacePreferences>;
  databaseViewStates: Ref<Record<string, DatabaseViewState>>;
  applySnapshot: (snapshot: CloudSnapshot) => void;
  notify: (title: string, description: string, color?: ToastItem['color']) => void;
  /** Pages edited together are saved by the live connection, change by change. */
  isLivePage?: (pageId: string) => boolean;
  /** Called just before writing what changed outside this screen. */
  beforeRemote?: () => void;
}

function cloneSnapshot(snapshot: CloudSnapshot): CloudSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as CloudSnapshot;
}

function snapshotSignature(snapshot: CloudSnapshot): string {
  return JSON.stringify(snapshot);
}

function pageMap(snapshot: CloudSnapshot): Map<string, WorkspacePage> {
  return new Map((snapshot.pages as WorkspacePage[]).map((page) => [page.id, page]));
}

function workspaceFields({ todayTasks, preferences, databaseViewStates }: CloudSnapshot) {
  return { todayTasks, preferences, databaseViewStates };
}

function preservePendingChanges(
  previous: CloudLocalState, submitted: CloudSnapshot, local: CloudSnapshot,
  response: CloudWorkspaceResponse, resolved: CloudConflict,
): CloudLocalState {
  const remote = response.snapshot;
  const previousBase = previous.baseSnapshot ?? remote;
  const basePages = pageMap(previousBase);
  const localPages = pageMap(local);
  const resolvedPageId = resolved.kind === 'page' ? resolved.pageId : null;
  const submittedPage = resolvedPageId ? pageMap(submitted).get(resolvedPageId) : undefined;
  const remotePages = pageMap(remote);
  const snapshotPages = new Map(remotePages);
  const comparisonPages = new Map(remotePages);
  const revisions = { ...response.revisions };
  let pendingPages = false;

  const pageIds = new Set([...basePages.keys(), ...localPages.keys()]);
  if (resolvedPageId) pageIds.add(resolvedPageId);
  for (const id of pageIds) {
    // The choice applies to the version at submission. An edit made afterwards is still pending.
    const basePage = id === resolvedPageId ? submittedPage : basePages.get(id);
    const localPage = localPages.get(id);
    if (JSON.stringify(localPage) === JSON.stringify(basePage)
      || JSON.stringify(localPage) === JSON.stringify(remotePages.get(id))) continue;

    pendingPages = true;
    if (localPage) snapshotPages.set(id, localPage);
    else snapshotPages.delete(id);
    // Keep the revision the edit was made against. A remote edit must still produce a conflict.
    if (basePage) comparisonPages.set(id, basePage);
    else comparisonPages.delete(id);
    if (previous.revisions[id] !== undefined) revisions[id] = previous.revisions[id];
    else delete revisions[id];
  }

  const localFields = workspaceFields(local);
  const remoteFields = workspaceFields(remote);
  const baseFields = workspaceFields(resolved.kind === 'state' ? submitted : previousBase);
  const pendingState = JSON.stringify(localFields) !== JSON.stringify(baseFields)
    && JSON.stringify(localFields) !== JSON.stringify(remoteFields);

  return {
    ...previous,
    snapshot: { pages: [...snapshotPages.values()], ...(pendingState ? localFields : remoteFields) },
    baseSnapshot: { pages: [...comparisonPages.values()], ...(pendingState ? baseFields : remoteFields) },
    revisions,
    stateRevision: pendingState ? previous.stateRevision : response.stateRevision,
    pending: pendingPages || pendingState || response.conflicts.length > 0,
    updatedAt: Date.now(),
  };
}

const plainPage = (page: WorkspacePage) => cloneSnapshot({ pages: normalizePages([page]) } as CloudSnapshot).pages[0] as WorkspacePage;
const plainState = (value: Omit<CloudSnapshot, 'pages'>): SharedState => JSON.parse(JSON.stringify({
  todayTasks: normalizeTodayTasks(value.todayTasks), preferences: normalizePreferences(value.preferences), databaseViewStates: normalizeDatabaseViewStates(value.databaseViewStates),
})) as SharedState;

function cloudHasData(snapshot: CloudSnapshot): boolean {
  return snapshot.pages.length > 0 || snapshot.todayTasks.length > 0;
}

function assetIds(snapshot: CloudSnapshot): string[] {
  return [...new Set((snapshot.pages as WorkspacePage[]).flatMap((page) => page && typeof page === 'object' ? pageAssetIds(page) : []))];
}

/** The server will not take this as it is, however many times it is sent. Anything else affects the whole sync. */
function isRefused(error: unknown): error is CloudRequestError {
  return error instanceof CloudRequestError && (error.status === 400 || error.status === 413);
}

export function useCloudWorkspace(options: CloudWorkspaceOptions) {
  const { pages, todayTasks, preferences, databaseViewStates, applySnapshot, notify } = options;
  const isLivePage = options.isLivePage ?? (() => false);
  const status = ref<CloudStatus>(isDesktopRuntime() ? 'local' : 'loading');
  const active = ref(false);
  const ready = ref(isDesktopRuntime());
  const owner = ref<string | null>(null);
  const conflicts = ref<CloudConflict[]>([]);
  const isResolving = ref(false);
  let state: CloudLocalState | null = null;
  let syncQueue: Promise<void> = Promise.resolve();
  let workspaceGeneration = 0;
  let blockedPages = new Set<string>();
  let stateBlocked = false;
  let syncingPages: Map<string, WorkspacePage> | null = null;
  // Each problem is told once, not on every save.
  const reportedImages = new Set<string>();
  const reportedPages = new Set<string>();

  function updateConflicts(items: CloudConflict[]): void {
    conflicts.value = items;
    blockedPages = new Set(items.flatMap((item) => item.kind === 'page' && item.pageId ? [item.pageId] : []));
    stateBlocked = items.some((item) => item.kind === 'state');
  }

  function currentSnapshot(): CloudSnapshot {
    return {
      pages: ownPages(pages.value),
      todayTasks: todayTasks.value,
      preferences: preferences.value,
      databaseViewStates: databaseViewStates.value,
    };
  }

  function saveStateLocally(pending: boolean): Promise<void> {
    if (!owner.value || !state) return Promise.resolve();
    state = { ...state, snapshot: cloneSnapshot(currentSnapshot()), pending, updatedAt: Date.now() };
    return writeCloudLocalState(state);
  }

  /**
   * Uploads the images the server does not have yet. One that cannot be uploaded does not hold back the text:
   * its page keeps pointing to it, and every sync tries again. Resolves to those that only this device has.
   */
  async function ensureAssets(snapshot: CloudSnapshot): Promise<string[]> {
    const ids = assetIds(snapshot);
    const failed = new Set<string>();
    const onlyHere: string[] = [];
    for (let offset = 0; offset < ids.length; offset += 500) {
      const group = ids.slice(offset, offset + 500);
      const existing = await checkCloudAssets(group);
      for (const id of group) {
        if (existing.has(id)) continue;
        const local = await getBlockImage(id).catch(() => null);
        if (!local) { failed.add(id); continue; }
        try { await uploadCloudAsset(id, local); }
        catch (error) { if (!isRefused(error)) throw error; failed.add(id); onlyHere.push(id); }
      }
    }
    const fresh = [...failed].filter((id) => !reportedImages.has(id));
    if (!fresh.length) return onlyHere;
    fresh.forEach((id) => reportedImages.add(id));
    const affected = (snapshot.pages as WorkspacePage[]).filter((page) => pageAssetIds(page).some((id) => fresh.includes(id)));
    notify(
      fresh.length === 1 ? 'No se pudo subir una imagen' : `No se pudieron subir ${fresh.length} imágenes`,
      `${affected.slice(0, 3).map((page) => `«${page.title || 'Sin título'}»`).join(', ')}${affected.length > 3 ? ` y ${affected.length - 3} más` : ''}: el resto del contenido se guarda igual.`,
      'warning',
    );
    return onlyHere;
  }

  function showState(next: SharedState): void {
    if (!sameValue(next.todayTasks, todayTasks.value)) todayTasks.value = next.todayTasks;
    if (!sameValue(next.preferences, preferences.value)) preferences.value = { ...next.preferences };
    if (!sameValue(next.databaseViewStates, databaseViewStates.value)) databaseViewStates.value = next.databaseViewStates;
  }

  /**
   * Two devices that changed different things do not need anyone to choose: both edits are saved together.
   * The rest stay blocked until the person decides. Resolves to false when the account was closed meanwhile.
   */
  async function combineConflicts(raised: ReadonlySet<string>, snapshot: CloudSnapshot, agreed: Map<string, WorkspacePage>, generation: number): Promise<boolean> {
    const remote = await fetchCloudWorkspace();
    if (generation !== workspaceGeneration || !state) return false;
    const combined: string[] = [];
    for (const conflict of remote.conflicts) {
      if (!raised.has(conflict.id) || !conflict.cloudVersion) continue;
      // An older version waiting for an answer is not part of this one.
      if (remote.conflicts.some((other) => other !== conflict && other.kind === conflict.kind && other.pageId === conflict.pageId)) continue;
      try {
        if (conflict.kind === 'page' && conflict.pageId) {
          const id = conflict.pageId;
          const [base, sent] = [agreed.get(id), pageMap(snapshot).get(id)];
          if (!base || !sent) continue;
          const merged = combinePages(plainPage(base), plainPage(sent), plainPage(conflict.cloudVersion as WorkspacePage));
          if (!merged) continue;
          const response = await resolveCloudConflict(conflict.id, 'local', merged);
          if (generation !== workspaceGeneration || !state) return false;
          const here = ownPages(pages.value).find((page) => page.id === id);
          if (here) {
            // It may have gone on being written while it was saved.
            const next = mergePage(plainPage(sent), plainPage(here), merged);
            if (!sameValue(here, next)) { keepFieldCaret(); writeFields(here, next); }
          }
          const saved = here && sameValue(plainPage(here), merged) ? JSON.parse(JSON.stringify(here)) as WorkspacePage : merged;
          agreed.set(id, saved);
          snapshot.pages = (snapshot.pages as WorkspacePage[]).map((page) => page.id === id ? saved : page);
          state.revisions[id] = response.revisions[id] ?? state.revisions[id];
          blockedPages.delete(id);
          combined.push(`«${merged.title || 'Sin título'}»`);
        } else if (conflict.kind === 'state' && state.baseSnapshot) {
          const sent = plainState(snapshot);
          const merged = combineState(plainState(state.baseSnapshot), sent, plainState(conflict.cloudVersion as CloudSnapshot));
          if (!merged) continue;
          const response = await resolveCloudConflict(conflict.id, 'local', merged);
          if (generation !== workspaceGeneration || !state) return false;
          showState(mergeState(sent, plainState(currentSnapshot()), merged));
          Object.assign(snapshot, sameValue(plainState(currentSnapshot()), merged) ? JSON.parse(JSON.stringify(workspaceFields(currentSnapshot()))) : merged);
          state.stateRevision = response.stateRevision;
          stateBlocked = false;
        }
      } catch (error) {
        // It changed once more: that new conflict is shown.
        if (!(error instanceof CloudConflictError)) throw error;
      }
    }
    if (combined.length) notify('Cambios combinados', `${combined.slice(0, 3).join(', ')}${combined.length > 3 ? ` y ${combined.length - 3} más` : ''}: se guardó lo de este dispositivo y lo que había en la nube.`, 'info');
    return true;
  }

  async function queueSync(serializedSnapshot: string): Promise<CloudSaveResult> {
    if (!owner.value || !state) return 'synced';
    const generation = workspaceGeneration;
    const pulled = pulls;
    const localSave = saveStateLocally(true).then(
      () => ({ saved: true } as const),
      (error: unknown) => ({ saved: false, error } as const),
    );
    const operation = async (): Promise<CloudSaveResult> => {
      const local = await localSave;
      // Saving a copy from before a pull would undo what the pull brought.
      const snapshot = pulled === pulls ? JSON.parse(serializedSnapshot) as CloudSnapshot : cloneSnapshot(currentSnapshot());
      if (generation !== workspaceGeneration || !state) return 'pending';
      if (!local.saved) {
        status.value = 'error';
        throw local.error;
      }
      if (!navigator.onLine) {
        status.value = 'pending';
        return 'pending';
      }
      const alreadyPending = status.value === 'pending';
      status.value = 'syncing';
      try {
        const localImages = await ensureAssets(snapshot);
        if (generation !== workspaceGeneration || !state) return 'pending';
        state.localImages = localImages;
        if (!state.baseSnapshot) {
          const initial = await fetchCloudWorkspace();
          if (generation !== workspaceGeneration || !state) return 'pending';
          state = {
            ...state, baseSnapshot: cloneSnapshot(initial.snapshot),
            revisions: initial.revisions, stateRevision: initial.stateRevision, pending: true,
          };
          updateConflicts(initial.conflicts);
        }

        const base = state.baseSnapshot;
        if (!base) throw new Error('No hay una revisión base para sincronizar.');
        const previousPages = syncingPages = pageMap(base);
        const nextPages = pageMap(snapshot);
        let refused = false;
        /** Conflicts that came up just now, with what is being sent from here. */
        const raised = new Set<string>();
        for (const [pageId, page] of nextPages) {
          if (generation !== workspaceGeneration) return 'pending';
          const previous = previousPages.get(pageId);
          if (JSON.stringify(previous) === JSON.stringify(page) || blockedPages.has(pageId) || isLivePage(pageId)) continue;
          try {
            const result = await putCloudPage(page, state.revisions[pageId] ?? 0);
            if (generation !== workspaceGeneration) return 'pending';
            state.revisions[pageId] = result.revision;
            previousPages.set(pageId, JSON.parse(JSON.stringify(page)) as WorkspacePage);
            reportedPages.delete(pageId);
            state.baseSnapshot = { ...state.baseSnapshot!, pages: [...previousPages.values()] };
            await writeCloudLocalState(state);
          } catch (error) {
            if (generation !== workspaceGeneration) return 'pending';
            if (error instanceof CloudConflictError) { blockedPages.add(pageId); raised.add(error.conflictId); }
            else if (isRefused(error)) {
              // It stays pending on this device, and the other pages go on.
              refused = true;
              if (!reportedPages.has(pageId)) notify('Una página no se pudo subir', `«${page.title || 'Sin título'}»: ${error.message} Las demás se guardan con normalidad.`, 'warning');
              reportedPages.add(pageId);
            } else throw error;
          }
        }
        for (const [pageId] of previousPages) {
          if (generation !== workspaceGeneration) return 'pending';
          if (nextPages.has(pageId) || blockedPages.has(pageId)) continue;
          try {
            await deleteCloudPage(pageId, state.revisions[pageId] ?? 0);
            if (generation !== workspaceGeneration) return 'pending';
            previousPages.delete(pageId);
            delete state.revisions[pageId];
            state.baseSnapshot = { ...state.baseSnapshot!, pages: [...previousPages.values()] };
            await writeCloudLocalState(state);
          } catch (error) {
            if (generation !== workspaceGeneration) return 'pending';
            if (error instanceof CloudConflictError) blockedPages.add(pageId);
            else throw error;
          }
        }

        const previousState = workspaceFields(base);
        if (generation !== workspaceGeneration) return 'pending';
        const nextState = workspaceFields(snapshot);
        if (!stateBlocked && JSON.stringify(previousState) !== JSON.stringify(nextState)) {
          try {
            const result = await putCloudState(nextState, state.stateRevision);
            if (generation !== workspaceGeneration) return 'pending';
            state.stateRevision = result.revision;
            state.baseSnapshot = { ...state.baseSnapshot!, ...nextState };
            await writeCloudLocalState(state);
          } catch (error) {
            if (generation !== workspaceGeneration) return 'pending';
            if (error instanceof CloudConflictError) { stateBlocked = true; raised.add(error.conflictId); }
            else throw error;
          }
        }

        if (generation !== workspaceGeneration) return 'pending';
        if (raised.size && !await combineConflicts(raised, snapshot, previousPages, generation)) return 'pending';
        state.baseSnapshot = {
          pages: [...previousPages.values()],
          todayTasks: stateBlocked ? base.todayTasks : snapshot.todayTasks,
          preferences: stateBlocked ? base.preferences : snapshot.preferences,
          databaseViewStates: stateBlocked ? base.databaseViewStates : snapshot.databaseViewStates,
        };
        const hadConflict = blockedPages.size > 0 || stateBlocked;
        if (hadConflict) {
          const remote = await fetchCloudWorkspace();
          if (generation !== workspaceGeneration) return 'pending';
          // Refresh the work list without rebasing unacknowledged local edits onto unrelated remote changes.
          updateConflicts(remote.conflicts);
          const stillBlocked = blockedPages.size > 0 || stateBlocked;
          status.value = stillBlocked ? 'conflict' : 'pending';
          await saveStateLocally(true);
          return stillBlocked ? 'conflict' : 'retry';
        }
        // What others write in the meantime is already saved: it does not leave anything pending here.
        const settled = (value: CloudSnapshot) => JSON.stringify({ ...value, pages: (value.pages as WorkspacePage[]).filter((page) => !isLivePage(page.id)) });
        const pending = settled(currentSnapshot()) !== settled(snapshot);
        status.value = refused ? 'pending' : pending ? 'syncing' : 'synced';
        await saveStateLocally(pending || refused);
        return pending || refused ? 'pending' : 'synced';
      } catch (error) {
        if (generation !== workspaceGeneration) return 'pending';
        status.value = 'pending';
        await saveStateLocally(true);
        if (!navigator.onLine) return 'pending';
        if (!alreadyPending) notify(
          'Sincronización pendiente',
          error instanceof Error ? error.message : 'Los cambios están en este dispositivo.',
          'warning',
        );
        return error instanceof CloudRequestError && error.retryable ? 'retry' : 'pending';
      }
    };

    let result: CloudSaveResult = 'pending';
    const next = syncQueue.catch(() => undefined).then(async () => { result = await operation(); });
    syncQueue = next;
    await next;
    return result;
  }

  function acceptResponse(response: CloudWorkspaceResponse, accountOwner: string, lastGuestSnapshot: string | null, pending = false): void {
    workspaceGeneration += 1;
    owner.value = accountOwner;
    active.value = true;
    updateConflicts(response.conflicts);
    const current = pending && state ? cloneSnapshot(state.snapshot) : cloneSnapshot(response.snapshot);
    state = {
      owner: accountOwner,
      snapshot: current,
      baseSnapshot: pending && state?.baseSnapshot ? cloneSnapshot(state.baseSnapshot) : cloneSnapshot(response.snapshot),
      revisions: pending && state ? { ...state.revisions } : { ...response.revisions },
      stateRevision: pending && state ? state.stateRevision : response.stateRevision,
      pending: pending || response.conflicts.length > 0,
      lastGuestSnapshot,
      updatedAt: Date.now(),
    };
    applySnapshot(current);
    ready.value = true;
    status.value = response.conflicts.length ? 'conflict' : pending ? 'pending' : 'synced';
    void writeCloudLocalState(state);
    if (pending) void queueSync(JSON.stringify(current));
  }

  async function connect(accountOwner: string, localSnapshot: CloudSnapshot, localStorageExists: boolean): Promise<void> {
    workspaceGeneration += 1;
    status.value = 'loading';
    ready.value = false;
    const guestSignature = localStorageExists ? snapshotSignature(localSnapshot) : null;
    const [cached] = await Promise.all([readCloudLocalState(accountOwner).catch(() => null)]);
    state = cached;
    let remote: CloudWorkspaceResponse;
    try { remote = await fetchCloudWorkspace(); }
    catch (error) {
      if (cached) {
        owner.value = accountOwner;
        active.value = true;
        applySnapshot(cached.snapshot);
        ready.value = true;
        status.value = 'pending';
        if (cached.pending) void queueSync(JSON.stringify(cached.snapshot));
        return;
      }
      owner.value = accountOwner;
      active.value = false;
      status.value = 'error';
      ready.value = true;
      notify('No se pudo abrir la nube', error instanceof Error ? error.message : 'KNote conservará el espacio local.', 'warning');
      return;
    }

    if (cached?.pending && cached.baseSnapshot) {
      acceptResponse(remote, accountOwner, cached.lastGuestSnapshot, true);
      return;
    }

    const localUnreviewed = Boolean(localStorageExists && guestSignature && guestSignature !== cached?.lastGuestSnapshot);
    if (localUnreviewed && cloudHasData(remote.snapshot)) {
      // The account's own space opens directly. What was written without an account stays untouched on this device.
      acceptResponse(remote, accountOwner, guestSignature);
      return;
    }

    if (localUnreviewed && !cloudHasData(localSnapshot)) {
      // No content to import; the existing local seed/demo data should not shadow the account.
      acceptResponse(remote, accountOwner, guestSignature);
      return;
    }

    if (localUnreviewed && !cloudHasData(remote.snapshot)) {
      try {
        await ensureAssets(localSnapshot);
        const merged = await mergeCloudWorkspace(localSnapshot);
        acceptResponse(merged, accountOwner, guestSignature);
      } catch (error) {
        owner.value = accountOwner;
        active.value = false;
        applySnapshot(localSnapshot);
        ready.value = true;
        status.value = 'error';
        notify('No se pudo importar el espacio', error instanceof Error ? error.message : 'Los datos locales siguen intactos.', 'warning');
      }
      return;
    }

    acceptResponse(remote, accountOwner, cached?.lastGuestSnapshot ?? guestSignature);
  }

  function activateGuest(snapshot: CloudSnapshot): void {
    workspaceGeneration += 1;
    owner.value = null;
    active.value = false;
    state = null;
    updateConflicts([]);
    applySnapshot(snapshot);
    ready.value = true;
    status.value = 'local';
  }

  /** Whether this device has something of the account that the server does not. */
  async function unsent(): Promise<boolean> {
    if (!owner.value || !state) return false;
    // Another tab may have left it there.
    const stored = await readCloudLocalState(owner.value).catch(() => null);
    return state.pending || Boolean(stored?.pending) || conflicts.value.length > 0 || Boolean(state.localImages?.length);
  }
  /** Leaves the account and shows the space without one. Its copy goes too, unless there is something to send. */
  async function leave(guest: CloudSnapshot, keepUnsent: boolean): Promise<void> {
    const account = owner.value;
    const keep = keepUnsent && await unsent();
    activateGuest(guest);
    await syncQueue.catch(() => undefined);
    if (account && !keep) await deleteCloudLocalState(account);
  }

  async function resolveConflict(id: string, choice: 'cloud' | 'local' | 'both'): Promise<boolean> {
    if (isResolving.value || !active.value || !owner.value) return false;
    const generation = workspaceGeneration;
    isResolving.value = true;

    const resolution = syncQueue.catch(() => undefined).then(async () => {
      const conflict = conflicts.value.find((item) => item.id === id);
      if (!conflict || !state || generation !== workspaceGeneration) return false;
      await saveStateLocally(true);
      if (generation !== workspaceGeneration || !state) return false;
      const previous = state;
      const local = cloneSnapshot(currentSnapshot());
      let localVersion: unknown;
      if (choice !== 'cloud' && previous.baseSnapshot) {
        if (conflict.kind === 'page' && conflict.pageId) {
          const currentPage = pageMap(local).get(conflict.pageId);
          const basePage = pageMap(previous.baseSnapshot).get(conflict.pageId);
          if (JSON.stringify(currentPage) !== JSON.stringify(basePage)) {
            if (currentPage) await ensureAssets({ ...local, pages: [currentPage] });
            localVersion = currentPage ?? null;
          }
        } else if (conflict.kind === 'state') {
          const currentFields = workspaceFields(local);
          if (JSON.stringify(currentFields) !== JSON.stringify(workspaceFields(previous.baseSnapshot))) {
            localVersion = currentFields;
          }
        }
      }
      if (generation !== workspaceGeneration) return false;
      const response = await resolveCloudConflict(id, choice, localVersion);
      if (generation !== workspaceGeneration) return false;

      const next = preservePendingChanges(previous, local, cloneSnapshot(currentSnapshot()), response, conflict);
      const resolvedGeneration = ++workspaceGeneration;
      state = next;
      updateConflicts(response.conflicts);
      applySnapshot(cloneSnapshot(next.snapshot));
      status.value = response.conflicts.length ? 'conflict' : next.pending ? 'pending' : 'synced';
      await writeCloudLocalState(next).catch(() => {
        if (resolvedGeneration === workspaceGeneration) {
          notify('No se guardó la copia local', 'Mantén abierta esta pestaña y reintenta el guardado.', 'warning');
        }
      });
      if (resolvedGeneration !== workspaceGeneration) return false;
      notify('Conflicto resuelto', choice === 'both' ? 'Se conservaron las dos versiones.' : 'Se aplicó la versión elegida.');
      return true;
    });
    syncQueue = resolution.then(() => undefined, () => undefined);

    try {
      return await resolution;
    } catch (error) {
      if (generation === workspaceGeneration) {
        notify('No se pudo resolver el conflicto', error instanceof Error ? error.message : 'Inténtalo de nuevo.', 'destructive');
      }
      return false;
    } finally { isResolving.value = false; }
  }

  let pulling: Promise<string[]> | null = null;
  let pulls = 0;
  /**
   * Brings in what changed in the account outside this screen, such as the work of a connected agent, and
   * keeps what is being written here. Resolves to the pages that were deleted elsewhere.
   */
  function pull(): Promise<string[]> {
    if (pulling) return pulling;
    const task = syncQueue.catch(() => undefined).then(async () => {
      // Another notice from here on may be about something this request does not include.
      pulling = null;
      if (!active.value || !state?.baseSnapshot || !navigator.onLine) return [];
      const generation = workspaceGeneration;
      const remote = await fetchCloudWorkspace();
      if (generation !== workspaceGeneration || !state?.baseSnapshot) return [];
      pulls += 1;
      const agreed = pageMap(state.baseSnapshot);
      const theirs = pageMap(remote.snapshot);
      const mine = new Map(ownPages(pages.value).map((page) => [page.id, page]));
      const arrived: WorkspacePage[] = [];
      const removed: string[] = [];
      let pending = false;
      options.beforeRemote?.();
      for (const [id, page] of theirs) {
        const [base, local] = [agreed.get(id), mine.get(id)];
        const revision = remote.revisions[id];
        // Pages edited together arrive through the live connection.
        if (state.revisions[id] === revision || blockedPages.has(id) || (local && isLivePage(id))) continue;
        // It was deleted here, or created on both sides: the regular sync compares them.
        if (Boolean(base) !== Boolean(local)) continue;
        const next = plainPage(page);
        if (base && local) {
          const [before, current] = [plainPage(base), plainPage(local)];
          const merged = sameValue(before, current) ? next : mergePage(before, current, next);
          pending ||= !sameValue(merged, next);
          if (!sameValue(local, merged)) { keepFieldCaret(); writeFields(local, merged); }
        } else arrived.push(next);
        agreed.set(id, plainPage(page));
        state.revisions[id] = revision;
      }
      for (const [id, base] of [...agreed]) {
        if (theirs.has(id) || blockedPages.has(id)) continue;
        const local = mine.get(id);
        agreed.delete(id);
        delete state.revisions[id];
        // What was being written here is worth more than the deletion.
        if (local && sameValue(plainPage(base), plainPage(local))) removed.push(id);
        else pending ||= Boolean(local);
      }
      if (arrived.length || removed.length) pages.value = [...pages.value.filter((page) => !removed.includes(page.id)), ...arrived.map((page) => ({ ...page }))];

      let fields = workspaceFields(state.baseSnapshot);
      if (remote.stateRevision !== state.stateRevision && !stateBlocked) {
        const next = plainState(remote.snapshot);
        const merged = mergeState(plainState(fields as CloudSnapshot), { todayTasks: todayTasks.value, preferences: preferences.value, databaseViewStates: databaseViewStates.value }, next);
        showState(merged);
        pending ||= !sameValue(merged, next);
        fields = cloneSnapshot({ pages: [], ...next } as CloudSnapshot);
        state.stateRevision = remote.stateRevision;
      }
      const { todayTasks: todayBase, preferences: lookBase, databaseViewStates: viewsBase } = fields;
      state.baseSnapshot = { pages: [...agreed.values()], todayTasks: todayBase, preferences: lookBase, databaseViewStates: viewsBase };
      await saveStateLocally(pending || state.pending).catch(() => undefined);
      if (pending) void queueSync(JSON.stringify(currentSnapshot()));
      return removed;
    });
    pulling = task.catch(() => []);
    syncQueue = task.then(() => undefined, () => undefined);
    return pulling;
  }

  /** The version of a page the server and this device last agreed on. */
  function pageVersion(pageId: string): { page: WorkspacePage; revision: number } | null {
    const page = state?.baseSnapshot && pageMap(state.baseSnapshot).get(pageId);
    return page && state ? { page, revision: state.revisions[pageId] ?? 0 } : null;
  }
  /** The live connection saved a page: from here on, this is the agreed version. */
  function acceptPageVersion(page: WorkspacePage, revision: number): void {
    if (!state?.baseSnapshot) return;
    const agreed = pageMap(state.baseSnapshot);
    agreed.set(page.id, page);
    syncingPages?.set(page.id, page);
    state.revisions[page.id] = revision;
    state.baseSnapshot = { ...state.baseSnapshot, pages: [...agreed.values()] };
    window.clearTimeout(versionTimer);
    versionTimer = window.setTimeout(() => { if (state) void saveStateLocally(state.pending).catch(() => undefined); }, 1_000);
  }
  let versionTimer: number | undefined;

  onBeforeUnmount(() => { workspaceGeneration += 1; window.clearTimeout(versionTimer); });

  return {
    status, active, ready, owner, conflicts, isResolving,
    connect, pull, activateGuest, unsent, leave, resolveConflict, pageVersion, acceptPageVersion,
    settled: () => syncQueue.catch(() => undefined),
    flush: (serializedSnapshot = JSON.stringify(currentSnapshot())) => queueSync(serializedSnapshot),
  };
}
