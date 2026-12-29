// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { mergeElements } from '../../src/domain/live/page-patch';
import { addShapes, changeShapes, describeScene, readScene, removeShapes, sceneText } from './board';

const flow = () => {
  const scene = readScene('');
  addShapes(scene, [
    { id: 'a', type: 'ellipse', text: 'Inicio' }, { id: 'b', type: 'diamond', text: '¿Funciona de verdad o hay que revisarlo todo otra vez?' }, { id: 'c', type: 'rectangle', text: 'Fin', color: 'green' },
    { type: 'arrow', from: 'a', to: 'b' }, { id: 'yes', type: 'arrow', from: 'b', to: 'c', text: 'Sí' }, { type: 'arrow', from: 'c', to: 'b', text: 'No' },
  ]);
  return scene;
};

describe('whiteboards drawn by agents', () => {
  it('lays a diagram out along its arrows, also with loops', () => {
    const scene = flow();
    const [a, b, c] = ['a', 'b', 'c'].map((id) => scene.elements.find((element) => element.id === id)!);
    expect(a.y + a.height).toBeLessThan(b.y);
    expect(b.y + b.height).toBeLessThan(c.y);
    expect(a.x + a.width / 2).toBeCloseTo(b.x + b.width / 2, 0);
    const label = scene.elements.find((element) => element.containerId === 'b')!;
    expect(label.height).toBeLessThan(b.height / 2 + 1);
    const arrow = scene.elements.find((element) => element.id === 'yes')!;
    expect(arrow).toMatchObject({ startBinding: { elementId: 'b' }, endBinding: { elementId: 'c' } });
    expect(arrow.y).toBeGreaterThanOrEqual(b.y + b.height - 1);
    expect(b.boundElements).toHaveLength(4);
  });
  it('gives every element an order that live editing can merge', () => {
    const scene = flow();
    addShapes(scene, [{ type: 'note', text: 'Otra' }]);
    const keys = scene.elements.map((element) => element.index!);
    expect([...keys].sort()).toEqual(keys);
    expect(new Set(keys).size).toBe(keys.length);
    expect(mergeElements([], scene.elements as never[], [])).toHaveLength(scene.elements.length);
  });
  it('takes arrows around what is in their way and keeps the bends someone drew', () => {
    const scene = readScene('');
    addShapes(scene, [
      { id: 'a', type: 'rectangle' }, { id: 'b', type: 'rectangle' }, { id: 'c', type: 'rectangle' }, { id: 'ab', type: 'arrow', from: 'a', to: 'b' }, { type: 'arrow', from: 'b', to: 'c' },
      { id: 'back', type: 'arrow', from: 'c', to: 'a' }, { id: 'ba', type: 'arrow', from: 'b', to: 'a' }, { id: 'own', type: 'arrow', from: 'a', to: 'b', points: [[0, 0], [400, 50], [0, 100]] },
    ]);
    const find = (id: string) => scene.elements.find((element) => element.id === id)!;
    const bend = (id: string) => find(id).x + find(id).points![1][0];
    expect(find('ab').points).toHaveLength(2);
    expect(bend('back')).toBeLessThan(find('b').x);
    expect(find('ba').points).toHaveLength(3);
    changeShapes(scene, [{ id: 'b', x: 600 }, { id: 'c', y: 500 }]);
    expect(find('back').points).toHaveLength(2);
    expect(bend('own')).toBe(400);
  });
  it('moves arrows and texts with their shapes, and forgets what is deleted', () => {
    const scene = flow();
    const before = scene.elements.find((element) => element.id === 'yes')!.version;
    changeShapes(scene, [{ id: 'c', x: 900, y: 0, text: 'Se acabó' }, { id: 'a', text: '' }]);
    const arrow = scene.elements.find((element) => element.id === 'yes')!;
    expect(arrow.version).toBeGreaterThan(before);
    expect(arrow.x + arrow.points!.at(-1)![0]).toBeGreaterThan(850);
    expect(sceneText(JSON.stringify(scene))).toContain('Se acabó');
    expect(sceneText(JSON.stringify(scene))).not.toContain('Inicio');
    removeShapes(scene, ['c']);
    expect(describeScene(scene).filter((element) => element.type === 'arrow').map((element) => element.to)).toEqual(['b', undefined, 'b']);
    expect(scene.elements.some((element) => element.containerId === 'c')).toBe(false);
    expect(() => changeShapes(scene, [{ id: 'c', x: 1 }])).toThrow('No hay');
  });
});
