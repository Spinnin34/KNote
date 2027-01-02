import type { PageType, WorkspacePage } from './types';

/** How long a deleted page can be brought back. */
export const TRASH_DAYS = 30;
const DAY = 86_400_000;
/** The pages of a folder are deleted one after another: those that left about the same time belong together. */
const TOGETHER_MS = 5 * 60_000;

export interface TrashItem {
  id: string;
  title: string;
  type: PageType;
  icon?: string;
  iconColor?: string;
  parentId: string | null;
  deletedAt: number;
  /** The connected assistant that deleted it. */
  by?: string;
}
/** Something that was deleted, with the pages that went along with it. */
export interface TrashGroup { item: TrashItem; inside: TrashItem[] }

export function describeDeleted(page: WorkspacePage, deletedAt: number): TrashItem {
  const { id, title, type, icon, iconColor, parentId } = page;
  return { id, title, type, parentId, deletedAt, ...(icon ? { icon } : {}), ...(iconColor ? { iconColor } : {}) };
}

export function groupTrash(items: readonly TrashItem[]): TrashGroup[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const groups = new Map<string, TrashGroup>();
  const rootOf = (item: TrashItem): TrashItem => {
    const seen = new Set([item.id]);
    let root = item;
    for (;;) {
      const parent = root.parentId ? byId.get(root.parentId) : undefined;
      // Pages inside each other have no first one: each is shown by itself.
      if (parent && seen.has(parent.id)) return item;
      if (!parent || Math.abs(parent.deletedAt - root.deletedAt) > TOGETHER_MS) return root;
      seen.add(parent.id);
      root = parent;
    }
  };
  for (const item of items) {
    const root = rootOf(item);
    const group = groups.get(root.id) ?? { item: root, inside: [] };
    if (root !== item) group.inside.push(item);
    groups.set(root.id, group);
  }
  return [...groups.values()].sort((left, right) => right.item.deletedAt - left.item.deletedAt);
}

export function trashDaysLeft(deletedAt: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((deletedAt + TRASH_DAYS * DAY - now) / DAY));
}
export function trashExpired(deletedAt: number, now = Date.now()): boolean { return now - deletedAt >= TRASH_DAYS * DAY; }
