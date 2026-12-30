import { randomInt, randomUUID } from 'node:crypto';
import { generateNKeysBetween } from 'fractional-indexing';
import type { Picture } from './images.js';
import { ToolError } from './store.js';

/** Whiteboards are stored as Excalidraw scenes. These build complete elements, as its editor would, from a short description. */
export interface BoardElement {
  id: string; type: string; x: number; y: number; width: number; height: number; index?: string | null; isDeleted?: boolean;
  version: number; versionNonce: number; updated: number; boundElements?: { id: string; type: string }[] | null;
  strokeColor?: string; backgroundColor?: string; text?: string; originalText?: string; containerId?: string | null; fontSize?: number;
  points?: [number, number][]; startBinding?: { elementId: string; focus: number; gap: number } | null; endBinding?: { elementId: string; focus: number; gap: number } | null;
  autoResize?: boolean; customData?: Record<string, unknown>; [key: string]: unknown;
}
export interface Scene { elements: BoardElement[]; appState?: Record<string, unknown>; files?: Record<string, unknown> }

export interface ShapeInput {
  id?: string; type: 'rectangle' | 'ellipse' | 'diamond' | 'note' | 'text' | 'image' | 'arrow' | 'line';
  x?: number; y?: number; width?: number; height?: number; text?: string; color?: string; stroke?: string; fontSize?: number;
  from?: string; to?: string; points?: [number, number][]; dashed?: boolean; link?: string;
  /** What `pictures` calls the picture of an image. */ image?: string;
}
export interface ShapeChange { id: string; x?: number; y?: number; width?: number; height?: number; text?: string; color?: string; stroke?: string; fontSize?: number }

const INK = '#1e1e1e';
const NOTE = '#ffec99';
const COLORS: Record<string, string> = { yellow: '#ffec99', blue: '#a5d8ff', red: '#ffc9c9', green: '#b2f2bb', purple: '#d0bfff', orange: '#ffd8a8', gray: '#e9ecef', none: 'transparent' };
const paint = (value: string | undefined, fallback: string) => (value === undefined ? fallback : COLORS[value] ?? value);
const containers = new Set(['rectangle', 'ellipse', 'diamond']);
const solid = new Set([...containers, 'image']);
const PICTURE_SIDE = 320;
const CAPTION_SIZE = 16;
const CAPTION_GAP = 8;
/** Assistants fill boards with sticky notes when nobody stops them. A few more need someone to have asked for them. */
const NOTE_LIMIT = 3;
const nonce = () => randomInt(1, 2 ** 31);
const round = (value: number) => Math.round(value * 100) / 100;

export function readScene(content: string): Scene {
  if (!content) return { elements: [] };
  try {
    const scene = JSON.parse(content) as Scene;
    if (Array.isArray(scene?.elements)) return scene;
  } catch { /* Reported below. */ }
  throw new ToolError('No se pudo leer el dibujo de esta pizarra.');
}

function touch(element: BoardElement): void {
  element.version = (element.version || 0) + 1;
  element.versionNonce = nonce();
  element.updated = Date.now();
}
function base(type: string, id: string, x: number, y: number, width: number, height: number): BoardElement {
  return {
    id, type, x: round(x), y: round(y), width: round(width), height: round(height), angle: 0, strokeColor: INK, backgroundColor: 'transparent', fillStyle: 'solid',
    strokeWidth: 2, strokeStyle: 'solid', roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: nonce(), version: 1, versionNonce: nonce(),
    isDeleted: false, boundElements: [], updated: Date.now(), link: null, locked: false, index: null,
  };
}

