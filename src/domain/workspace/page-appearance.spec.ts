import { expect, it } from 'vitest';
import { pageAppearance } from './page-appearance';
import type { WorkspacePage } from './types';

const page = (id: string, parentId: string | null, extra: Partial<WorkspacePage> = {}): WorkspacePage => ({
  id, title: id, type: 'doc', parentId, content: '', favorite: false, createdAt: 1, updatedAt: 1, entries: [], ...extra,
});

it('copies the icon and colour of the closest customised folder', () => {
  const pages = [
    page('root', null, { type: 'folder', icon: 'star', iconColor: '#22d3ee' }),
    page('inner', 'root', { type: 'folder' }),
    page('note', 'inner'),
    page('own', 'inner', { icon: 'flag' }),
  ];
  expect(pageAppearance(pages, pages[2]!)).toEqual({ icon: 'star', iconColor: '#22d3ee' });
  expect(pageAppearance(pages, pages[3]!)).toEqual({ icon: 'flag', iconColor: '#22d3ee' });
});

it('survives a broken parent loop', () => {
  const pages = [page('a', 'b'), page('b', 'a')];
  expect(pageAppearance(pages, pages[0]!)).toEqual({ icon: undefined, iconColor: undefined });
});
