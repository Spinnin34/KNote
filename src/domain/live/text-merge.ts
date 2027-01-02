/** Replaces `base.slice(start, end)` with `text`. Hunks are sorted and never overlap. */
export interface Hunk { start: number; end: number; text: string }

const RICH_PREFIX = 'knote-rich-v1:';
const tokenPattern = /<[^>]*>|&#?\w{1,10};|[\p{L}\p{N}_]+|\s+|[^]/gu;

function insideMarkup(text: string, position: number): boolean {
  if (position <= 0 || position >= text.length) return false;
  if (text.lastIndexOf('<', position - 1) > text.lastIndexOf('>', position - 1)) return true;
  const ampersand = text.lastIndexOf('&', position - 1);
  return ampersand >= 0 && position - ampersand <= 11 && /^&#?\w*$/.test(text.slice(ampersand, position))
    && /^#?\w*;/.test(text.slice(ampersand + 1, ampersand + 13));
}
function splitsPair(text: string, position: number): boolean {
  if (position <= 0 || position >= text.length) return false;
  const code = text.charCodeAt(position);
  return code >= 0xdc00 && code <= 0xdfff;
}

/** Narrows a replacement to what really differs, without cutting a tag, an entity or an emoji in half. */
function trim(before: string, after: string, markup: boolean): { head: number; tail: number } {
  const limit = Math.min(before.length, after.length);
  let head = 0;
  while (head < limit && before.charCodeAt(head) === after.charCodeAt(head)) head += 1;
  const splits = (text: string, position: number) => splitsPair(text, position) || (markup && insideMarkup(text, position));
  while (head > 0 && (splits(before, head) || splits(after, head))) head -= 1;
  let tail = 0;
  while (tail < limit - head && before.charCodeAt(before.length - 1 - tail) === after.charCodeAt(after.length - 1 - tail)) tail += 1;
  while (tail > 0 && (splits(before, before.length - tail) || splits(after, after.length - tail))) tail -= 1;
  return { head, tail };
}

interface Edit { start: number; end: number; from: number; to: number }

/** Myers' shortest edit script over any list of comparable items. */
export function sequenceEdits(before: readonly string[], after: readonly string[]): Edit[] {
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head += 1;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  const a = before.slice(head, before.length - tail);
  const b = after.slice(head, after.length - tail);
  if (!a.length && !b.length) return [];
  const whole = [{ start: head, end: head + a.length, from: head, to: head + b.length }];
  if (!a.length || !b.length) return whole;

  const bound = Math.min(a.length + b.length, 1200);
  const offset = bound + 1;
  const reach = new Int32Array(2 * bound + 3);
  const trace: Int32Array[] = [];
  let distance = -1;
  search: for (let d = 0; d <= bound; d += 1) {
    trace.push(reach.slice(offset - d - 1, offset + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && reach[offset + k - 1] < reach[offset + k + 1]) ? reach[offset + k + 1] : reach[offset + k - 1] + 1;
      let y = x - k;
      while (x < a.length && y < b.length && a[x] === b[y]) { x += 1; y += 1; }
      reach[offset + k] = x;
      if (x >= a.length && y >= b.length) { distance = d; break search; }
    }
  }
  if (distance < 0) return whole;

  const edits: Edit[] = [];
  let x = a.length;
  let y = b.length;
  for (let d = distance; d > 0; d -= 1) {
    const row = trace[d];
    const at = (k: number) => row[k + d + 1];
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const previousK = down ? k + 1 : k - 1;
    const previousX = at(previousK);
    const previousY = previousX - previousK;
    const start = previousX;
    const from = previousY;
    const edit = { start: head + start, end: head + (down ? start : start + 1), from: head + from, to: head + (down ? from + 1 : from) };
    const next = edits.at(-1);
    if (next && next.start === edit.end && next.from === edit.to) { next.start = edit.start; next.from = edit.from; }
    else edits.push(edit);
    x = previousX;
    y = previousY;
  }
  return edits.reverse();
}

export function textHunks(before: string, after: string, markup = before.startsWith(RICH_PREFIX)): Hunk[] {
  if (before === after) return [];
  const { head, tail } = trim(before, after, markup);
  const oldMiddle = before.slice(head, before.length - tail);
  const newMiddle = after.slice(head, after.length - tail);
  if (!oldMiddle || !newMiddle) return [{ start: head, end: head + oldMiddle.length, text: newMiddle }];
  const oldTokens = oldMiddle.match(tokenPattern) ?? [];
  const newTokens = newMiddle.match(tokenPattern) ?? [];
  const oldOffsets = [head];
  for (const token of oldTokens) oldOffsets.push(oldOffsets.at(-1)! + token.length);
  return sequenceEdits(oldTokens, newTokens).map((edit) => {
    const start = oldOffsets[edit.start];
    const removed = before.slice(start, oldOffsets[edit.end]);
    const added = newTokens.slice(edit.from, edit.to).join('');
    const inner = trim(removed, added, markup);
    return { start: start + inner.head, end: start + removed.length - inner.tail, text: added.slice(inner.head, added.length - inner.tail) };
  });
}

