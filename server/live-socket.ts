import type { ServerWebSocket } from 'bun';
import { authenticatedProfile, cloudError, isResponse } from './cloud-http.js';
import { closeLiveInput, liveInput, openLiveInput } from './live.js';
import type { LiveInput } from './live-hub.js';

export interface LiveSocketData { client: string; subject: string; input: LiveInput }

/**
 * What someone is doing right now travels through an open connection, without a request
 * and its checks for every movement. The live stream carries it to the others.
 */
export async function acceptLiveSocket(request: Request, trusted: Request, upgrade: (data: LiveSocketData) => boolean): Promise<Response | undefined> {
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return cloudError('Se requiere una conexión WebSocket.', 426);
  if (request.headers.get('origin') !== new URL(trusted.url).origin) return cloudError('Origen no permitido.', 403);
  const profile = await authenticatedProfile(trusted);
  if (isResponse(profile)) return profile;
  const client = new URL(trusted.url).searchParams.get('client') ?? '';
  const data = { client, subject: profile.subject, input: { close: () => {} } };
  return upgrade(data) ? undefined : cloudError('No se pudo abrir la conexión.', 400);
}

export const liveSocket = {
  data: {} as LiveSocketData,
  maxPayloadLength: 512 * 1024,
  idleTimeout: 60,
  perMessageDeflate: false,
  open(socket: ServerWebSocket<LiveSocketData>) {
    Object.assign(socket.data.input, {
      close: () => socket.close(),
      send: (text: string) => { socket.send(text); },
      behind: () => socket.getBufferedAmount() > 64 * 1024,
    } satisfies LiveInput);
    if (!openLiveInput(socket.data.client, socket.data.subject, socket.data.input)) socket.close(1008);
  },
  message(socket: ServerWebSocket<LiveSocketData>, message: string | Buffer) {
    if (typeof message === 'string') liveInput(socket.data.client, socket.data.input, message);
  },
  close(socket: ServerWebSocket<LiveSocketData>) { closeLiveInput(socket.data.client, socket.data.input); },
};
