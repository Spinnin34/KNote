import type { WorkspacePage } from '@/domain/workspace/types';

export type PageDropPosition = 'before' | 'after' | 'inside';

/** Pages keep the order they were created in until someone moves them by hand. */
export function pageOrderKey(page: WorkspacePage): number {
  return typeof page.sortOrder === 'number' && Number.isFinite(page.sortOrder) ? page.sortOrder : page.createdAt;
}

export function compareByPageOrder(left: WorkspacePage, right: WorkspacePage): number {
  return pageOrderKey(left) - pageOrderKey(right) || left.createdAt - right.createdAt || left.id.localeCompare(right.id);
}

/** A page whose parent no longer exists is shown, and ordered, at the root. */
export function effectiveParentId(pages: readonly WorkspacePage[], page: WorkspacePage): string | null {
  return page.parentId && pages.some((candidate) => candidate.id === page.parentId) ? page.parentId : null;
}

export function descendantPageIds(pages: readonly WorkspacePage[], rootId: string): Set<string> {
  const result = new Set([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const page of pages) {
      if (page.parentId && result.has(page.parentId) && !result.has(page.id)) {
        result.add(page.id);
        changed = true;
      }
    }
  }
  return result;
}

export function canMovePage(pages: readonly WorkspacePage[], pageId: string, targetId: string, position: PageDropPosition): boolean {
  if (pageId === targetId) return false;
  const page = pages.find((candidate) => candidate.id === pageId);
  const target = pages.find((candidate) => candidate.id === targetId);
  if (!page || !target) return false;
  if (position === 'inside' && target.type !== 'folder') return false;
  const destinationParent = position === 'inside' ? target.id : effectiveParentId(pages, target);
  // A folder can never end up inside itself or one of its own subpages.
  return !destinationParent || !descendantPageIds(pages, page.id).has(destinationParent);
}

function siblingsOf(pages: readonly WorkspacePage[], parentId: string | null, excludeId: string): WorkspacePage[] {
  return pages
    .filter((page) => page.id !== excludeId && effectiveParentId(pages, page) === parentId)
    .sort(compareByPageOrder);
}

/**
 * Moves a page next to, or inside, another one. Only the moved page normally
 * changes; its siblings are renumbered when there is no room left between keys.
 */
export function movePage(pages: readonly WorkspacePage[], pageId: string, targetId: string, position: PageDropPosition): boolean {
  if (!canMovePage(pages, pageId, targetId, position)) return false;
  const page = pages.find((candidate) => candidate.id === pageId)!;
  const target = pages.find((candidate) => candidate.id === targetId)!;
  const parentId = position === 'inside' ? target.id : effectiveParentId(pages, target);
  const siblings = siblingsOf(pages, parentId, page.id);
  let index = position === 'inside' ? siblings.length : siblings.findIndex((sibling) => sibling.id === target.id) + (position === 'after' ? 1 : 0);
  index = Math.max(0, Math.min(siblings.length, index));
  const previous = siblings[index - 1];
  const next = siblings[index];
  let key: number;
  if (previous && next) key = (pageOrderKey(previous) + pageOrderKey(next)) / 2;
  else if (previous) key = pageOrderKey(previous) + 1024;
  else if (next) key = pageOrderKey(next) - 1024;
  else key = page.createdAt;

  const roomless = (previous && key <= pageOrderKey(previous)) || (next && key >= pageOrderKey(next))
    || (previous && next && pageOrderKey(next) - pageOrderKey(previous) < 1e-6);
  page.parentId = parentId;
  if (roomless) {
    const ordered = [...siblings.slice(0, index), page, ...siblings.slice(index)];
    ordered.forEach((sibling, order) => { sibling.sortOrder = (order + 1) * 1024; });
  } else page.sortOrder = key;
  return true;
}

/** Moves a page to the end of a folder, or to the root when the folder is null. */
export function movePageToParent(pages: readonly WorkspacePage[], pageId: string, parentId: string | null): boolean {
  const page = pages.find((candidate) => candidate.id === pageId);
  if (!page) return false;
  if (parentId) return movePage(pages, pageId, parentId, 'inside');
  const siblings = siblingsOf(pages, null, page.id);
  const last = siblings.at(-1);
  page.parentId = null;
  page.sortOrder = last ? pageOrderKey(last) + 1024 : page.createdAt;
  return true;
}
