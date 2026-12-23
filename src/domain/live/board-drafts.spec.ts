import { expect, it } from 'vitest';
import { byIndex, draftUpdate, isNewer, readDraft } from './board-drafts';

const stroke = (count: number, version: number) => ({ id: 'a', type: 'freedraw', version, versionNonce: 1, points: Array.from({ length: count }, (_, step) => [step, step]), pressures: Array.from({ length: count }, () => 1) });

it('sends only the new points of a stroke and puts it back together', () => {
  const update = draftUpdate(stroke(5, 2), 3);
  expect(update.element.points).toHaveLength(2);
  expect(readDraft(update, stroke(3, 1))).toEqual(stroke(5, 2));
  expect(readDraft(update, stroke(2, 1))).toBeNull();
  expect(readDraft(update, undefined)).toBeNull();
  expect(draftUpdate(stroke(2, 3), 3)).toEqual({ element: stroke(2, 3) });
});

it('orders the drawing and the versions the same way on every screen', () => {
  const [first, second] = [{ id: 'x', version: 2, versionNonce: 5, index: 'a1' }, { id: 'y', version: 2, versionNonce: 9, index: 'a0' }];
  expect(byIndex([first, second])).toEqual([second, first]);
  expect([isNewer(first, second), isNewer(second, first), isNewer(first, first)]).toEqual([true, false, false]);
});
