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

  it('draws figures that hold text and arrows', () => {
    const scene = readScene('');
    addShapes(scene, [
      { id: 'nube', type: 'cloud', text: 'Internet', color: '#a9d3ff' }, { id: 'datos', type: 'cylinder', text: 'Base de datos', color: 'green', stroke: '#338ced' }, { id: 'une', type: 'arrow', from: 'nube', to: 'datos', startHead: 'dot', endHead: 'triangle' },
    ]);
    const find = (id: string) => scene.elements.find((element) => element.id === id)!;
    const parts = (id: string) => scene.elements.filter((element) => element.customData?.knotePart === id);
    expect(find('datos')).toMatchObject({ type: 'rectangle', strokeColor: 'transparent', backgroundColor: 'transparent' });
    expect(parts('datos').map((part) => part.backgroundColor)).toEqual(['#b2f2bb', 'transparent']);
    // The text goes last: the editor paints in this order.
    const at = (id: string) => scene.elements.findIndex((element) => element.id === id);
    expect(scene.elements[at('nube') + 1]).toMatchObject({ containerId: 'nube' });
    expect(new Set(scene.elements.slice(0, 3).map((element) => (element.groupIds as string[]).join())).size).toBe(1);
    expect(find('une')).toMatchObject({ startArrowhead: 'dot', endArrowhead: 'triangle' });
    expect(describeScene(scene)).toHaveLength(3);
    expect(describeScene(scene)[1]).toMatchObject({ id: 'datos', type: 'cylinder', text: 'Base de datos', color: '#b2f2bb', stroke: '#338ced' });

    changeShapes(scene, [{ id: 'datos', x: 500, y: 500, width: 200, height: 300, color: '#ffe08a' }]);
    const [outline] = parts('datos');
    expect(outline).toMatchObject({ x: 500, width: 200, height: 300, backgroundColor: '#ffe08a' });
    const end = find('une').points!.at(-1)!;
    expect(find('une').x + end[0]).toBeGreaterThan(450);
    removeShapes(scene, ['datos']);
    expect(parts('datos')).toEqual([]);
    expect(scene.elements).toHaveLength(4);
  });
  it('reaches the outline of a figure, not its box', () => {
    const scene = readScene('');
    addShapes(scene, [{ id: 't', type: 'triangle', x: 0, y: 0, width: 200, height: 200 }, { id: 'r', type: 'rectangle', x: 400, y: 65, width: 100, height: 70 }, { id: 'f', type: 'arrow', from: 'r', to: 't' }]);
    const arrow = scene.elements.find((element) => element.id === 'f')!;
    // Half way down, a triangle of 200 ends at 150.
    expect(arrow.x + arrow.points!.at(-1)![0]).toBeCloseTo(154, 0);
  });
  it('draws paths, polygons and strokes, and handles them as one drawing', () => {
    const scene = readScene('');
    addShapes(scene, [
      { id: 'cara', type: 'path', d: 'M0 0H100V100H0Z m20 20 h10', color: '#ffb066', group: 'gato', strokeWidth: 4 }, { id: 'oreja', type: 'polygon', points: [[0, 0], [20, -40], [40, 0]], group: 'gato' },
      { id: 'bigote', type: 'draw', points: [[0, 50], [-30, 45], [-60, 50]], group: 'gato' }, { id: 'nombre', type: 'text', text: 'Gato', x: 20, y: 120, group: 'gato' }, { id: 'icono', type: 'path', d: 'M0 0L24 0L24 12Z', x: 300, y: 300, width: 240 },
    ]);
    const shown = (id: string) => describeScene(scene).find((element) => element.id === id)!;
    expect(shown('cara')).toMatchObject({ type: 'path', x: 0, y: 0, width: 100, height: 100, group: 'gato' });
    expect(shown('oreja')).toMatchObject({ type: 'polygon', y: -40, height: 40 });
    expect(shown('bigote')).toMatchObject({ type: 'draw', x: -60, width: 60 });
    expect(shown('icono')).toMatchObject({ x: 300, y: 300, width: 240, height: 120 });
    const members = scene.elements.filter((element) => element.customData?.knoteGroup === 'gato');
    expect(members).toHaveLength(5);
    expect(new Set(members.map((element) => (element.groupIds as string[]).at(-1))).size).toBe(1);

    changeShapes(scene, [{ id: 'gato', x: 1000, width: 320, stroke: '#ff4d6d' }]);
    expect(shown('bigote')).toMatchObject({ x: 1000, width: 120, stroke: '#ff4d6d' });
    expect(shown('cara')).toMatchObject({ x: 1120, width: 200, height: 200 });
    changeShapes(scene, [{ id: 'icono', angle: 90 }]);
    expect(shown('icono')).toMatchObject({ angle: 90, x: 360, y: 240, width: 120, height: 240 });
    changeShapes(scene, [{ id: 'icono', angle: 0 }]);
    expect(shown('icono')).toMatchObject({ x: 300, y: 300, width: 240, height: 120 });
    changeShapes(scene, [{ id: 'icono', layer: 'back' }]);
    expect(scene.elements[0].id).toBe('icono');
    const keys = scene.elements.map((element) => element.index!);
    expect([...keys].sort()).toEqual(keys);
    expect(() => changeShapes(scene, [{ id: 'gato', text: 'x' }])).toThrow('grupo');
    removeShapes(scene, ['gato']);
    expect(scene.elements).toHaveLength(1);
  });
  it('explains what is wrong with a drawing', () => {
    const add = (shape: Record<string, unknown>) => () => addShapes(readScene(''), [{ id: 'z', type: 'path', d: 'M0 0L9 9', ...shape } as never, { type: 'rectangle', id: 'r' }, { type: 'arrow', from: 'r', to: 'z' }]);
    expect(add({ d: 'L0 0' })).toThrow('empezar por M');
    expect(add({ d: 'M0 0 L5' })).toThrow('grupos de 2');
    expect(add({ d: 'M0 0 X5 5' })).toThrow('no se entiende');
    expect(add({ d: undefined })).toThrow('necesita «d»');
    expect(add({})).toThrow('no a otras líneas');
    expect(() => addShapes(readScene(''), [{ type: 'polygon', points: [[0, 0], [1, 1]] }])).toThrow('al menos 3');
  });
});