export function applyHunks(base: string, hunks: readonly Hunk[]): string {
  let result = '';
  let position = 0;
  for (const { start, end, text } of hunks) {
    if (!(start >= position && end >= start && end <= base.length)) throw new Error('Cambio de texto fuera de rango.');
    result += base.slice(position, start) + text;
    position = end;
  }
  return result + base.slice(position);
}

const isWordCharacter = (character: string | undefined) => character !== undefined && /[\p{L}\p{N}_]/u.test(character);

/** Whether both edits rewrite the same words. Merged letter by letter, they would say something nobody wrote. */
export function rewritesSameWords(base: string, local: string, remote: string, markup = base.startsWith(RICH_PREFIX)): boolean {
  if (local === remote || local === base || remote === base) return false;
  const words = (after: string) => textHunks(base, after, markup).map(({ start, end, text }) => {
    let [from, to] = [start, end];
    const [first, last] = [text[0] ?? base[end], text.at(-1) ?? base[start - 1]];
    if (isWordCharacter(first) || (end > start && isWordCharacter(base[start]))) while (isWordCharacter(base[from - 1])) from -= 1;
    if (isWordCharacter(last) || (end > start && isWordCharacter(base[end - 1]))) while (isWordCharacter(base[to])) to += 1;
    return { from, to };
  });
  const theirs = words(remote);
  return words(local).some((mine) => theirs.some((other) => mine.from < other.to && other.from < mine.to));
}

/** Where a caret at `offset` belongs once the hunks are applied. */
export function mapOffset(offset: number, hunks: readonly Hunk[]): number {
  let shift = 0;
  for (const { start, end, text } of hunks) {
    if (offset <= start) break;
    if (offset < end) return start + shift + Math.min(offset - start, text.length);
    shift += text.length - (end - start);
  }
  return offset + shift;
}

function balancedBlocks(html: string): boolean {
  if (!/^<(?:p|h[1-4]|ul|ol|blockquote|pre|details|figure|hr|dl|div)\b/.test(html)) return false;
  const open: string[] = [];
  for (const [, closing, tag] of html.matchAll(/<(\/?)([a-z][\w-]*)\b[^>]*>/g)) {
    if (['br', 'hr', 'img', 'input'].includes(tag)) continue;
    if (!closing) open.push(tag);
    else if (open.pop() !== tag) return false;
  }
  return !open.length;
}

// Tables and components keep their content as data in one attribute: it is merged piece by piece.
const dataTag = /^<div class="knote-(?:table-block|component)"[^>]*? (data-knote-table|data-knote-data)="([^"]*)"[^>]*>$/;
const entities: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#039;': "'", '&amp;': '&' };

function mergeCells(base: unknown, local: unknown, remote: unknown): unknown {
  if (JSON.stringify(local) === JSON.stringify(remote) || JSON.stringify(remote) === JSON.stringify(base)) return local;
  if (JSON.stringify(local) === JSON.stringify(base)) return remote;
  if (typeof base === 'string' && typeof local === 'string' && typeof remote === 'string') return mergeText(base, local, remote, false);
  if (Array.isArray(base) && Array.isArray(local) && Array.isArray(remote)) {
    if (base.length === local.length && base.length === remote.length) return base.map((item, index) => mergeCells(item, local[index], remote[index]));
    return mergeSequence(base, local, remote);
  }
  if (isPlain(base) && isPlain(local) && isPlain(remote)) return mergeRecords(base, local, remote);
  return local;
}
const isPlain = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
function mergeRecords(base: Record<string, unknown>, local: Record<string, unknown>, remote: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries([...new Set([...Object.keys(local), ...Object.keys(remote)])]
    .map((key) => [key, mergeCells(base[key], local[key], remote[key])]).filter(([, value]) => value !== undefined));
}

