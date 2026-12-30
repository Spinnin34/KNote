// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { boundsOf, FIGURE_NAMES, figureStrokes, readPath, smooth } from './figures';

describe('figures', () => {
  it('closes every outline and fills the box it is given', () => {
    for (const name of FIGURE_NAMES) {
      const [outline] = figureStrokes(name, { x: 10, y: 20, width: 200, height: 100 });
      const box = boundsOf(outline.points);
      expect(outline.closed, name).toBe(true);
      expect(box.x, name).toBeCloseTo(10, -0.5);
      expect(box.y, name).toBeGreaterThan(19);
      expect(box.width, name).toBeGreaterThan(190);
      expect(box.width, name).toBeLessThan(201);
    }
  });
  it('reads every command of a path, also relative and stuck together', () => {
    const [line] = readPath('m10-5l5,5h10v-5');
    expect(line).toEqual({ closed: false, points: [[10, -5], [15, 0], [25, 0], [25, -5]] });
    expect(readPath('M0 0 10 0 10 10z')[0]).toEqual({ closed: true, points: [[0, 0], [10, 0], [10, 10], [0, 0]] });
    expect(readPath('M0 0C0 10 10 10 10 0S20-10 20 0')[0].points.at(-1)).toEqual([20, 0]);
    expect(boundsOf(readPath('M0 0Q10 20 20 0T40 0')[0].points)).toMatchObject({ width: 40, height: 20 });
    const circle = boundsOf(readPath('M0 50a50 50 0 10100 0a50 50 0 10-100 0')[0].points);
    expect(circle.width).toBeCloseTo(100, 0);
    expect(circle.height).toBeCloseTo(100, 0);
    expect(readPath('M0 0L1 1M5 5L6 6')).toHaveLength(2);
    expect(() => readPath(`M0 0${'L1 1'.repeat(7000)}`)).toThrow('demasiado largo');
  });
  it('goes through the points it softens', () => {
    const line = smooth([[0, 0], [50, 40], [100, 0]]);
    expect(line).toContainEqual([50, 40]);
    expect(line.length).toBeGreaterThan(10);
    const loop = smooth([[0, 0], [50, 40], [100, 0]], true);
    expect(loop.at(-1)).toEqual([0, 0]);
  });
});
