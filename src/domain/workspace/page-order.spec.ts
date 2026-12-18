import { describe, expect, it } from 'vitest';
import { canMovePage, compareByPageOrder, movePage, movePageToParent } from './page-order';
import type { PageType, WorkspacePage } from './types';

function page(id: string, createdAt: number, parentId: string | null = null, type: PageType = 'doc'): WorkspacePage {
  return { id, title: id, type, parentId, content: '', favorite: false, createdAt, updatedAt: createdAt, entries: [] };
}
function order(pages: WorkspacePage[], parentId: string | null): string[] {
  return pages.filter((item) => item.parentId === parentId).sort(compareByPageOrder).map((item) => item.id);
}

describe('page order', () => {
  it('keeps creation order regardless of later edits', () => {
    const pages = [page('b', 2), page('a', 1), page('c', 3)];
    pages[0].updatedAt = 99;
    expect(order(pages, null)).toEqual(['a', 'b', 'c']);
  });

  it('moves a page before or after a sibling without touching the others', () => {
    const pages = [page('a', 1), page('b', 2), page('c', 3)];
    expect(movePage(pages, 'c', 'a', 'before')).toBe(true);
    expect(order(pages, null)).toEqual(['c', 'a', 'b']);
    expect(movePage(pages, 'c', 'a', 'after')).toBe(true);
    expect(order(pages, null)).toEqual(['a', 'c', 'b']);
    expect(pages.find((item) => item.id === 'b')?.sortOrder).toBeUndefined();
  });

  it('drops a page inside a folder at the end of its pages', () => {
    const pages = [page('folder', 1, null, 'folder'), page('inside', 2, 'folder'), page('loose', 3)];
    expect(movePage(pages, 'loose', 'folder', 'inside')).toBe(true);
    expect(order(pages, 'folder')).toEqual(['inside', 'loose']);
    expect(movePageToParent(pages, 'loose', null)).toBe(true);
    expect(order(pages, null)).toEqual(['folder', 'loose']);
  });

  it('never nests a folder inside itself or a page that is not a folder', () => {
    const pages = [page('outer', 1, null, 'folder'), page('inner', 2, 'outer', 'folder'), page('doc', 3)];
    expect(canMovePage(pages, 'outer', 'inner', 'inside')).toBe(false);
    expect(canMovePage(pages, 'outer', 'outer', 'inside')).toBe(false);
    expect(canMovePage(pages, 'inner', 'doc', 'inside')).toBe(false);
    expect(canMovePage(pages, 'doc', 'inner', 'inside')).toBe(true);
  });

  it('renumbers siblings when there is no room left between two keys', () => {
    const pages = [page('a', 1), page('b', 1), page('c', 2)];
    pages[0].sortOrder = 5;
    pages[1].sortOrder = 5;
    expect(movePage(pages, 'c', 'b', 'before')).toBe(true);
    expect(order(pages, null)).toEqual(['a', 'c', 'b']);
  });
});
