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
  it('draws pictures with their caption, in proportion', () => {
    const scene = readScene('');
    const pictures = new Map([['foto', { assetId: 'b'.repeat(36), mimeType: 'image/png', width: 1600, height: 800 }]]);
    addShapes(scene, [
      { id: 'foto', type: 'image', image: 'foto', text: 'Un pie de foto' }, { id: 'caja', type: 'rectangle', text: 'Abajo' }, { id: 'une', type: 'arrow', from: 'foto', to: 'caja' }, { id: 'ancha', type: 'image', image: 'foto', width: 500 },
    ], 'down', pictures);
    const find = (id: string) => scene.elements.find((element) => element.id === id)!;
    const caption = scene.elements.find((element) => element.text === 'Un pie de foto')!;
    expect(find('foto')).toMatchObject({ width: 320, height: 160, status: 'saved' });
    expect(find('ancha')).toMatchObject({ width: 500, height: 250 });
    expect(caption.y).toBeGreaterThan(find('foto').y + 160);
    expect(caption.groupIds).toEqual(find('foto').groupIds);
    expect(find('une').y).toBeGreaterThan(caption.y + caption.height);
    expect(find('caja').y).toBeGreaterThan(find('une').y);
    expect(describeScene(scene).find(({ id }) => id === 'foto')).toMatchObject({ type: 'image', text: 'Un pie de foto', image: `knote-asset:${'b'.repeat(36)}` });
    expect(describeScene(scene)).toHaveLength(4);

    changeShapes(scene, [{ id: 'foto', x: 1000, y: 1000, height: 80 }, { id: 'ancha', text: 'Otro pie' }]);
    expect(find('foto')).toMatchObject({ width: 160, height: 80 });
    expect(caption).toMatchObject({ y: 1088 });
    expect(caption.x + caption.width / 2).toBeCloseTo(1080, 0);
    expect(sceneText(JSON.stringify(scene))).toContain('Otro pie');
    removeShapes(scene, ['foto', 'ancha']);
    expect(scene.elements.map((element) => element.type).sort()).toEqual(['arrow', 'rectangle', 'text']);
    expect(scene.files).toEqual({});
    expect(() => addShapes(scene, [{ type: 'image' }])).toThrow('necesita «image»');
    expect(() => addShapes(scene, [{ type: 'rectangle', image: 'foto' }], 'down', pictures)).toThrow('solo va en');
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
