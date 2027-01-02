import type { WorkspacePage } from '@/domain/workspace/types';
import type { WorkspaceSnapshot } from '@/lib/desktop-vault';
import { pageAssetIds } from '@/lib/page-assets';

const TRANSFER_FORMAT = 'knote-encrypted-transfer';
const TRANSFER_VERSION = 1;
const KDF_ITERATIONS = 600_000;
/** What fits before encrypting. Writing it as text twice makes the file almost twice as big. */
const MAX_TRANSFER_CONTENT_BYTES = 96 * 1024 * 1024;
export const MAX_TRANSFER_FILE_BYTES = 192 * 1024 * 1024;
/** A file with any other kind of image could not be imported. */
const IMAGE_TYPE = /^image\/(?:png|jpeg|webp|gif|avif)$/i;
const DOWNLOADS = 6;

export interface TransferAssetInput {
  id: string;
  blob: Blob;
}

export interface PreparedWorkspaceTransfer {
  snapshot: WorkspaceSnapshot;
  assets: Array<{ id: string; blob: Blob }>;
}

export class TransferTooLargeError extends Error {
  constructor() {
    super('Tus notas y sus imágenes ocupan demasiado para un solo archivo.');
    this.name = 'TransferTooLargeError';
  }
}

export interface TransferImages {
  assets: TransferAssetInput[];
  /** Images in use that could not be read, and the pages they are on. */
  missing: string[];
  missingFrom: string[];
}

/** Every image the pages use, also those this device has not downloaded yet. */
export async function collectTransferImages(
  pages: readonly WorkspacePage[],
  read: (id: string) => Promise<Blob | null>,
  progress: (done: number, total: number) => void = () => undefined,
): Promise<TransferImages> {
  const titles = new Map<string, Set<string>>();
  for (const page of pages) for (const id of pageAssetIds(page)) titles.set(id, (titles.get(id) ?? new Set()).add(page.title || 'Sin título'));
  const ids = [...titles.keys()];
  const found = new Map<string, Blob>();
  let next = 0;
  let done = 0;
  progress(0, ids.length);
  await Promise.all(Array.from({ length: Math.min(DOWNLOADS, ids.length) }, async () => {
    while (next < ids.length) {
      const id = ids[next++];
      const blob = await read(id).catch(() => null);
      if (blob && IMAGE_TYPE.test(blob.type)) found.set(id, blob);
      progress(++done, ids.length);
    }
  }));
  const missing = ids.filter((id) => !found.has(id));
  return {
    assets: ids.flatMap((id) => { const blob = found.get(id); return blob ? [{ id, blob }] : []; }),
    missing, missingFrom: [...new Set(missing.flatMap((id) => [...titles.get(id)!]))],
  };
}

