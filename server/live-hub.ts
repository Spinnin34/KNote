import type { AgentEvent } from '../src/domain/live/agents.js';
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
interface Hub { connections: Map<string, LiveConnection>; queues: Map<string, Promise<unknown>>; agents?: Map<string, { at: number; event: AgentEvent }[]> }
const runtime = globalThis as typeof globalThis & { knoteLive?: Hub };
const hub: Hub = runtime.knoteLive ??= { connections: new Map(), queues: new Map() };

export const liveConnections = hub.connections;

const AGENT_MEMORY_MS = 45_000;
const agents: NonNullable<Hub['agents']> = hub.agents ??= new Map();
/** Tells the account's own screens what a connected agent is doing. Nobody else hears of it. */
export function agentActed(owner: string, event: AgentEvent): void {
  const now = Date.now();
  for (const [key, recent] of agents) if (now - recent.at(-1)!.at > AGENT_MEMORY_MS) agents.delete(key);
  agents.set(owner, [...(agents.get(owner) ?? []).filter((item) => now - item.at < AGENT_MEMORY_MS && item.event.step !== event.step), { at: now, event }].slice(-40));
  sendTo(new Set([owner]), event);
}
/** What a screen that has just opened missed. */
export function recentAgents(owner: string): AgentEvent[] {
  const now = Date.now();
  return (agents.get(owner) ?? []).filter((item) => now - item.at < AGENT_MEMORY_MS).map((item) => ({ ...item.event, ago: now - item.at }));
}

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
