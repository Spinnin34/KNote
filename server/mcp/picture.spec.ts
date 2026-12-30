// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { addShapes, readScene } from './board';
import { photograph, roomOf, roomOfAll, sceneSvg } from './picture';

const board = () => {
  const scene = readScene('');
  addShapes(scene, [
    { id: 'a', type: 'rectangle', text: 'Uno & <dos>', color: '#a9d3ff', opacity: 50 }, { id: 'b', type: 'diamond', text: 'Dos', dashed: true }, { id: 'c', type: 'ellipse', angle: 30, fill: 'hachure', color: '#ffc9a3' },
    ...(['arrow', 'triangle', 'dot', 'circle', 'bar', 'diamond', 'one', 'many', 'one_or_many'] as const).map((endHead) => ({ type: 'arrow' as const, from: 'a', to: 'b', endHead, startHead: endHead })),
    { type: 'arrow', from: 'b', to: 'c', text: 'Sí' }, { type: 'arrow', points: [[0, 0], [50, 0], [50, 90]], curved: false }, { type: 'line', points: [[0, 0], [90, 10]], dotted: true }, { type: 'draw', points: [[0, 0], [40, 30], [90, 0]], color: '#ff4d6d' },
    { type: 'path', d: 'M0 0 h50 v50z', color: '#b5ecb5' },
  ]);
  return scene;
};

describe('pictures of a whiteboard', () => {
  it('draws every kind of element', async () => {
    const scene = board();
    const room = roomOfAll(scene.elements);
    const svg = sceneSvg(scene, room, 1);
    expect(svg).not.toMatch(/NaN|undefined|Infinity/);
    expect(svg).toContain('Uno &amp; &lt;dos&gt;');
    expect(svg).toContain('stroke-dasharray');
    expect(svg).toContain('mask="url(#m0)"');
    const { png, scale } = await photograph(scene, room, 500);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(Math.max(png.readUInt32BE(16), png.readUInt32BE(20))).toBeLessThanOrEqual(501);
    expect(scale).toBeGreaterThan(0);
  });
  it('takes into account that a shape is turned', () => {
    const scene = readScene('');
    addShapes(scene, [{ id: 'a', type: 'rectangle', x: 0, y: 0, width: 200, height: 100, angle: 90 }]);
    const room = roomOf(scene.elements[0]);
    expect([room.x, room.y, room.width, room.height].map(Math.round)).toEqual([50, -50, 100, 200]);
  });
  it('lets nothing written in a drawing out of its place', () => {
    const scene = readScene('');
    addShapes(scene, [{ id: 'a', type: 'text', text: '</text><image href="file:///etc/passwd"/>' }]);
    Object.assign(scene.elements[0], { strokeColor: '"/><script>' });
    scene.appState = { viewBackgroundColor: 'url(#x)' };
    const svg = sceneSvg(scene, roomOfAll(scene.elements), 1);
    expect(svg).not.toMatch(/<image|<script|url\(/);
  });
});
