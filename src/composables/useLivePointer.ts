import type { BoardDraft } from '@/domain/live/board-drafts';
import type { LiveCursor, LiveEvent, LivePageRef, LivePointer } from '@/domain/live/protocol';
import { createPlayClock, type PlayClock } from '@/domain/live/playout';
import { sendLivePointer } from '@/lib/live-api';

const FRAME = 15;
const REQUEST_INTERVAL = 45;
const REQUESTS_AT_ONCE = 5;

const DRAFT_LIMIT = 400_000;
const DRAFT_QUEUE = 64_000;

type Listener = (client: string, pointer: LivePointer | null, time: number) => void;
type DraftListener = (draft: BoardDraft, client: string, time: number) => void;

/**
 * The pointers on a whiteboard. Each position leaves as soon as it changes through an open
 * connection; where there is none, requests overlap instead of waiting for each other.
 */
export function useLivePointer(client: string, audience: () => LivePageRef | null, onEvent: (event: LiveEvent) => void) {
  const pointers = new Map<string, LivePointer>();
  const listeners = new Set<Listener>();
  const draftListeners = new Set<DraftListener>();
  const clocks = new Map<string, PlayClock>();
  let socket: WebSocket | undefined;
  let retryTimer: number | undefined;
  let failures = 0;
  let wanted = false;
  let current: LivePointer | null = null;
  let movedAt = 0;
  let sent = 'null';
  let sentAt = 0;
  let timer: number | undefined;
  let requests = 0;
  let turn = 0;

  const ready = () => socket?.readyState === WebSocket.OPEN;

  function send(message: LivePageRef & { time?: number } & ({ pointer: LivePointer | null } | { cursor: LiveCursor | null })): boolean {
    if (!ready()) return false;
    socket!.send(JSON.stringify(message));
    return true;
  }

  function open(): void {
    window.clearTimeout(retryTimer);
    const url = new URL('/api/live/socket?client=' + client, location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const opened = new WebSocket(url);
    socket = opened;
    opened.onopen = () => { failures = 0; };
    opened.onmessage = (message) => {
      if (socket !== opened) return;
      try { onEvent(JSON.parse(message.data as string) as LiveEvent); } catch (error) { console.error('[KNote live]', error); }
    };
    opened.onclose = () => {
      if (socket !== opened) return;
      socket = undefined;
      failures += 1;
      // A network that never lets it through is not asked again until the next connection.
      if (wanted && failures < 6) retryTimer = window.setTimeout(open, 1_000 * 2 ** failures);
    };
  }

  function connect(): void {
    disconnect();
    wanted = true;
    failures = 0;
    open();
  }
  function disconnect(): void {
    wanted = false;
    window.clearTimeout(retryTimer);
    const closing = socket;
    socket = undefined;
    closing?.close();
    for (const id of [...pointers.keys()]) receive(id, null);
  }

  function flush(): void {
    timer = undefined;
    const page = audience();
    const text = JSON.stringify(current);
    if (!page || text === sent) return;
    if (!ready() && requests >= REQUESTS_AT_ONCE) { timer = window.setTimeout(flush, REQUEST_INTERVAL); return; }
    sent = text;
    sentAt = performance.now();
    if (send({ ...page, time: movedAt, pointer: current })) return;
    requests += 1;
    turn += 1;
    void sendLivePointer(client, turn, movedAt, current).catch(() => undefined).finally(() => { requests -= 1; });
  }

  function set(next: LivePointer | null): void {
    current = next && { ...next, x: Math.round(next.x * 10) / 10, y: Math.round(next.y * 10) / 10 };
    movedAt = Math.round(performance.now() * 10) / 10;
    if (timer !== undefined) return;
    const wait = sentAt + (ready() ? FRAME : REQUEST_INTERVAL) - performance.now();
    if (wait <= 0) flush();
    else timer = window.setTimeout(flush, wait);
  }

  /** Returns what was sent, in bytes; null asks to try again in a moment. */
  function sendDraft(draft: BoardDraft): number | null {
    const page = audience();
    if (!page || !ready()) return 0;
    if (socket!.bufferedAmount > DRAFT_QUEUE) return null;
    const text = JSON.stringify({ ...page, time: Math.round(performance.now() * 10) / 10, draft });
    if (text.length > DRAFT_LIMIT) return 0;
    socket!.send(text);
    return text.length;
  }
  function onDraft(listener: DraftListener): () => void {
    draftListeners.add(listener);
    return () => { draftListeners.delete(listener); };
  }
  /** Pointer and drawing share the clock, so that they move as one. */
  function arrived(id: string, time: number | undefined, kind: string): number {
    const now = performance.now();
    let clock = clocks.get(id);
    if (!clock) clocks.set(id, clock = createPlayClock());
    clock.note(time ?? now, now, kind);
    return time ?? now;
  }
  const playTime = (id: string, now: number): number => clocks.get(id)?.at(now) ?? now;

  function receiveDraft(draft: BoardDraft, id: string, time?: number): void {
    const made = arrived(id, time, 'draft');
    draftListeners.forEach((listener) => listener(draft, id, made));
  }
  function receive(id: string, pointer: LivePointer | null, time?: number): void {
    if (pointer) pointers.set(id, pointer);
    else if (!pointers.delete(id)) return;
    const made = pointer ? arrived(id, time, 'pointer') : 0;
    listeners.forEach((listener) => listener(id, pointer, made));
  }
  function onPointer(listener: Listener): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }

  return { pointers, onPointer, set, send, sendDraft, onDraft, receiveDraft, playTime, ready, connect, disconnect, receive };
}