// There is no canvas here to measure letters, so their width is estimated on the generous side.
const lineWidth = (line: string, size: number) => [...line].reduce((sum, letter) => sum + (/[\p{Lu}MWmw@]/u.test(letter) ? 0.72 : /[ilj.,;:'|!\s]/.test(letter) ? 0.34 : /\p{Emoji_Presentation}|[\u3000-\u9fff]/u.test(letter) ? 1.1 : 0.56), 0) * size;
function wrap(text: string, size: number, limit: number): string[] {
  return text.split('\n').flatMap((paragraph) => {
    const lines: string[] = [];
    let line = '';
    for (const word of paragraph.split(' ')) {
      const next = line ? line + ' ' + word : word;
      if (line && lineWidth(next, size) > limit) { lines.push(line); line = word; } else line = next;
    }
    return [...lines, line];
  });
}
function measure(text: string, size: number, limit = Infinity) {
  const lines = wrap(text, size, limit);
  return { text: lines.join('\n'), width: Math.max(10, ...lines.map((line) => lineWidth(line, size))), height: lines.length * size * 1.25 };
}
function textElement(id: string, value: string, size: number, x: number, y: number, containerId: string | null, limit = Infinity): BoardElement {
  const box = measure(value, size, limit);
  return {
    ...base('text', id, x, y, box.width, box.height), text: box.text, originalText: value, fontSize: size, fontFamily: 5, lineHeight: 1.25,
    textAlign: containerId ? 'center' : 'left', verticalAlign: containerId ? 'middle' : 'top', containerId, autoResize: true,
  };
}

/** How much of a shape its text can use. */
const usable = (type: string) => (type === 'diamond' ? 0.5 : type === 'ellipse' ? 0.7 : 1);
function sizeFor(type: string, text: string, size: number, width?: number, height?: number) {
  const natural = measure(text, size, 240);
  const wide = width ?? Math.max(140, (natural.width + 32) / usable(type));
  const inner = measure(text, size, Math.max(size, wide * usable(type) - 16));
  return { width: wide, height: Math.max(height ?? (type === 'diamond' ? 100 : 70), text ? (inner.height + 20) / usable(type) : 0) };
}

const captionLimit = (width: number) => Math.max(120, width);
/** A picture keeps its proportions: it fits in the measures given, or in a comfortable size. */
function pictureSize({ width, height }: { width: number; height: number }, wide?: number, high?: number) {
  const scale = wide === undefined && high === undefined ? Math.min(1, PICTURE_SIDE / Math.max(width, height)) : Math.min((wide ?? Infinity) / width, (high ?? Infinity) / height);
  return { width: Math.max(1, width * scale), height: Math.max(1, height * scale) };
}

const center = (element: BoardElement): [number, number] => [element.x + element.width / 2, element.y + element.height / 2];
/** Where a line from the middle of a shape towards a point leaves its outline. */
function edge(element: BoardElement, [toX, toY]: [number, number], gap: number): [number, number] {
  const [x, y] = center(element);
  const [dx, dy] = [toX - x, toY - y];
  const distance = Math.hypot(dx, dy);
  if (!distance) return [x, y];
  const [halfWidth, halfHeight] = [Math.max(1, element.width / 2), Math.max(1, element.height / 2)];
  const reach = element.type === 'ellipse' ? 1 / Math.hypot(dx / halfWidth, dy / halfHeight)
    : element.type === 'diamond' ? 1 / (Math.abs(dx) / halfWidth + Math.abs(dy) / halfHeight)
      : Math.min(dx ? halfWidth / Math.abs(dx) : Infinity, dy ? halfHeight / Math.abs(dy) : Infinity);
  const share = Math.min(0.49 + reach / 2, reach + gap / distance);
  return [x + dx * share, y + dy * share];
}

const spread = (points: readonly [number, number][], axis: 0 | 1) => Math.max(...points.map((point) => point[axis])) - Math.min(...points.map((point) => point[axis]));
/** Whether a straight line goes through the box of a shape. */
function crosses(start: [number, number], end: [number, number], shape: BoardElement): boolean {
  let [enter, leave] = [0, 1];
  for (const axis of [0, 1] as const) {
    const [low, size] = axis === 0 ? [shape.x, shape.width] : [shape.y, shape.height];
    const delta = end[axis] - start[axis];
    if (!delta) { if (start[axis] < low || start[axis] > low + size) return false; continue; }
    const [near, far] = [(low - start[axis]) / delta, (low + size - start[axis]) / delta].sort((a, b) => a - b);
    [enter, leave] = [Math.max(enter, near), Math.min(leave, far)];
  }
  return enter < leave;
}

class Board {
  readonly byId: Map<string, BoardElement>;
  constructor(readonly scene: Scene) { this.byId = new Map(scene.elements.map((element) => [element.id, element])); }

  add(element: BoardElement): BoardElement {
    this.scene.elements.push(element);
    this.byId.set(element.id, element);
    return element;
  }
  bind(owner: BoardElement, id: string, type: 'text' | 'arrow'): void {
    if (owner.boundElements?.some((item) => item.id === id)) return;
    owner.boundElements = [...owner.boundElements ?? [], { id, type }];
  }
  shape(id: string): BoardElement {
    const element = this.byId.get(id);
    if (!element || element.isDeleted) throw new ToolError(`No hay ningún elemento «${id}» en la pizarra.`);
    return element;
  }
  /** The text inside a shape, in the middle of an arrow or under a picture. */
  label(owner: BoardElement): BoardElement | undefined {
    if (owner.type === 'image') return this.scene.elements.find((element) => element.type === 'text' && !element.isDeleted && element.customData?.knoteCaption === owner.id);
    return (owner.boundElements ?? []).filter((item) => item.type === 'text').map((item) => this.byId.get(item.id)).find((item) => item && !item.isDeleted);
  }
  /** Pictures cannot hold text, so theirs goes under them and they move as a group. */
  caption(picture: BoardElement, value: string, size = CAPTION_SIZE): void {
    const group = randomUUID();
    const label = this.add({ ...textElement(randomUUID(), value, size, 0, 0, null), textAlign: 'center', groupIds: [group], customData: { knoteCaption: picture.id } });
    label.strokeColor = INK;
    picture.groupIds = [group, ...picture.groupIds as string[] ?? []];
    this.placeLabel(picture);
  }
  /** The room a shape takes: a picture with its caption. */
  box(shape: BoardElement): BoardElement {
    const label = shape.type === 'image' ? this.label(shape) : undefined;
    return label ? { ...shape, height: Math.max(shape.height, label.y + label.height - shape.y) } : shape;
  }
  /** Fits the text of a shape inside it, the text of an arrow in its middle and the text of a picture under it. */
  placeLabel(owner: BoardElement): void {
    const label = this.label(owner);
    if (!label) return;
    const size = label.fontSize ?? 20;
    const value = label.originalText ?? label.text ?? '';
    if (owner.type === 'image') {
      const under = measure(value, size, captionLimit(owner.width));
      Object.assign(label, { text: under.text, width: round(under.width), height: round(under.height), x: round(center(owner)[0] - under.width / 2), y: round(owner.y + owner.height + CAPTION_GAP) });
      touch(label);
      return;
    }
    const arrow = owner.type === 'arrow' || owner.type === 'line';
    const box = measure(value, size, arrow ? 220 : Math.max(size, owner.width * usable(owner.type) - 16));
    if (!arrow && box.height + 10 > owner.height * usable(owner.type)) owner.height = round((box.height + 20) / usable(owner.type));
    let [x, y] = center(owner);
    if (arrow && owner.points?.length) {
      const points = owner.points;
      const [from, to] = [points[Math.floor((points.length - 1) / 2)], points[Math.ceil((points.length - 1) / 2)]];
      [x, y] = [owner.x + (from[0] + to[0]) / 2, owner.y + (from[1] + to[1]) / 2];
    }
    Object.assign(label, { text: box.text, width: round(box.width), height: round(box.height), x: round(x - box.width / 2), y: round(y - box.height / 2) });
    touch(label);
  }
  /** A point beside the shapes a straight arrow would cross, or beside the arrow that already goes the other way. */
  detour(arrow: BoardElement, from: BoardElement, to: BoardElement): [number, number] | null {
    const [start, end] = [center(from), center(to)];
    const blocking = this.scene.elements.filter((shape) => shape.id !== from.id && shape.id !== to.id && !shape.isDeleted && solid.has(shape.type)).map((shape) => this.box(shape)).filter((shape) => crosses(start, end, shape));
    const opposite = this.scene.elements.some((other) => other !== arrow && !other.isDeleted && other.points?.length === 2 && other.startBinding?.elementId === to.id && other.endBinding?.elementId === from.id);
    if (!blocking.length && !opposite) return null;
    const middle: [number, number] = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
    const axis = Math.abs(end[1] - start[1]) >= Math.abs(end[0] - start[0]) ? 0 : 1;
    const side = axis === 0 ? 'width' : 'height';
    const position = (shape: BoardElement) => (axis === 0 ? shape.x : shape.y);
    const before = Math.min(middle[axis], ...blocking.map(position)) - 60;
    const after = Math.max(middle[axis], ...blocking.map((shape) => position(shape) + shape[side])) + 60;
    middle[axis] = middle[axis] - before <= after - middle[axis] ? before : after;
    return middle;
  }
  route(arrow: BoardElement): void {
    const [from, to] = [arrow.startBinding, arrow.endBinding].map((binding) => { const shape = binding && this.byId.get(binding.elementId); return shape ? this.box(shape) : undefined; });
    const points = (arrow.points ?? [[0, 0], [0, 0]]).map(([x, y]) => [arrow.x + x, arrow.y + y] as [number, number]);
    // The bends someone drew stay where they are. The ones added here are worked out again.
    let bends = arrow.customData?.knoteRoute ? [] : points.slice(1, -1);
    if (!bends.length && from && to && from.id !== to.id) {
      const bend = this.detour(arrow, from, to);
      bends = bend ? [bend] : [];
      arrow.customData = { ...arrow.customData, knoteRoute: Boolean(bend) };
    }
    let [start, end] = [points[0], points.at(-1)!];
    const [startAim, endAim] = [bends[0] ?? (to ? center(to) : end), bends.at(-1) ?? (from ? center(from) : start)];
    if (from) start = edge(from, startAim, 4);
    if (to) end = edge(to, endAim, 4);
    const relative = [start, ...bends, end].map(([x, y]) => [round(x - start[0]), round(y - start[1])] as [number, number]);
    Object.assign(arrow, { x: round(start[0]), y: round(start[1]), points: relative, width: spread(relative, 0), height: spread(relative, 1) });
    this.placeLabel(arrow);
  }
  follow(shape: BoardElement): void {
    for (const { id, type } of shape.boundElements ?? []) {
      const arrow = type === 'arrow' ? this.byId.get(id) : undefined;
      if (arrow && !arrow.isDeleted && !arrow.elbowed) { this.route(arrow); touch(arrow); }
    }
  }
}

/** Shapes without a position are arranged by their arrows: each one after those that lead to it. */
function arrange(shapes: ShapeInput[], arrows: ShapeInput[], direction: 'down' | 'right', top: number): void {
  const loose = shapes.filter((shape) => shape.x === undefined || shape.y === undefined);
  if (!loose.length) return;
  const ids = new Set(loose.map((shape) => shape.id!));
  const links = arrows.filter((arrow) => arrow.from !== arrow.to && ids.has(arrow.from ?? '') && ids.has(arrow.to ?? ''));
  const rank = new Map(loose.map((shape) => [shape.id!, 0]));
  // Links that go back to where they came from do not count, so loops also end.
  const forward: ShapeInput[] = [];
  const state = new Map<string, 'open' | 'done'>();
  const visit = (id: string) => {
    state.set(id, 'open');
    for (const link of links.filter((item) => item.from === id)) {
      if (state.get(link.to!) === 'open') continue;
      forward.push(link);
      if (!state.has(link.to!)) visit(link.to!);
    }
    state.set(id, 'done');
  };
  for (const { id } of loose) if (!links.some((link) => link.to === id)) visit(id!);
  for (const { id } of loose) if (!state.has(id!)) visit(id!);
  for (let turn = 0, moved = true; moved && turn <= loose.length; turn += 1) {
    moved = false;
    for (const { from, to } of forward) if (rank.get(to!)! <= rank.get(from!)!) { rank.set(to!, rank.get(from!)! + 1); moved = true; }
  }
  const layers: ShapeInput[][] = [];
  for (const shape of loose) (layers[links.length ? rank.get(shape.id!)! : Math.floor(loose.indexOf(shape) / 4)] ??= []).push(shape);
  const across = direction === 'down' || !links.length;
  let offset = top;
  for (const layer of layers.filter(Boolean)) {
    const length = layer.reduce((sum, shape) => sum + (across ? shape.width! : shape.height!), 0) + (layer.length - 1) * 60;
    let position = -length / 2;
    const depth = Math.max(...layer.map((shape) => (across ? shape.height! : shape.width!)));
    for (const shape of layer) {
      const inset = (depth - (across ? shape.height! : shape.width!)) / 2;
      if (across) { shape.x = position; shape.y = offset + inset; position += shape.width! + 60; }
      else { shape.y = position; shape.x = offset + inset; position += shape.height! + 60; }
    }
    offset += depth + (links.length ? 90 : 60);
  }
}

/** Refuses to fill a board with sticky notes that nobody asked for. */
export function checkNotes(scene: Scene, inputs: readonly ShapeInput[], wanted: boolean): void {
  const added = inputs.filter((input) => input.type === 'note').length;
  const present = scene.elements.filter((element) => !element.isDeleted && element.customData?.knoteNote).length;
  if (wanted || !added || added + present <= NOTE_LIMIT) return;
  throw new ToolError(`Son demasiadas notas adhesivas (${added + present}; caben ${NOTE_LIMIT} por pizarra). Usa rectangle, ellipse y diamond unidos con flechas para las ideas, text con fontSize grande para los títulos, text para las explicaciones e image para las imágenes. Solo si el usuario ha pedido notas adhesivas, repite la llamada con stickyNotes: true.`);
}

export function addShapes(scene: Scene, inputs: ShapeInput[], direction: 'down' | 'right' = 'down', pictures: ReadonlyMap<string, Picture> = new Map()): string[] {
  const board = new Board(scene);
  const taken = new Set(board.byId.keys());
  const items = inputs.map((input) => {
    if (input.id && taken.has(input.id)) throw new ToolError(`Ya hay un elemento con el id «${input.id}».`);
    const item = { ...input, id: input.id ?? randomUUID() };
    taken.add(item.id);
    if (item.image && item.type !== 'image') throw new ToolError('«image» solo va en un elemento de tipo image.');
    if (item.type === 'image') {
      const picture = pictures.get(item.image ?? '');
      if (!picture) throw new ToolError('Un elemento image necesita «image»: una dirección https o knote-asset:<id> de upload_image.');
      return { ...item, ...pictureSize(picture, item.width, item.height) };
    }
    if (item.type === 'arrow' || item.type === 'line' || item.type === 'text') {
      if (item.type === 'text') Object.assign(item, { ...measure(item.text ?? '', item.fontSize ?? 20, item.width), text: item.text ?? '' });
      return item;
    }
    return { ...item, ...sizeFor(item.type === 'note' ? 'rectangle' : item.type, item.text ?? '', item.fontSize ?? 20, item.width ?? (item.type === 'note' ? 180 : undefined), item.height ?? (item.type === 'note' ? 140 : undefined)) };
  });
  const linear = (item: ShapeInput) => item.type === 'arrow' || item.type === 'line';
  const present = scene.elements.filter((element) => !element.isDeleted);
  const start = present.length ? (direction === 'right' ? Math.max(...present.map((element) => element.x + element.width)) : Math.max(...present.map((element) => element.y + element.height))) + 100 : 0;
  // The caption of a picture also takes room.
  const captions = items.flatMap((item) => (item.type === 'image' && item.text?.trim() ? [{ item, room: measure(item.text, item.fontSize ?? CAPTION_SIZE, captionLimit(item.width!)).height + CAPTION_GAP }] : []));
  for (const { item, room } of captions) item.height! += room;
  arrange(items.filter((item) => !linear(item)), items.filter(linear), direction, start);
  for (const { item, room } of captions) item.height! -= room;

  for (const item of items.filter((entry) => !linear(entry))) {
    const size = item.fontSize ?? 20;
    if (item.type === 'text') {
      if (!item.text?.trim()) throw new ToolError('Un elemento de texto necesita «text».');
      const element = board.add(textElement(item.id, item.text, size, item.x!, item.y!, null, item.width));
      element.strokeColor = paint(item.stroke, INK);
      element.link = item.link ?? null;
      continue;
    }
    if (item.type === 'image') {
      const { assetId, mimeType } = pictures.get(item.image!)!;
      const fileId = randomUUID().replaceAll('-', '');
      (scene.files ??= {})[fileId] = { id: fileId, mimeType, created: Date.now(), dataURL: `knote-asset:${assetId}` };
      const element = board.add({ ...base('image', item.id, item.x!, item.y!, item.width!, item.height!), strokeColor: 'transparent', fileId, status: 'saved', scale: [1, 1], crop: null, link: item.link ?? null });
      if (item.text?.trim()) board.caption(element, item.text, item.fontSize);
      continue;
    }
    const note = item.type === 'note';
    const element = board.add({
      ...base(note ? 'rectangle' : item.type, item.id, item.x!, item.y!, item.width!, item.height!),
      backgroundColor: paint(item.color, note ? NOTE : 'transparent'), strokeColor: paint(item.stroke, note ? 'transparent' : INK),
      strokeStyle: item.dashed ? 'dashed' : 'solid', roundness: item.type === 'ellipse' ? null : { type: item.type === 'diamond' ? 2 : 3 }, link: item.link ?? null,
      ...(note ? { customData: { knoteNote: true } } : {}),
    });
    if (item.text) {
      const label = board.add(textElement(randomUUID(), item.text, size, 0, 0, item.id));
      board.bind(element, label.id, 'text');
      board.placeLabel(element);
    }
  }
  for (const item of items.filter(linear)) {
    const ends = [item.from, item.to].map((id) => (id === undefined ? null : board.shape(id)));
    if (!item.points?.length && (!ends[0] || !ends[1])) throw new ToolError('Una flecha o línea necesita «from» y «to», o al menos dos «points».');
    if (item.points && item.points.length < 2 && !(ends[0] && ends[1])) throw new ToolError('«points» necesita al menos dos puntos.');
    const points = item.points ?? [[0, 0], [0, 0]];
    const [x, y] = points[0];
    const relative = points.map(([pointX, pointY]) => [round(pointX - x), round(pointY - y)] as [number, number]);
    const element = board.add({
      ...base(item.type, item.id, x, y, spread(relative, 0), spread(relative, 1)), points: relative, strokeColor: paint(item.stroke, INK), strokeStyle: item.dashed ? 'dashed' : 'solid',
      roundness: { type: 2 }, lastCommittedPoint: null, startArrowhead: null, endArrowhead: item.type === 'arrow' ? 'arrow' : null,
      startBinding: ends[0] && { elementId: ends[0].id, focus: 0, gap: 4 }, endBinding: ends[1] && { elementId: ends[1].id, focus: 0, gap: 4 },
      ...(item.type === 'arrow' ? { elbowed: false } : {}), link: item.link ?? null,
    });
    for (const end of ends) if (end) { board.bind(end, element.id, 'arrow'); touch(end); }
    if (item.text && item.type === 'arrow') board.bind(element, board.add(textElement(randomUUID(), item.text, item.fontSize ?? 16, 0, 0, item.id)).id, 'text');
    if (ends.some(Boolean)) board.route(element);
    else board.placeLabel(element);
  }
  order(scene);
  return items.map((item) => item.id);
}

export function changeShapes(scene: Scene, changes: ShapeChange[]): void {
  const board = new Board(scene);
  for (const change of changes) {
    const element = board.shape(change.id);
    const [dx, dy] = [(change.x ?? element.x) - element.x, (change.y ?? element.y) - element.y];
    Object.assign(element, { x: round(element.x + dx), y: round(element.y + dy) });
    if (element.points && (change.width !== undefined || change.height !== undefined)) throw new ToolError('El tamaño de una flecha depende de lo que une: mueve las figuras o vuelve a dibujarla.');
    if (element.type === 'image') {
      if (change.width !== undefined || change.height !== undefined) { const size = pictureSize(element, change.width, change.height); Object.assign(element, { width: round(size.width), height: round(size.height) }); }
    } else {
      if (change.width !== undefined) element.width = change.width;
      if (change.height !== undefined) element.height = change.height;
    }
    if (change.color !== undefined) element.backgroundColor = paint(change.color, 'transparent');
    if (change.stroke !== undefined) element.strokeColor = paint(change.stroke, INK);
    const label = board.label(element);
    if (element.type === 'text') {
      if (change.fontSize) element.fontSize = change.fontSize;
      if (change.text !== undefined) element.originalText = change.text;
      if (change.text !== undefined || change.fontSize || change.width !== undefined) {
        const limit = change.width ?? (element.autoResize === false ? element.width : Infinity);
        const box = measure(element.originalText ?? element.text ?? '', element.fontSize ?? 20, limit);
        Object.assign(element, { text: box.text, width: round(box.width), height: round(box.height) });
      }
    } else if (change.text !== undefined || change.fontSize) {
      if (!solid.has(element.type) && element.type !== 'arrow') throw new ToolError(`El elemento «${change.id}» no puede llevar texto.`);
      if (!label && change.text && element.type === 'image') board.caption(element, change.text, change.fontSize);
      else if (!label && change.text) {
        board.bind(element, board.add(textElement(randomUUID(), change.text, change.fontSize ?? 20, 0, 0, element.id)).id, 'text');
      } else if (label && change.text === '') drop(board, [label.id]);
      else if (label) Object.assign(label, { ...(change.text === undefined ? {} : { originalText: change.text }), ...(change.fontSize ? { fontSize: change.fontSize } : {}) });
    }
    board.placeLabel(element);
    touch(element);
    board.follow(element);
  }
  order(scene);
}

function drop(board: Board, ids: readonly string[]): void {
  const gone = new Set(ids);
  for (const id of ids) {
    const shape = board.shape(id);
    for (const item of shape.boundElements ?? []) if (item.type === 'text') gone.add(item.id);
    const caption = shape.type === 'image' && board.label(shape);
    if (caption) gone.add(caption.id);
  }
  for (const id of gone) board.byId.delete(id);
  board.scene.elements = board.scene.elements.filter((element) => !gone.has(element.id));
  for (const element of board.scene.elements) {
    const bound = element.boundElements?.filter((item) => !gone.has(item.id));
    const [start, end] = [element.startBinding, element.endBinding].map((binding) => Boolean(binding && gone.has(binding.elementId)));
    if (bound?.length === element.boundElements?.length && !start && !end) continue;
    if (bound) element.boundElements = bound;
    if (start) element.startBinding = null;
    if (end) element.endBinding = null;
    touch(element);
  }
}
export function removeShapes(scene: Scene, ids: readonly string[]): void {
  drop(new Board(scene), [...new Set(ids)]);
  const used = new Set(scene.elements.map((element) => element.fileId).filter(Boolean));
  if (scene.files) scene.files = Object.fromEntries(Object.entries(scene.files).filter(([id]) => used.has(id)));
}

/** New elements go on top. The order travels in a key each element carries. */
function order(scene: Scene): void {
  const { elements } = scene;
  const first = elements.findIndex((element) => !element.index);
  if (first < 0) return;
  try {
    if (elements.slice(first).some((element) => element.index)) throw new Error('Mixed order');
    generateNKeysBetween(elements[first - 1]?.index ?? null, null, elements.length - first).forEach((key, at) => { elements[first + at].index = key; });
  } catch { generateNKeysBetween(null, null, elements.length).forEach((key, at) => { elements[at].index = key; }); }
}

/** What is on a board, in the same words used to draw on it. */
export function describeScene(scene: Scene): Record<string, unknown>[] {
  const board = new Board(scene);
  const captions = new Set(scene.elements.filter((element) => element.type === 'image' && !element.isDeleted).map((element) => board.label(element)?.id));
  return scene.elements.filter((element) => !element.isDeleted && !captions.has(element.id) && !(element.type === 'text' && element.containerId && board.byId.has(element.containerId))).map((element) => {
    const source = element.type === 'image' ? (scene.files?.[String(element.fileId)] as { dataURL?: string } | undefined)?.dataURL : undefined;
    const label = board.label(element);
    const value = element.type === 'text' ? element.originalText ?? element.text : label && (label.originalText ?? label.text);
    return {
      id: element.id, type: element.customData?.knoteNote ? 'note' : element.type, x: round(element.x), y: round(element.y), width: round(element.width), height: round(element.height),
      ...(value ? { text: value } : {}), ...(source?.startsWith('knote-asset:') ? { image: source } : {}),
      ...(element.backgroundColor && element.backgroundColor !== 'transparent' ? { color: element.backgroundColor } : {}),
      ...(element.startBinding ? { from: element.startBinding.elementId } : {}), ...(element.endBinding ? { to: element.endBinding.elementId } : {}),
    };
  });
}
export function sceneText(content: string): string {
  try { return readScene(content).elements.filter((element) => !element.isDeleted && element.type === 'text').map((element) => element.originalText ?? element.text ?? '').join('\n'); }
  catch { return ''; }
}
