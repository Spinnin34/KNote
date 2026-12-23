import type { PagePatch } from '@/domain/live/page-patch';
import type { LiveCursor, LivePointer, LiveLibrary, LivePageRef, LivePerson } from '@/domain/live/protocol';
import type { WorkspacePage } from '@/domain/workspace/types';
import { CloudRequestError } from '@/lib/cloud-workspace-api';

export interface LiveVersion { page: WorkspacePage | null; revision: number }

async function call<T>(path: string, body?: unknown, options: { keepalive?: boolean; accept?: number } = {}): Promise<{ status: number; data: T }> {
  const response = await fetch('/api/live' + path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin', cache: 'no-store', keepalive: options.keepalive,
    headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).catch(() => { throw new CloudRequestError('No se pudo conectar con KNote.', 0); });
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok && response.status !== options.accept) {
    throw new CloudRequestError(data.error ?? 'No se pudo completar la operación.', response.status);
  }
  return { status: response.status, data };
}

const pageQuery = ({ owner, page }: LivePageRef) => `owner=${encodeURIComponent(owner)}&page=${encodeURIComponent(page)}`;

export async function fetchLiveLibrary(): Promise<LiveLibrary> { return (await call<LiveLibrary>('')).data; }
export async function fetchLivePage(ref: LivePageRef): Promise<LiveVersion> { return (await call<LiveVersion>('/page?' + pageQuery(ref))).data; }

/** Resolves to the new revision, or to the current version when someone else's edit arrived first. */
export async function sendLiveChange(client: string, ref: LivePageRef, revision: number, patch: PagePatch, keepalive = false): Promise<{ revision: number } | { crossed: LiveVersion }> {
  const { status, data } = await call<LiveVersion>('/change', { client, ...ref, revision, patch }, { accept: 409, keepalive });
  return status === 409 ? { crossed: data } : { revision: data.revision };
}
export async function sendLivePresence(client: string, ref: LivePageRef | null, cursor: LiveCursor | null, keepalive = false): Promise<boolean> {
  return (await call<{ connected: boolean }>('/presence', { client, owner: ref?.owner, page: ref?.page ?? null, cursor }, { keepalive })).data.connected;
}
export async function sendLivePointer(client: string, turn: number, time: number, pointer: LivePointer | null): Promise<void> { await call('/pointer', { client, turn, time, pointer }); }
export async function inviteToPage(page: string, username: string): Promise<LivePerson> {
  return (await call<{ person: LivePerson }>('/invite', { page, username })).data.person;
}
export async function answerInvitation(id: string, accept: boolean): Promise<LivePageRef> {
  return (await call<LivePageRef>('/answer', { id, accept })).data;
}
export async function removeFromPage(page: string, person: string): Promise<void> { await call('/remove', { page, person }); }
export async function leaveSharedPage(ref: LivePageRef): Promise<void> { await call('/remove', ref); }

export async function uploadMissingAssets(ref: LivePageRef, ids: string[], read: (id: string) => Promise<Blob | null>): Promise<void> {
  const send = async (path: string, init: RequestInit) => {
    const response = await fetch(path, { method: 'POST', credentials: 'same-origin', ...init }).catch(() => { throw new CloudRequestError('No se pudo conectar con KNote.', 0); });
    const data = await response.json().catch(() => ({})) as { existing?: string[]; error?: string };
    if (!response.ok) throw new CloudRequestError(data.error ?? 'No se pudo subir la imagen.', response.status);
    return data;
  };
  for (let offset = 0; offset < ids.length; offset += 500) {
    const group = ids.slice(offset, offset + 500);
    const { existing = [] } = await send('/api/assets/check?' + pageQuery(ref), { body: JSON.stringify({ ids: group }), headers: { 'Content-Type': 'application/json' } });
    for (const id of group) {
      const image = existing.includes(id) ? null : await read(id);
      if (image) await send(`/api/assets/upload?id=${encodeURIComponent(id)}&${pageQuery(ref)}`, { body: image, headers: { 'Content-Type': image.type } });
    }
  }
}
