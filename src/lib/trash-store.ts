import { trashExpired } from '@/domain/workspace/trash';
import type { WorkspacePage } from '@/domain/workspace/types';

/** Deleted pages of a space that only lives on this device. Those of an account are kept by the server. */
export interface StoredTrashPage { page: WorkspacePage; deletedAt: number }

const DATABASE_NAME = 'knote-trash';
const STORE_NAME = 'pages';
let database: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('No se pudo abrir la papelera.'));
  }).catch((error: unknown) => {
    database = null;
    throw error;
  });
  return database;
}

async function write(change: (store: IDBObjectStore) => void): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    change(transaction.objectStore(STORE_NAME));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('No se pudo guardar la papelera.'));
    transaction.onabort = () => reject(transaction.error || new Error('Se canceló el guardado de la papelera.'));
  });
}

export async function addTrashPages(pages: readonly WorkspacePage[]): Promise<void> {
  const deletedAt = Date.now();
  // Pages on screen are reactive, and those cannot be stored as they are.
  const copies = JSON.parse(JSON.stringify(pages)) as WorkspacePage[];
  await write((store) => { copies.forEach((page) => store.put({ page, deletedAt } satisfies StoredTrashPage, page.id)); });
}

export async function removeTrashPages(ids: readonly string[]): Promise<void> {
  await write((store) => { ids.forEach((id) => store.delete(id)); });
}

export async function listTrashPages(): Promise<StoredTrashPage[]> {
  const db = await openDatabase();
  const stored = await new Promise<StoredTrashPage[]>((resolve, reject) => {
    const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result as StoredTrashPage[]);
    request.onerror = () => reject(request.error || new Error('No se pudo leer la papelera.'));
  });
  const expired = stored.filter(({ deletedAt }) => trashExpired(deletedAt));
  if (expired.length) await removeTrashPages(expired.map(({ page }) => page.id)).catch(() => undefined);
  return stored.filter((item) => !expired.includes(item));
}
