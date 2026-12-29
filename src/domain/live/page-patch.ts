import type { PageEntry, WorkspacePage } from '../workspace/types';
import { applyHunks, mergeText, sequenceEdits, textHunks, type Hunk } from './text-merge';

/** The smallest description of an edit that another device needs to repeat it on the same revision. */
export interface PagePatch {
  set?: Record<string, unknown>;
  unset?: string[];
  content?: Hunk[];
  entries?: { order: string[]; put: PageEntry[] };
}

/** What everyone invited to a page can change. Where it lives and its star belong to the owner. */
export const SHARED_PAGE_FIELDS = ['title', 'content', 'entries', 'tagOptions', 'fields', 'views', 'database', 'icon', 'iconColor', 'banner', 'updatedAt'] as const;
export const OWNER_PAGE_FIELDS = [...SHARED_PAGE_FIELDS, 'favorite', 'parentId', 'sortOrder'] as const;

type Fields = Record<string, unknown>;
type Identified = { id: string };

/** Equality that ignores key order and treats a missing property like an undefined one. */
export function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((item, index) => sameValue(item, right[index]));
  }
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every((key) => sameValue((left as Fields)[key], (right as Fields)[key]));
}

export function clone<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T;
}

export function diffPage(before: WorkspacePage, after: WorkspacePage, fields: readonly string[] = SHARED_PAGE_FIELDS): PagePatch | null {
  const patch: PagePatch = {};
  const source = before as unknown as Fields;
  const target = after as unknown as Fields;
  let changed = false;
  for (const key of fields) {
    if (key === 'updatedAt' || sameValue(source[key], target[key])) continue;
    changed = true;
    if (key === 'content') patch.content = textHunks(before.content, after.content, before.type === 'whiteboard' || before.type === 'code' ? false : undefined);
    else if (key === 'entries') {
      const previous = new Map(before.entries.map((entry) => [entry.id, entry]));
      patch.entries = {
        order: after.entries.map((entry) => entry.id),
        put: after.entries.filter((entry) => !sameValue(previous.get(entry.id), entry)),
      };
    } else if (target[key] === undefined) (patch.unset ??= []).push(key);
    else (patch.set ??= {})[key] = target[key];
  }
  if (!changed) return null;
  (patch.set ??= {}).updatedAt = after.updatedAt;
  return clone(patch);
}

/** Repeats a patch. Throws when it does not belong to this version of the page. */
export function applyPagePatch<T extends Fields | WorkspacePage>(page: T, patch: PagePatch, fields: readonly string[] = SHARED_PAGE_FIELDS): T {
  const next = { ...page } as Fields;
  for (const key of patch.unset ?? []) {
    if (!fields.includes(key) || ['title', 'content', 'entries', 'updatedAt'].includes(key)) throw new Error('Campo no permitido.');
    delete next[key];
  }
  for (const [key, value] of Object.entries(patch.set ?? {})) {
    if (!fields.includes(key)) throw new Error('Campo no permitido.');
    next[key] = value;
  }
  if (patch.content) next.content = applyHunks(String(next.content ?? ''), patch.content);
  if (patch.entries) {
    const known = new Map([...(next.entries as PageEntry[] ?? []), ...patch.entries.put].map((entry) => [entry.id, entry]));
    next.entries = patch.entries.order.map((id) => {
      const entry = known.get(id);
      if (!entry) throw new Error('Falta un elemento.');
      return entry;
    });
  }
  return next as T;
}

/** Merges two versions of a list whose items keep their identity: additions, removals, moves and edits. */
export function mergeList<T extends Identified>(base: readonly T[], local: readonly T[], remote: readonly T[], mergeItem: (base: T | undefined, local: T, remote: T) => T): T[] {
  const byId = (items: readonly T[]) => new Map(items.map((item) => [item.id, item]));
  const [before, mine, theirs] = [byId(base), byId(local), byId(remote)];
  const ids = (items: readonly T[]) => items.map((item) => item.id);
  const [baseIds, localIds, remoteIds] = [ids(base), ids(local), ids(remote)];
  const shared = (order: string[], other: Map<string, T>) => order.filter((id) => before.has(id) && other.has(id));
  const localMoved = !sameValue(shared(localIds, mine), shared(baseIds, mine));
  const remoteMoved = !sameValue(shared(remoteIds, theirs), shared(baseIds, theirs));
  const [order, extra] = localMoved && !remoteMoved ? [localIds, remoteIds] : [remoteIds, localIds];
  const result = [...order];
  const placed = new Set(result);
  extra.forEach((id, index) => {
    if (placed.has(id)) return;
    let after = index - 1;
    while (after >= 0 && !placed.has(extra[after])) after -= 1;
    result.splice(after < 0 ? 0 : result.indexOf(extra[after]) + 1, 0, id);
    placed.add(id);
  });
  return result.flatMap((id) => {
    const [original, left, right] = [before.get(id), mine.get(id), theirs.get(id)];
    if (left && right) return [mergeItem(original, left, right)];
    const survivor = left ?? right;
    // Something one person deleted only stays when the other one was working on it.
    return survivor && (!original || !sameValue(original, survivor)) ? [survivor] : [];
  });
}

function pick(base: unknown, local: unknown, remote: unknown): unknown {
  return sameValue(local, base) ? remote : local;
}

