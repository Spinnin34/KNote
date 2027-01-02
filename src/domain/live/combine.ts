import type { PageEntry, TodayTask, WorkspacePage, WorkspacePreferences, DatabaseViewState } from '../workspace/types';
import { mergeList, mergePage, sameValue } from './page-patch';
import { rewritesSameWords } from './text-merge';

export interface SharedState { todayTasks: TodayTask[]; preferences: WorkspacePreferences; databaseViewStates: Record<string, DatabaseViewState> }

/** Nobody misses these: when both sides changed them, either one will do. */
const LIGHT = new Set(['updatedAt', 'favorite', 'sortOrder', 'tag']);
type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const byId = (items: unknown[]) => new Map(items.map((item) => [(item as { id: string }).id, item]));
const sorted = (items: unknown[]) => items.map((item) => JSON.stringify(item)).sort();

/** The same pieces, in whatever order: two paragraphs added at the same place may go either way round. */
function samePieces(left: unknown, right: unknown, key = '', loose = true): boolean {
  if (sameValue(left, right) || LIGHT.has(key)) return true;
  if (key === 'content' && loose && typeof left === 'string' && typeof right === 'string') {
    const pieces = (text: string) => text.split(/(?=<)|\n/).sort();
    return sameValue(pieces(left), pieces(right));
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) return false;
    if (!left.every((item) => isFields(item) && typeof item.id === 'string')) return sameValue(sorted(left), sorted(right));
    const others = byId(right);
    return left.every((item) => others.has((item as { id: string }).id) && samePieces(item, others.get((item as { id: string }).id), '', loose));
  }
  if (!isFields(left) || !isFields(right)) return false;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((name) => samePieces(left[name], right[name], name, loose));
}

type Written = Pick<PageEntry, 'title' | 'content'>;
function sameWords(base: Written, local: Written, remote: Written, content = true): boolean {
  return rewritesSameWords(base.title, local.title, remote.title, false)
    || (content && rewritesSameWords(base.content ?? '', local.content ?? '', remote.content ?? ''));
}
function sameWordsInside(base: readonly PageEntry[] = [], local: readonly PageEntry[] = [], remote: readonly PageEntry[] = []): boolean {
  const find = (items: readonly PageEntry[], id: string) => items.find((item) => item.id === id);
  return base.some((before) => {
    const [mine, theirs] = [find(local, before.id), find(remote, before.id)];
    return Boolean(mine && theirs) && (sameWords(before, mine!, theirs!) || sameWordsInside(before.subtasks, mine!.subtasks, theirs!.subtasks));
  });
}

/**
 * Both edits of a page in one, or null when each side changed the same thing and one of them would be lost.
 * A clash is solved in favour of the first side, so it shows when the sides are swapped.
 */
export function combinePages(base: WorkspacePage, local: WorkspacePage, remote: WorkspacePage): WorkspacePage | null {
  // Drawings are merged shape by shape.
  if (sameWords(base, local, remote, base.type !== 'whiteboard') || sameWordsInside(base.entries, local.entries, remote.entries)) return null;
  const merged = mergePage(base, local, remote);
  return samePieces(merged, mergePage(base, remote, local), '', !['code', 'whiteboard'].includes(base.type)) ? merged : null;
}

/** Tasks, look and views. Of the last two the ones of this device win: there is nothing written in them. */
export function mergeState(base: SharedState, local: SharedState, remote: SharedState): SharedState {
  const views = { ...remote.databaseViewStates };
  for (const id of new Set([...Object.keys(base.databaseViewStates), ...Object.keys(local.databaseViewStates)])) {
    const mine = local.databaseViewStates[id];
    if (sameValue(base.databaseViewStates[id], mine)) continue;
    if (mine) views[id] = mine;
    else delete views[id];
  }
  return {
    todayTasks: mergeList(base.todayTasks, local.todayTasks, remote.todayTasks, (before, mine, theirs) => (sameValue(before, mine) ? theirs : mine)),
    preferences: sameValue(base.preferences, local.preferences) ? remote.preferences : local.preferences,
    databaseViewStates: views,
  };
}
export function combineState(base: SharedState, local: SharedState, remote: SharedState): SharedState | null {
  const merged = mergeState(base, local, remote);
  return samePieces(merged.todayTasks, mergeState(base, remote, local).todayTasks) ? merged : null;
}
