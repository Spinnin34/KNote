/**
 * Networks deliver movements in bunches. Each one carries the time at which it was made, and is
 * shown a little later at its own pace, with just the margin that the connection needs right now.
 */
const PAUSE = 100;
const MEMORY = 150;
const MAX_MARGIN = 150;

export interface PlayClock {
  /** A movement made at `time`, by the clock of whoever made it, has just arrived. Pointer and drawing come at different times. */
  note: (time: number, now: number, kind?: string) => void;
  /** The moment, by that same clock, to show on this frame. */
  at: (now: number) => number;
}

export function createPlayClock(): PlayClock {
  const needed: number[] = [];
  let quickest = Infinity;
  const previous = new Map<string, number>();
  let latest = -Infinity;
  let target = 0;
  let latency: number | null = null;
  let readAt = 0;
  return {
    note(time, now, kind = '') {
      const gap = time - (previous.get(kind) ?? -Infinity);
      previous.set(kind, time);
      const resting = time - latest > PAUSE;
      latest = Math.max(latest, time);
      // Moving from one position to the next needs the next one to be here already.
      needed.push(now - time + (gap > PAUSE ? 16 : Math.max(0, gap)));
      if (needed.length > MEMORY) needed.shift();
      quickest = Math.min(...needed);
      const sorted = [...needed].sort((left, right) => left - right);
      target = Math.min(sorted[Math.floor((sorted.length - 1) * .95)], quickest + MAX_MARGIN) + 2;
      if (latency === null || resting) latency = target;
    },
    at(now) {
      const elapsed = Math.min(100, Math.max(0, now - readAt));
      readAt = now;
      // The margin changes by playing slightly slower or faster, never by jumping.
      if (latency !== null) latency += Math.max(-elapsed * .06, Math.min(elapsed * .25, target - latency));
      return now - (latency ?? 0);
    },
  };
}

export interface PlayStep<T> { from: T; to: T; part: number; done: boolean }
export interface PlayTrack<T> { push: (time: number, value: T) => void; read: (time: number) => PlayStep<T> | null }

export function createPlayTrack<T>(): PlayTrack<T> {
  const steps: { time: number; value: T }[] = [];
  return {
    push(time, value) {
      const last = steps.at(-1);
      // After a pause it leaves from where it was, instead of having moved slowly all along.
      if (last && time - last.time > PAUSE) steps.push({ time: time - 16, value: last.value });
      steps.push({ time: last ? Math.max(time, last.time) : time, value });
      if (steps.length > MEMORY * 2) steps.shift();
    },
    read(time) {
      while (steps.length > 1 && steps[1].time <= time) steps.shift();
      const [from, to] = steps;
      if (!from) return null;
      if (!to) return { from: from.value, to: from.value, part: 1, done: true };
      return { from: from.value, to: to.value, part: Math.max(0, (time - from.time) / (to.time - from.time)), done: false };
    },
  };
}
export const between = (from: number, to: number, part: number): number => from + (to - from) * part;
