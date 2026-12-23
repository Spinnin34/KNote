import { invoke, isTauri } from '@tauri-apps/api/core';

const DATABASE_NAME = 'knote-block-assets';
const STORE_NAME = 'images';
let database: Promise<IDBDatabase> | null = null;
const retainedImages = new Map<string, number>();

export function retainBlockImage(id: string): () => void {
  retainedImages.set(id, (retainedImages.get(id) ?? 0) + 1);
  return () => {
    const count = retainedImages.get(id) ?? 0;
    if (count > 1) retainedImages.set(id, count - 1);
    else retainedImages.delete(id);
  };
}

export function isBlockImageRetained(id: string): boolean {
  return retainedImages.has(id);
}

function openDatabase(): Promise<IDBDatabase> {
  if (database) return database;
  database = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('No se pudo abrir el almacenamiento de imágenes.'));
  });
  void database.catch(() => { database = null; });
  return database;
}

// An image can be asked for (to show it, or to upload it) before it has finished being prepared and stored.
const savingImages = new Map<string, Promise<Blob>>();

export async function saveBlockImage(image: Blob | Promise<Blob>, requestedId?: string): Promise<string> {
  const id = requestedId ?? crypto.randomUUID();
  const preparing = Promise.resolve(image);
  savingImages.set(id, preparing);
  try { return await storeBlockImage(await preparing, id); }
  finally { savingImages.delete(id); }
}

async function storeBlockImage(file: Blob, id: string): Promise<string> {
  if (isTauri()) {
    const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
    await invoke('save_asset', { id, mimeType: file.type, bytes });
    return id;
  }
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put(file, id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('No se pudo guardar la imagen.'));
    transaction.onabort = () => reject(transaction.error || new Error('Se canceló el guardado de la imagen.'));
  });
  return id;
}

export async function deleteBlockImage(id: string): Promise<void> {
  if (isTauri()) {
    await invoke('delete_asset', { id });
    return;
  }
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('No se pudo eliminar la imagen.'));
    transaction.onabort = () => reject(transaction.error || new Error('Se canceló la eliminación de la imagen.'));
  });
}

export async function listBlockImageIds(): Promise<string[]> {
  if (isTauri()) return invoke<string[]>('list_asset_ids');
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAllKeys();
    request.onsuccess = () => resolve(request.result.filter((key): key is string => typeof key === 'string'));
    request.onerror = () => reject(request.error || new Error('No se pudieron revisar las imágenes.'));
  });
}

export async function getBlockImage(id: string): Promise<Blob | null> {
  const saving = savingImages.get(id);
  if (saving) return saving.catch(() => null);
  if (isTauri()) {
    const asset = await invoke<{ bytes: number[]; mimeType: string } | null>('get_asset', { id });
    if (!asset) return null;
    const buffer = Uint8Array.from(asset.bytes).buffer as ArrayBuffer;
    return new Blob([buffer], { type: asset.mimeType });
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(id);
    request.onsuccess = async () => {
      if (request.result instanceof Blob) { resolve(request.result); return; }
      try {
        const response = await fetch(`/api/assets/${encodeURIComponent(id)}`, { credentials: 'same-origin', cache: 'no-store' });
        if (!response.ok) { resolve(null); return; }
        const remote = await response.blob();
        await storeBlockImage(remote, id).catch(() => undefined);
        resolve(remote);
      } catch { resolve(null); }
    };
    request.onerror = () => reject(request.error || new Error('No se pudo leer la imagen.'));
  });
}