interface TransferPayload {
  format: string;
  version: number;
  exportedAt: string;
  snapshot: WorkspaceSnapshot;
  assets: Array<{ id: string; type: string; data: string }>;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function fromBase64(value: unknown, maximumBytes: number): Uint8Array {
  if (typeof value !== 'string' || value.length > Math.ceil(maximumBytes * 4 / 3) + 8) {
    throw new Error('El archivo de transferencia contiene datos demasiado grandes.');
  }
  let binary: string;
  try { binary = atob(value); }
  catch { throw new Error('El archivo de transferencia está dañado.'); }
  if (binary.length > maximumBytes) throw new Error('El archivo de transferencia contiene datos demasiado grandes.');
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function deriveTransferKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', toArrayBuffer(new TextEncoder().encode(password)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: toArrayBuffer(salt), iterations: KDF_ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function transferAad(): Uint8Array {
  return new TextEncoder().encode(`${TRANSFER_FORMAT}:${TRANSFER_VERSION}`);
}

export async function createEncryptedTransfer(
  snapshot: WorkspaceSnapshot,
  assets: readonly TransferAssetInput[],
  password: string,
): Promise<Blob> {
  const estimatedBytes = new TextEncoder().encode(JSON.stringify(snapshot)).byteLength
    + assets.reduce((total, asset) => total + asset.blob.size, 0);
  if (estimatedBytes > MAX_TRANSFER_CONTENT_BYTES) throw new TransferTooLargeError();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveTransferKey(password, salt);
  const payload: TransferPayload = {
    format: TRANSFER_FORMAT,
    version: TRANSFER_VERSION,
    exportedAt: new Date().toISOString(),
    snapshot,
    assets: [],
  };
  for (const { id, blob } of assets) {
    payload.assets.push({ id, type: blob.type || 'application/octet-stream', data: toBase64(new Uint8Array(await blob.arrayBuffer())) });
  }
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(transferAad()) }, key, toArrayBuffer(plaintext));
  const envelope = {
    format: TRANSFER_FORMAT,
    version: TRANSFER_VERSION,
    kdf: 'PBKDF2-SHA256',
    iterations: KDF_ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
  return new Blob([JSON.stringify(envelope)], { type: 'application/vnd.knote.transfer+json' });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export async function readEncryptedTransfer(file: File, password: string): Promise<PreparedWorkspaceTransfer> {
  if (file.size <= 0 || file.size > MAX_TRANSFER_FILE_BYTES) {
    throw new Error('El archivo debe ocupar menos de 192 MB.');
  }
  let envelope: unknown;
  try { envelope = JSON.parse(await file.text()); }
  catch { throw new Error('No se pudo leer el archivo. Elige una transferencia de KNote.'); }
  if (!isRecord(envelope)
    || envelope.format !== TRANSFER_FORMAT
    || envelope.version !== TRANSFER_VERSION
    || envelope.kdf !== 'PBKDF2-SHA256'
    || envelope.iterations !== KDF_ITERATIONS) {
    throw new Error('El formato del archivo no es compatible.');
  }

  const salt = fromBase64(envelope.salt, 16);
  const iv = fromBase64(envelope.iv, 12);
  const ciphertext = fromBase64(envelope.ciphertext, MAX_TRANSFER_FILE_BYTES);
  if (salt.length !== 16 || iv.length !== 12) throw new Error('El archivo de transferencia está dañado.');
  let plaintext: ArrayBuffer;
  try {
    const key = await deriveTransferKey(password, salt);
    plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(transferAad()) }, key, toArrayBuffer(ciphertext));
  } catch { throw new Error('La contraseña no es correcta o el archivo está dañado.'); }

  let payload: unknown;
  try { payload = JSON.parse(new TextDecoder().decode(plaintext)); }
  catch { throw new Error('El contenido descifrado no es válido.'); }
  if (!isRecord(payload) || payload.format !== TRANSFER_FORMAT || payload.version !== TRANSFER_VERSION
    || !isRecord(payload.snapshot) || !Array.isArray(payload.snapshot.pages)
    || !Array.isArray(payload.snapshot.todayTasks) || !isRecord(payload.snapshot.preferences)
    || !isRecord(payload.snapshot.databaseViewStates) || !Array.isArray(payload.assets)) {
    throw new Error('La transferencia no contiene un espacio de trabajo de KNote válido.');
  }

  const assets: PreparedWorkspaceTransfer['assets'] = [];
  let totalAssetBytes = 0;
  for (const item of payload.assets) {
    if (!isRecord(item) || typeof item.id !== 'string' || !/^[\da-f-]{20,}$/i.test(item.id)
      || typeof item.type !== 'string' || !IMAGE_TYPE.test(item.type)) {
      throw new Error('La transferencia contiene una imagen no válida.');
    }
    const bytes = fromBase64(item.data, MAX_TRANSFER_FILE_BYTES);
    totalAssetBytes += bytes.length;
    if (totalAssetBytes > MAX_TRANSFER_FILE_BYTES) throw new Error('La transferencia de imágenes supera el límite permitido.');
    assets.push({ id: item.id, blob: new Blob([bytes.buffer as ArrayBuffer], { type: item.type }) });
  }

  return { snapshot: payload.snapshot as WorkspaceSnapshot, assets };
}