function mergeSequence(base: readonly unknown[], local: readonly unknown[], remote: readonly unknown[]): unknown[] {
  const keys = (items: readonly unknown[]) => items.map((item) => JSON.stringify(item));
  const mine = sequenceEdits(keys(base), keys(local));
  const theirs = sequenceEdits(keys(base), keys(remote));
  const result: unknown[] = [];
  let position = 0;
  while (mine.length || theirs.length) {
    const start = Math.min(mine[0]?.start ?? Infinity, theirs[0]?.start ?? Infinity);
    let end = start;
    const ours: Edit[] = [];
    const others: Edit[] = [];
    for (let grew = true; grew;) {
      grew = false;
      for (const [source, group] of [[mine, ours], [theirs, others]] as const) {
        while (source.length && (source[0].start < end || source[0].start === start)) {
          const edit = source.shift()!;
          group.push(edit);
          end = Math.max(end, edit.end);
          grew = true;
        }
      }
    }
    result.push(...base.slice(position, start));
    const pick = (edits: Edit[], items: readonly unknown[]) => items.slice(
      edits[0].from - (edits[0].start - start), edits.at(-1)!.to + (end - edits.at(-1)!.end));
    const both = ours.length && others.length;
    // Two people adding rows at the same spot keep both; otherwise the person writing wins the clash.
    if (both && start === end) result.push(...pick(others, remote), ...pick(ours, local));
    else result.push(...(ours.length ? pick(ours, local) : pick(others, remote)));
    position = end;
  }
  result.push(...base.slice(position));
  return result;
}

function mergeDataTag(base: string, local: string, remote: string): string | null {
  const read = (tag: string) => {
    const match = dataTag.exec(tag);
    if (!match) return null;
    try { return JSON.parse(match[2].replace(/&(?:lt|gt|quot|amp|#0?39);/g, (entity) => entities[entity])) as Record<string, unknown>; }
    catch { return null; }
  };
  const [before, mine, theirs] = [read(base), read(local), read(remote)];
  if (!before || !mine || !theirs) return null;
  const attribute = dataTag.exec(local)![1];
  const merged = mergeRecords(before, mine, theirs);
  const width = Array.isArray(merged.headers) ? merged.headers.length : 0;
  if (attribute === 'data-knote-table' && (!Array.isArray(merged.rows) || merged.rows.some((row: unknown) => !Array.isArray(row) || row.length !== width))) return null;
  const json = JSON.stringify(merged).replace(/[&<>"']/g, (character) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
  return local.replace(new RegExp(`${attribute}="[^"]*"`), () => `${attribute}="${json}"`);
}

/** Combines two edits of the same text. Both people's writing survives, even in the same word. */
export function mergeText(base: string, local: string, remote: string, markup = base.startsWith(RICH_PREFIX) || remote.startsWith(RICH_PREFIX)): string {
  if (local === remote || remote === base) return local;
  if (local === base) return remote;
  const mine = textHunks(base, local, markup);
  const theirs = textHunks(base, remote, markup);
  let result = '';
  let position = 0;
  while (mine.length || theirs.length) {
    const start = Math.min(mine[0]?.start ?? Infinity, theirs[0]?.start ?? Infinity);
    let end = start;
    const ours: Hunk[] = [];
    const others: Hunk[] = [];
    for (let grew = true; grew;) {
      grew = false;
      for (const [source, group] of [[mine, ours], [theirs, others]] as const) {
        while (source.length && (source[0].start < end || (source[0].start === start && source[0].end === start))) {
          const hunk = source.shift()!;
          group.push(hunk);
          end = Math.max(end, hunk.end);
          grew = true;
        }
        if (!ours.length && !others.length && source[0]?.start === start) {
          const hunk = source.shift()!;
          group.push(hunk);
          end = hunk.end;
          grew = true;
        }
      }
    }
    result += base.slice(position, start);
    const rewrite = (hunks: Hunk[]) => applyHunks(base.slice(start, end), hunks.map((hunk) => ({ ...hunk, start: hunk.start - start, end: hunk.end - start })));
    const localText = rewrite(ours);
    const remoteText = rewrite(others);
    if (!ours.length) result += remoteText;
    else if (!others.length || localText === remoteText) result += localText;
    else if (start === end) result += remoteText + localText;
    else if (markup && (localText + remoteText + base.slice(start, end)).includes('<')) {
      const table = mergeDataTag(base.slice(start, end), localText, remoteText);
      result += table ?? (balancedBlocks(localText) && balancedBlocks(remoteText) ? remoteText + localText : localText);
    } else {
      // Text either person removed goes away; everything either person typed stays.
      const cuts = new Set([start, end, ...[...ours, ...others].flatMap((hunk) => [hunk.start, hunk.end])]);
      const points = [...cuts].sort((left, right) => left - right);
      points.forEach((point, index) => {
        const inserted = [others, ours].map((hunks) => hunks.filter((hunk) => hunk.start === point).map((hunk) => hunk.text).join(''));
        result += inserted[0] === inserted[1] ? inserted[0] : inserted.join('');
        const next = points[index + 1];
        if (next !== undefined && ![...ours, ...others].some((hunk) => hunk.start <= point && hunk.end >= next)) result += base.slice(point, next);
      });
    }
    position = end;
  }
  return result + base.slice(position);
}
