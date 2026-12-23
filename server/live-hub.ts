import type { LiveCursor, LiveEvent, LivePerson } from '../src/domain/live/protocol.js';

export interface LiveInput {
  close: () => void;
  /** Movements go back through the same connection, when there is one. */
  send?: (text: string) => void;
  behind?: () => boolean;
}
export interface LiveConnection {
  client: string;
  subject: string;
  person: LivePerson;
  page: { owner: string; ownerId: string; pageId: string } | null;
  cursor: LiveCursor | null;
  /** Who can see this page, until the way it is shared changes. */
  audience: Set<string> | null;
  /** The order of the pointer positions that arrive in separate requests. */
  pointerTurn: number;
  input: LiveInput | null;
  /** The other side is not reading fast enough. */
  behind: () => boolean;
  send: (event: LiveEvent) => void;
  close: () => void;
}

// One persistent process serves everyone, so who is looking at what only needs to live in memory.
const runtime = globalThis as typeof globalThis & {
  knoteLive?: { connections: Map<string, LiveConnection>; queues: Map<string, Promise<unknown>> };
};
const hub = runtime.knoteLive ??= { connections: new Map(), queues: new Map() };

export const liveConnections = hub.connections;

export function sendTo(subjects: ReadonlySet<string>, event: LiveEvent, except?: string): void {
  for (const connection of liveConnections.values()) {
    if (connection.client !== except && subjects.has(connection.subject)) connection.send(event);
  }
}

/** Edits of one page are applied one after another; different pages do not wait for each other. */
export function inOrder<T>(key: string, task: () => Promise<T>): Promise<T> {
  const next = (hub.queues.get(key) ?? Promise.resolve()).then(task, task);
  hub.queues.set(key, next);
  const settled = () => { if (hub.queues.get(key) === next) hub.queues.delete(key); };
  next.then(settled, settled);
  return next;
}