function mergeFields<T extends object>(base: T | undefined, local: T, remote: T, special: Record<string, (base: never, local: never, remote: never) => unknown>): T {
  const [before, mine, theirs] = [(base ?? {}) as Fields, local as Fields, remote as Fields];
  const result: Fields = { ...theirs };
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const merge = special[key];
    const value = key in special && !sameValue(mine[key], before[key]) && !sameValue(theirs[key], before[key]) && mine[key] !== undefined && theirs[key] !== undefined
      ? merge(before[key] as never, mine[key] as never, theirs[key] as never)
      : pick(before[key], mine[key], theirs[key]);
    if (value === undefined) delete result[key];
    else result[key] = value;
  }
  return result as T;
}

const mergeWords = (base: string | undefined, local: string, remote: string) => mergeText(base ?? '', local, remote, false);
const mergeContent = (base: string | undefined, local: string, remote: string) => mergeText(base ?? '', local, remote);
function mergeTags(base: string[] | undefined, local: string[], remote: string[]): string[] {
  const before = new Set(base);
  return [...new Set([...remote, ...local])].filter((tag) => (local.includes(tag) && remote.includes(tag)) || !before.has(tag));
}

export function mergeEntry(base: PageEntry | undefined, local: PageEntry, remote: PageEntry): PageEntry {
  if (sameValue(local, remote)) return remote;
  const merged = mergeFields(base, local, remote, {
    title: mergeWords, content: mergeContent, tags: mergeTags,
    subtasks: (before: PageEntry[] | undefined, mine: PageEntry[], theirs: PageEntry[]) => mergeList(before ?? [], mine, theirs, mergeEntry),
    fields: (before: Fields | undefined, mine: Fields, theirs: Fields) => mergeFields(before, mine, theirs, {}),
  });
  if (merged.tags) merged.tag = merged.tags[0];
  return merged;
}

const mergeItems = (base: Identified[] | undefined, local: Identified[], remote: Identified[]) => mergeList(base ?? [], local, remote, (original, mine, theirs) => mergeFields(original, mine, theirs, {}));
const mergeProperty = (base: Identified | undefined, local: Identified, remote: Identified) => mergeFields(base, local, remote, { options: mergeItems });

export interface SceneElement extends Identified { version?: number; versionNonce?: number; index?: string | null }
interface Scene { elements: SceneElement[]; appState?: Fields; files?: Fields }

export function mergeElements<T extends SceneElement>(base: readonly T[], local: readonly T[], remote: readonly T[]): T[] {
  const merged = mergeList(base, local, remote, (original, mine, theirs) => {
    if (original && sameValue(original, mine)) return theirs;
    if (original && sameValue(original, theirs)) return mine;
    const difference = (mine.version ?? 0) - (theirs.version ?? 0);
    // The same rule everywhere, so that every screen ends up with the same drawing.
    return difference > 0 || (difference === 0 && (mine.versionNonce ?? 0) <= (theirs.versionNonce ?? 0)) ? mine : theirs;
  });
  if (!merged.every((element) => typeof element.index === 'string')) return merged;
  return merged.sort((left, right) => left.index! < right.index! ? -1 : left.index! > right.index! ? 1 : left.id < right.id ? -1 : 1);
}

function readScene(content: string): Scene | null {
  if (!content) return { elements: [] };
  try {
    const scene = JSON.parse(content) as Scene;
    return Array.isArray(scene?.elements) ? scene : null;
  } catch { return null; }
}

export function mergeWhiteboard(base: string, local: string, remote: string): string {
  if (local === remote || remote === base) return local;
  if (local === base) return remote;
  const [before, mine, theirs] = [readScene(base), readScene(local), readScene(remote)];
  if (!mine || !theirs) return mine ? local : remote;
  const elements = mergeElements(before?.elements ?? [], mine.elements, theirs.elements);
  const used = new Set(elements.map((element) => (element as { fileId?: string }).fileId).filter(Boolean));
  const files = Object.fromEntries(Object.entries({ ...theirs.files, ...mine.files }).filter(([id]) => used.has(id)));
  return JSON.stringify({ ...theirs, ...mine, elements, appState: pick(before?.appState, mine.appState, theirs.appState) ?? {}, files });
}

export function mergePageContent(type: WorkspacePage['type'], base: string, local: string, remote: string): string {
  return type === 'whiteboard' ? mergeWhiteboard(base, local, remote) : mergeText(base, local, remote, type === 'code' ? false : undefined);
}

export function mergePage(base: WorkspacePage, local: WorkspacePage, remote: WorkspacePage): WorkspacePage {
  const merged = mergeFields(base, local, remote, {
    title: mergeWords,
    content: (before: string | undefined, mine: string, theirs: string) => mergePageContent(remote.type, before ?? '', mine, theirs),
    entries: (before: PageEntry[] | undefined, mine: PageEntry[], theirs: PageEntry[]) => mergeList(before ?? [], mine, theirs, mergeEntry),
    tagOptions: mergeTags,
    fields: (before: Identified[] | undefined, mine: Identified[], theirs: Identified[]) =>
      mergeList(before ?? [], mine, theirs, mergeProperty),
    views: (before: Identified[] | undefined, mine: Identified[], theirs: Identified[]) => mergeList(before ?? [], mine, theirs, (original, left, right) => mergeFields(original, left, right, {})),
    database: (before: Fields | undefined, mine: Fields, theirs: Fields) => mergeFields(before, mine, theirs, { stages: mergeItems, priorities: mergeItems }),
  });
  return { ...merged, id: local.id, type: remote.type, updatedAt: Math.max(local.updatedAt, remote.updatedAt) };
}

export { sequenceEdits };
