export interface CloudSnapshot {
  pages: unknown[];
  todayTasks: unknown[];
  preferences: unknown;
  databaseViewStates: Record<string, unknown>;
}

export interface CloudLocalState {
  owner: string;
  snapshot: CloudSnapshot;
  baseSnapshot: CloudSnapshot | null;
  revisions: Record<string, number>;
  stateRevision: number;
  pending: boolean;
  /** Images the server refuses: this device has the only copy. */
  localImages?: string[];
  lastGuestSnapshot: string | null;
  updatedAt: number;
}

const DATABASE_NAME = 'knote-cloud-sync';
const STORE_NAME = 'workspaces';
let database: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (database) return database;
  database = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('No se pudo abrir la copia local de sincronización.'));
  }).catch((error: unknown) => {
    database = null;
    throw error;
  });
  return database;
}

export async function readCloudLocalState(owner: string): Promise<CloudLocalState | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(owner);
    request.onsuccess = () => resolve((request.result as CloudLocalState | undefined) ?? null);
    request.onerror = () => reject(request.error || new Error('No se pudo leer la copia local.'));
  });
}

export async function listCloudLocalStates(): Promise<CloudLocalState[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result as CloudLocalState[]);
    request.onerror = () => reject(request.error || new Error('No se pudieron leer las copias locales de sincronización.'));
  });
}

export function writeCloudLocalState(value: CloudLocalState): Promise<void> {
  return change((store) => { store.put({ ...value, updatedAt: Date.now() }, value.owner); });
}

export function deleteCloudLocalState(owner: string): Promise<void> {
  return change((store) => { store.delete(owner); });
}

/** Removes the copies of accounts that are no longer open here, unless they hold something the server does not have. */
export async function forgetClosedAccounts(open: string | null): Promise<boolean> {
  const closed = (await listCloudLocalStates()).filter((state) => state.owner !== open && !state.pending && !state.localImages?.length);
  for (const { owner } of closed) await deleteCloudLocalState(owner);
  return closed.length > 0;
}

async function change(edit: (store: IDBObjectStore) => void): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    edit(transaction.objectStore(STORE_NAME));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('No se pudo guardar la copia local.'));
    transaction.onabort = () => reject(transaction.error || new Error('Se canceló el guardado local.'));
  });
}
