import { expect, it } from 'vitest';
import { groupTrash, trashDaysLeft, trashExpired, type TrashItem } from './trash';

const DAY = 86_400_000;
const item = (id: string, parentId: string | null, deletedAt: number): TrashItem => ({ id, title: id, type: 'doc', parentId, deletedAt });

it('shows a folder once, with everything that was deleted along with it', () => {
  const groups = groupTrash([item('sub', 'folder', 10 * DAY + 20), item('deep', 'sub', 10 * DAY + 30), item('folder', null, 10 * DAY), item('alone', 'kept', 11 * DAY)]);
  expect(groups.map(({ item: { id }, inside }) => [id, inside.map((page) => page.id)])).toEqual([['alone', []], ['folder', ['sub', 'deep']]]);
});

it('keeps apart a page deleted on its own before its folder', () => {
  expect(groupTrash([item('before', 'folder', 8 * DAY), item('folder', null, 10 * DAY)]).map((group) => group.item.id)).toEqual(['folder', 'before']);
});

it('survives pages that point at each other, without losing any', () => {
  const groups = groupTrash([item('a', 'b', DAY), item('b', 'a', DAY)]);
  expect(groups.flatMap((group) => [group.item.id, ...group.inside.map((page) => page.id)]).sort()).toEqual(['a', 'b']);
});

it('counts the days that are left', () => {
  expect(trashDaysLeft(0, 0)).toBe(30);
  expect(trashDaysLeft(0, 29.5 * DAY)).toBe(1);
  expect([trashExpired(0, 30 * DAY - 1), trashExpired(0, 30 * DAY)]).toEqual([false, true]);
});
