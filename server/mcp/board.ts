import { randomInt, randomUUID } from 'node:crypto';
import { generateNKeysBetween } from 'fractional-indexing';
import type { Picture } from './images.js';
import { ToolError } from './errors.js';
import { boundsOf, FIGURES, figureStrokes, fit, isFigure, reachOf, readPath, smooth, turn, type Box, type FigureName, type Point, type Stroke } from './figures.js';

/** Whiteboards are stored as Excalidraw scenes. These build complete elements, as its editor would, from a short description. */
export interface BoardElement {
  id: string; type: string; x: number; y: number; width: number; height: number; index?: string | null; isDeleted?: boolean;
  version: number; versionNonce: number; updated: number; boundElements?: { id: string; type: string }[] | null;
  strokeColor?: string; backgroundColor?: string; text?: string; originalText?: string; containerId?: string | null; fontSize?: number;
  points?: [number, number][]; startBinding?: { elementId: string; focus: number; gap: number } | null; endBinding?: { elementId: string; focus: number; gap: number } | null;
  autoResize?: boolean; customData?: Record<string, unknown>; [key: string]: unknown;
}
export interface Scene { elements: BoardElement[]; appState?: Record<string, unknown>; files?: Record<string, unknown> }

export const HEADS = { none: null, arrow: 'arrow', triangle: 'triangle', dot: 'dot', circle: 'circle_outline', bar: 'bar', diamond: 'diamond', one: 'crowfoot_one', many: 'crowfoot_many', one_or_many: 'crowfoot_one_or_many' } as const;
export type Head = keyof typeof HEADS;
export const FONTS = { hand: 5, normal: 6, code: 8 } as const;
/** How something is painted, apart from its colours. */
export interface ShapeStyle {
  strokeWidth?: number; opacity?: number; dashed?: boolean; dotted?: boolean; fill?: 'solid' | 'hachure' | 'cross-hatch' | 'zigzag'; sketchy?: boolean;
  /** Degrees, clockwise. */ angle?: number; textColor?: string;
}
export interface ShapeInput extends ShapeStyle {
  id?: string; type: 'rectangle' | 'ellipse' | 'diamond' | 'note' | 'text' | 'image' | 'arrow' | 'line' | 'polygon' | 'path' | 'draw' | FigureName;
  x?: number; y?: number; width?: number; height?: number; text?: string; color?: string; stroke?: string; fontSize?: number;
  from?: string; to?: string; points?: [number, number][]; link?: string;
  /** An SVG path. */ d?: string; curved?: boolean; sharp?: boolean; startHead?: Head; endHead?: Head; font?: keyof typeof FONTS; align?: 'left' | 'center' | 'right';
  /** Name of the drawing it is part of. */ group?: string;
  /** What `pictures` calls the picture of an image. */ image?: string;
}
export interface ShapeChange extends ShapeStyle { id: string; layer?: 'front' | 'back'; x?: number; y?: number; width?: number; height?: number; text?: string; color?: string; stroke?: string; fontSize?: number }

const INK = '#1e1e1e';
const NOTE = '#ffec99';
const COLORS: Record<string, string> = { yellow: '#ffec99', blue: '#a5d8ff', red: '#ffc9c9', green: '#b2f2bb', purple: '#d0bfff', orange: '#ffd8a8', gray: '#e9ecef', none: 'transparent' };
const DRAWN = new Set(['polygon', 'path', 'draw']);
const radians = (degrees: number) => ((degrees % 360) + 360) % 360 * Math.PI / 180;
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

/** Only what was asked for, so that it serves to draw and to change. */
function look({ strokeWidth, opacity, dashed, dotted, fill, sketchy }: ShapeStyle): Partial<BoardElement> {
  return {
    ...(strokeWidth === undefined ? {} : { strokeWidth }), ...(opacity === undefined ? {} : { opacity }), ...(fill ? { fillStyle: fill } : {}), ...(sketchy === undefined ? {} : { roughness: sketchy ? 1 : 0 }),
    ...(dashed === undefined && dotted === undefined ? {} : { strokeStyle: dotted ? 'dotted' : dashed ? 'dashed' : 'solid' }),
  };
}

/** Where the points of a line are on the board, also when someone has turned it. */
function placed(element: BoardElement): Point[] {
  const points = (element.points ?? []).map(([x, y]): Point => [element.x + x, element.y + y]);
  if (!element.angle || !points.length) return points;
  const box = boundsOf(points);
  return points.map((point) => turn(point, [box.x + box.width / 2, box.y + box.height / 2], Number(element.angle)));
}
function setPoints(element: BoardElement, points: readonly Point[]): BoardElement {
  const [[x, y]] = points;
  const box = boundsOf(points);
  return Object.assign(element, { x: round(x), y: round(y), width: round(box.width), height: round(box.height), angle: 0, points: points.map((point): Point => [round(point[0] - x), round(point[1] - y)]) });
}
/** A line of a drawing. Freehand ones get the width of a pen; closed ones can be filled. */
function strokeElement(freehand: boolean, id: string, { points }: Stroke): BoardElement {
  return setPoints({
    ...base(freehand ? 'freedraw' : 'line', id, 0, 0, 0, 0), lastCommittedPoint: null,
    ...(freehand ? { pressures: [], simulatePressure: true } : { startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: null }),
  }, points);
}
/** Lines and strokes that nothing holds: they can be moved, stretched and turned as a whole. */
const loose = (element: BoardElement) => Boolean(element.points?.length && !element.startBinding && !element.endBinding);
const isClosed = (element: BoardElement) => { const [first, last] = [element.points?.[0], element.points?.at(-1)]; return Boolean(first && last && element.points!.length > 2 && Math.hypot(first[0] - last[0], first[1] - last[1]) < 1); };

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
const usable = (type: string) => (isFigure(type) ? FIGURES[type].room : type === 'diamond' ? 0.5 : type === 'ellipse' ? 0.7 : 1);
const kindOf = (element: BoardElement) => (isFigure(element.customData?.knoteShape) ? element.customData.knoteShape : element.type);
function sizeFor(type: string, text: string, size: number, width?: number, height?: number) {
  const natural = measure(text, size, 240);
  const [least, tall] = isFigure(type) ? FIGURES[type].size : [140, type === 'diamond' ? 100 : 70];
  const wide = width ?? Math.max(least, text ? (natural.width + 32) / usable(type) : 0);
  const inner = measure(text, size, Math.max(size, wide * usable(type) - 16));
  return { width: wide, height: Math.max(height ?? tall, text ? (inner.height + 20) / usable(type) : 0) };
}

const captionLimit = (width: number) => Math.max(120, width);
/** A picture keeps its proportions: it fits in the measures given, or in a comfortable size. */
function pictureSize({ width, height }: { width: number; height: number }, wide?: number, high?: number) {
  const scale = wide === undefined && high === undefined ? Math.min(1, PICTURE_SIDE / Math.max(width, height)) : Math.min((wide ?? Infinity) / width, (high ?? Infinity) / height);
  return { width: Math.max(1, width * scale), height: Math.max(1, height * scale) };
}

const center = (element: BoardElement): [number, number] => [element.x + element.width / 2, element.y + element.height / 2];
/** Where a line from the middle of a shape towards a point leaves its outline. */
function edge(element: BoardElement, aim: [number, number], gap: number): [number, number] {
  const [x, y] = center(element);
  const angle = Number(element.angle) || 0;
  if (angle) return turn(edge({ ...element, angle: 0 }, turn(aim, [x, y], -angle), gap), [x, y], angle);
  const [toX, toY] = aim;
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
  /** The other lines of a drawing, or the ones that give a figure its shape. */
  parts(owner: BoardElement): BoardElement[] {
    return owner.customData?.knoteShape || owner.customData?.knoteDrawn ? this.scene.elements.filter((element) => !element.isDeleted && element.customData?.knotePart === owner.id) : [];
  }
  /** Everything that moves together with a shape. */
  pieces(owner: BoardElement): BoardElement[] {
    const label = this.label(owner);
    return [...this.parts(owner), owner, ...(label ? [label] : [])];
  }
  /** The shapes of a drawing with a name, without their parts and texts. */
  group(name: string): BoardElement[] {
    const labels = new Set(this.scene.elements.filter((element) => element.type === 'image').map((element) => this.label(element)?.id));
    return this.scene.elements.filter((element) => !element.isDeleted && element.customData?.knoteGroup === name && !element.customData.knotePart && !labels.has(element.id) && !(element.type === 'text' && element.containerId));
  }
  join(name: string, owner: BoardElement): void {
    const known = this.scene.elements.find((element) => !element.isDeleted && element.customData?.knoteGroup === name);
    const id = (known?.groupIds as string[] | undefined)?.at(-1) ?? randomUUID();
    for (const piece of this.pieces(owner)) {
      piece.groupIds = [...piece.groupIds as string[] ?? [], id];
      piece.customData = { ...piece.customData, knoteGroup: name };
    }
  }
  /** The box of a shape, or of all the lines of a drawing. */
  frame(element: BoardElement): Box {
    if (loose(element)) return boundsOf([element, ...this.parts(element)].flatMap(placed));
    const points = element.points?.length ? boundsOf(placed(element)) : element;
    return { x: points.x, y: points.y, width: points.width, height: points.height };
  }
  /** Takes the lines of a drawing, or of a figure, from one box to another and turns them. */
  stretch(lines: BoardElement[], from: Box, to: Box, angleFrom: number, angleTo: number): void {
    const middle = (box: Box): Point => [box.x + box.width / 2, box.y + box.height / 2];
    for (const line of lines) {
      setPoints(line, fit(placed(line).map((point) => turn(point, middle(from), -angleFrom)), from, to).map((point) => turn(point, middle(to), angleTo)));
      touch(line);
    }
  }
  /** Where an arrow leaves a shape: figures have their own outline. */
  leave(shape: BoardElement, aim: Point, gap: number): Point {
    const [outline] = shape.customData?.knoteShape ? this.parts(shape) : [];
    const [x, y] = center(shape);
    const distance = Math.hypot(aim[0] - x, aim[1] - y);
    const reach = outline && distance ? reachOf(placed(outline), [x, y], aim) : null;
    if (reach === null) return edge(shape, aim, gap);
    const share = Math.min(0.49 + reach / 2, reach + gap / distance);
    return [x + (aim[0] - x) * share, y + (aim[1] - y) * share];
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
    const box = measure(value, size, arrow ? 220 : Math.max(size, owner.width * usable(kindOf(owner)) - 16));
    if (!arrow && box.height + 10 > owner.height * usable(kindOf(owner))) {
      const before = this.frame(owner);
      owner.height = round((box.height + 20) / usable(kindOf(owner)));
      this.stretch(this.parts(owner), before, this.frame(owner), Number(owner.angle) || 0, Number(owner.angle) || 0);
    }
    let [x, y] = center(owner);
    if (arrow && owner.points?.length) {
      const points = owner.points;
      const [from, to] = [points[Math.floor((points.length - 1) / 2)], points[Math.ceil((points.length - 1) / 2)]];
      [x, y] = [owner.x + (from[0] + to[0]) / 2, owner.y + (from[1] + to[1]) / 2];
    }
    Object.assign(label, { text: box.text, width: round(box.width), height: round(box.height), x: round(x - box.width / 2), y: round(y - box.height / 2), ...(arrow ? {} : { angle: owner.angle ?? 0 }) });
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
    if (from) start = this.leave(from, startAim, 4);
    if (to) end = this.leave(to, endAim, 4);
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

/** The lines of what is drawn point by point. */
function strokesOf({ type, d, points, curved, color }: ShapeInput): Stroke[] {
  if (type === 'path') {
    if (!d) throw new ToolError('Un elemento path necesita «d», como en SVG: «M0 0 C40 -40 80 40 120 0».');
    return readPath(d);
  }
  const least = type === 'polygon' ? 3 : 2;
  if (!points || points.length < least) throw new ToolError(`Un elemento ${type} necesita al menos ${least} «points».`);
  if (type === 'draw') { const line = smooth(points); return [{ points: line, closed: Boolean(color) }]; }
  const [first, last] = [points[0], points.at(-1)!];
  return [{ closed: true, points: curved ? smooth(points, true) : first[0] === last[0] && first[1] === last[1] ? points : [...points, first] }];
}

export function addShapes(scene: Scene, inputs: ShapeInput[], direction: 'down' | 'right' = 'down', pictures: ReadonlyMap<string, Picture> = new Map()): string[] {
  const board = new Board(scene);
  const taken = new Set(board.byId.keys());
  const items = inputs.map((input): ShapeInput & { id: string; strokes?: Stroke[] } => {
    if (input.id && taken.has(input.id)) throw new ToolError(`Ya hay un elemento con el id «${input.id}».`);
    const item = { ...input, id: input.id ?? randomUUID() };
    taken.add(item.id);
    if (item.image && item.type !== 'image') throw new ToolError('«image» solo va en un elemento de tipo image.');
    if (item.type === 'image') {
      const picture = pictures.get(item.image ?? '');
      if (!picture) throw new ToolError('Un elemento image necesita «image»: una dirección https o knote-asset:<id> de upload_image.');
      return { ...item, ...pictureSize(picture, item.width, item.height) };
    }
    if (item.d && item.type !== 'path') throw new ToolError('«d» solo va en un elemento de tipo path.');
    if (DRAWN.has(item.type)) {
      const strokes = strokesOf(item);
      const from = boundsOf(strokes.flatMap((stroke) => stroke.points));
      const scale = item.width !== undefined && from.width ? item.width / from.width : item.height !== undefined && from.height ? item.height / from.height : 1;
      const box = { x: item.x ?? from.x, y: item.y ?? from.y, width: item.width !== undefined && from.width ? item.width : from.width * scale, height: item.height !== undefined && from.height ? item.height : from.height * scale };
      const angle = radians(item.angle ?? 0);
      return { ...item, ...box, strokes: strokes.map(({ points, closed }): Stroke => ({ closed, points: fit(points, from, box).map((point) => turn(point, [box.x + box.width / 2, box.y + box.height / 2], angle)) })) };
    }
    if (item.type === 'arrow' || item.type === 'line' || item.type === 'text') {
      if (item.type === 'text') Object.assign(item, { ...measure(item.text ?? '', item.fontSize ?? 20, item.width), text: item.text ?? '' });
      return item;
    }
    return { ...item, ...sizeFor(item.type === 'note' ? 'rectangle' : item.type, item.text ?? '', item.fontSize ?? 20, item.width ?? (item.type === 'note' ? 180 : undefined), item.height ?? (item.type === 'note' ? 140 : undefined)) };
  });
  const linear = (item: ShapeInput) => item.type === 'arrow' || item.type === 'line';
  // A line that joins nothing is part of the drawing, and stays between what comes before and after it.
  const free = (item: ShapeInput) => linear(item) && item.from === undefined && item.to === undefined;
  const present = scene.elements.filter((element) => !element.isDeleted).map((element) => board.frame(element));
  const start = present.length ? (direction === 'right' ? Math.max(...present.map((element) => element.x + element.width)) : Math.max(...present.map((element) => element.y + element.height))) + 100 : 0;
  // The caption of a picture also takes room.
  const captions = items.flatMap((item) => (item.type === 'image' && item.text?.trim() ? [{ item, room: measure(item.text, item.fontSize ?? CAPTION_SIZE, captionLimit(item.width!)).height + CAPTION_GAP }] : []));
  for (const { item, room } of captions) item.height! += room;
  arrange(items.filter((item) => !linear(item)), items.filter(linear), direction, start);
  for (const { item, room } of captions) item.height! -= room;

  const write = (item: ShapeInput, id: string, value: string, size: number, x: number, y: number, containerId: string | null, limit?: number) => {
    const element = textElement(id, value, size, x, y, containerId, limit);
    return board.add({ ...element, ...(item.font ? { fontFamily: FONTS[item.font] } : {}), ...(item.textColor ? { strokeColor: item.textColor } : {}), ...(item.opacity === undefined ? {} : { opacity: item.opacity }) });
  };
  const join = (item: ShapeInput & { id: string }) => {
    const ends = [item.from, item.to].map((id) => (id === undefined ? null : board.shape(id)));
    if (!item.points?.length && (!ends[0] || !ends[1])) throw new ToolError('Una flecha o línea necesita «from» y «to», o al menos dos «points».');
    if (item.points && item.points.length < 2 && !(ends[0] && ends[1])) throw new ToolError('«points» necesita al menos dos puntos.');
    if (ends.some((end) => end?.points?.length)) throw new ToolError('Las flechas se unen a figuras, imágenes y textos, no a otras líneas ni a dibujos (polygon, path, draw). Usa «points», o una figura.');
    const points = item.points ?? [[0, 0], [0, 0]];
    const [x, y] = points[0];
    const relative = points.map(([pointX, pointY]) => [round(pointX - x), round(pointY - y)] as [number, number]);
    const element = board.add({
      ...base(item.type, item.id, x, y, spread(relative, 0), spread(relative, 1)), points: relative, strokeColor: paint(item.stroke, INK), ...look(item),
      ...(item.type === 'line' && item.color ? { backgroundColor: paint(item.color, 'transparent') } : {}),
      roundness: item.curved === false ? null : { type: 2 }, lastCommittedPoint: null, startArrowhead: HEADS[item.startHead ?? 'none'], endArrowhead: HEADS[item.endHead ?? (item.type === 'arrow' ? 'arrow' : 'none')],
      startBinding: ends[0] && { elementId: ends[0].id, focus: 0, gap: 4 }, endBinding: ends[1] && { elementId: ends[1].id, focus: 0, gap: 4 },
      ...(item.type === 'arrow' ? { elbowed: false } : {}), link: item.link ?? null,
    });
    for (const end of ends) if (end) { board.bind(end, element.id, 'arrow'); touch(end); }
    if (item.text && item.type === 'arrow') board.bind(element, write(item, randomUUID(), item.text, item.fontSize ?? 16, 0, 0, item.id).id, 'text');
    if (ends.some(Boolean)) board.route(element);
    else board.placeLabel(element);
  };

  for (const item of items) {
    if (free(item)) join(item);
    if (linear(item)) continue;
    const size = item.fontSize ?? 20;
    const angle = radians(item.angle ?? 0);
    if (item.type === 'text') {
      if (!item.text?.trim()) throw new ToolError('Un elemento de texto necesita «text».');
      const element = write(item, item.id, item.text, size, item.x!, item.y!, null, item.width);
      Object.assign(element, { strokeColor: item.textColor ?? paint(item.stroke, INK), link: item.link ?? null, angle, ...(item.align ? { textAlign: item.align } : {}) });
      continue;
    }
    if (item.type === 'image') {
      const { assetId, mimeType } = pictures.get(item.image!)!;
      const fileId = randomUUID().replaceAll('-', '');
      (scene.files ??= {})[fileId] = { id: fileId, mimeType, created: Date.now(), dataURL: `knote-asset:${assetId}` };
      const element = board.add({ ...base('image', item.id, item.x!, item.y!, item.width!, item.height!), strokeColor: 'transparent', fileId, status: 'saved', scale: [1, 1], crop: null, link: item.link ?? null, angle, opacity: item.opacity ?? 100 });
      if (item.text?.trim()) board.caption(element, item.text, item.fontSize);
      continue;
    }
    const note = item.type === 'note';
    const colors = { backgroundColor: paint(item.color, note ? NOTE : 'transparent'), strokeColor: paint(item.stroke, note ? 'transparent' : INK) };
    if (item.strokes) {
      const groupIds = item.strokes.length > 1 ? [randomUUID()] : [];
      item.strokes.forEach((stroke, index) => board.add({
        ...strokeElement(item.type === 'draw', index ? randomUUID() : item.id, stroke), ...look(item), ...colors, ...(stroke.closed ? {} : { backgroundColor: 'transparent' }), groupIds, link: item.link ?? null,
        customData: index ? { knotePart: item.id } : { knoteDrawn: item.type, ...(angle ? { knoteAngle: angle } : {}) },
      }));
      continue;
    }
    const figure = isFigure(item.type) ? item.type : null;
    const box = { x: item.x!, y: item.y!, width: item.width!, height: item.height! };
    const groupIds = figure ? [randomUUID()] : [];
    // The editor cannot put text or arrows on a drawn outline. A box nobody sees, on top of it, holds them.
    if (figure) for (const { points, closed } of figureStrokes(figure, box)) {
      const line = strokeElement(false, randomUUID(), { closed, points: points.map((point) => turn(point, [box.x + box.width / 2, box.y + box.height / 2], angle)) });
      board.add({ ...line, ...look(item), ...colors, ...(closed ? {} : { backgroundColor: 'transparent' }), groupIds, customData: { knotePart: item.id } });
    }
    const element = board.add({
      ...base(note || figure ? 'rectangle' : item.type, item.id, box.x, box.y, box.width, box.height), ...look(item), ...colors, angle, groupIds,
      roundness: item.type === 'ellipse' || item.sharp || figure ? null : { type: item.type === 'diamond' ? 2 : 3 }, link: item.link ?? null,
      ...(note ? { customData: { knoteNote: true } } : {}), ...(figure ? { customData: { knoteShape: figure }, backgroundColor: 'transparent', strokeColor: 'transparent' } : {}),
    });
    if (item.text) {
      const label = write(item, randomUUID(), item.text, size, 0, 0, item.id);
      label.groupIds = [...groupIds];
      board.bind(element, label.id, 'text');
      board.placeLabel(element);
    }
  }
  for (const item of items) if (linear(item) && !free(item)) join(item);
  for (const { id, group } of items) if (group) board.join(group, board.shape(id));
  order(scene);
  return items.map((item) => item.id);
}

/** A change to a drawing with a name is a change to each of its shapes. */
function spreadChange(board: Board, change: ShapeChange): ShapeChange[] {
  const members = board.byId.has(change.id) ? [] : board.group(change.id);
  if (!members.length) return [change];
  const { id, x, y, width, height, text, fontSize, angle, ...style } = change;
  if (text !== undefined || fontSize !== undefined || angle !== undefined) throw new ToolError(`«${id}» es un grupo: el texto, su tamaño y el giro se cambian en cada figura.`);
  if (x === undefined && y === undefined && width === undefined && height === undefined) return members.map((member) => ({ id: member.id, ...style }));
  const frames = members.map((member) => board.frame(member));
  const from = boundsOf(frames.flatMap((box): Point[] => [[box.x, box.y], [box.x + box.width, box.y + box.height]]));
  const scaleX = width !== undefined && from.width ? width / from.width : height !== undefined && from.height ? height / from.height : 1;
  const scaleY = height !== undefined && from.height ? height / from.height : scaleX;
  const resized = scaleX !== 1 || scaleY !== 1;
  return members.map((member, index) => {
    // Arrows follow the shapes they join.
    if (member.points?.length && !loose(member)) return { id: member.id, ...style };
    const box = frames[index];
    const written = member.type === 'text' ? member : board.label(member);
    return {
      id: member.id, ...style, x: (x ?? from.x) + (box.x - from.x) * scaleX, y: (y ?? from.y) + (box.y - from.y) * scaleY,
      ...(resized && member.type !== 'text' ? { width: Math.max(1, box.width * scaleX), height: Math.max(1, box.height * scaleY) } : {}),
      ...(resized && written ? { fontSize: Math.max(4, round((written.fontSize ?? 20) * Math.min(scaleX, scaleY))) } : {}),
    };
  });
}

export function changeShapes(scene: Scene, changes: ShapeChange[]): void {
  const board = new Board(scene);
  for (const change of changes.flatMap((item) => spreadChange(board, item))) {
    const element = board.shape(change.id);
    const before = board.frame(element);
    const parts = board.parts(element);
    const angle = change.angle === undefined ? undefined : radians(change.angle);
    if (element.points?.length) {
      const sized = change.width !== undefined || change.height !== undefined;
      if (!loose(element) && (sized || angle !== undefined)) throw new ToolError('El tamaño de una flecha depende de lo que une: mueve las figuras o vuelve a dibujarla.');
      if (loose(element)) {
        const turned = angle === undefined ? 0 : angle - (Number(element.customData?.knoteAngle) || 0);
        const after = { x: change.x ?? before.x, y: change.y ?? before.y, width: change.width ?? before.width, height: change.height ?? before.height };
        board.stretch([element, ...parts], before, after, 0, turned);
        if (angle !== undefined) element.customData = { ...element.customData, knoteAngle: angle };
      } else Object.assign(element, { x: round(element.x + (change.x ?? before.x) - before.x), y: round(element.y + (change.y ?? before.y) - before.y) });
    } else {
      const turned = Number(element.angle) || 0;
      Object.assign(element, { x: round(change.x ?? element.x), y: round(change.y ?? element.y), ...(angle === undefined ? {} : { angle }) });
      if (element.type === 'image') {
        if (change.width !== undefined || change.height !== undefined) { const size = pictureSize(element, change.width, change.height); Object.assign(element, { width: round(size.width), height: round(size.height) }); }
      } else {
        if (change.width !== undefined) element.width = round(change.width);
        if (change.height !== undefined) element.height = round(change.height);
      }
      if (parts.length) board.stretch(parts, before, board.frame(element), turned, Number(element.angle) || 0);
    }
    // The box that holds a figure stays invisible.
    const painted = element.customData?.knoteShape ? parts : [element, ...parts];
    for (const piece of painted) {
      if (change.color !== undefined && (!piece.points || isClosed(piece))) piece.backgroundColor = paint(change.color, 'transparent');
      if (change.stroke !== undefined) piece.strokeColor = paint(change.stroke, INK);
      Object.assign(piece, look(change));
      if (piece !== element) touch(piece);
    }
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
    const written = element.type === 'text' ? element : board.label(element);
    if (written) {
      if (change.textColor) written.strokeColor = change.textColor;
      if (change.opacity !== undefined) written.opacity = change.opacity;
      if (change.textColor || change.opacity !== undefined) touch(written);
    }
    board.placeLabel(element);
    touch(element);
    board.follow(element);
    if (change.layer) {
      const moved = new Set(board.pieces(element));
      const rest = scene.elements.filter((item) => !moved.has(item));
      const pieces = scene.elements.filter((item) => moved.has(item));
      scene.elements = change.layer === 'front' ? [...rest, ...pieces] : [...pieces, ...rest];
      restack(scene);
    }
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
    for (const part of board.parts(shape)) gone.add(part.id);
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
  const board = new Board(scene);
  drop(board, [...new Set(ids.flatMap((id) => { const members = board.byId.has(id) ? [] : board.group(id); return members.length ? members.map((member) => member.id) : [id]; }))]);
  const used = new Set(scene.elements.map((element) => element.fileId).filter(Boolean));
  if (scene.files) scene.files = Object.fromEntries(Object.entries(scene.files).filter(([id]) => used.has(id)));
}

/** Writes down again which element is over which, after moving one of them. */
function restack({ elements }: Scene): void {
  generateNKeysBetween(null, null, elements.length).forEach((key, at) => {
    if (elements[at].index === key) return;
    elements[at].index = key;
    touch(elements[at]);
  });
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

/** The elements behind some ids or names of groups, with their parts and texts. */
export function elementsNamed(scene: Scene, names: readonly string[]): BoardElement[] {
  const board = new Board(scene);
  return names.flatMap((name) => { const members = board.byId.has(name) ? [] : board.group(name); return (members.length ? members : [board.shape(name)]).flatMap((shape) => board.pieces(shape)); });
}

/** What is on a board, in the same words used to draw on it. */
export function describeScene(scene: Scene): Record<string, unknown>[] {
  const board = new Board(scene);
  const captions = new Set(scene.elements.filter((element) => element.type === 'image' && !element.isDeleted).map((element) => board.label(element)?.id));
  return scene.elements.filter((element) => !element.isDeleted && !captions.has(element.id) && !(element.customData?.knotePart && board.byId.has(String(element.customData.knotePart))) && !(element.type === 'text' && element.containerId && board.byId.has(element.containerId))).map((element) => {
    const source = element.type === 'image' ? (scene.files?.[String(element.fileId)] as { dataURL?: string } | undefined)?.dataURL : undefined;
    const label = board.label(element);
    const value = element.type === 'text' ? element.originalText ?? element.text : label && (label.originalText ?? label.text);
    const box = board.frame(element);
    const [outline] = element.customData?.knoteShape ? board.parts(element) : [];
    const painted = outline ?? element;
    const angle = Math.round((Number(element.customData?.knoteAngle ?? element.angle) || 0) * 180 / Math.PI);
    return {
      id: element.id, type: element.customData?.knoteNote ? 'note' : element.customData?.knoteDrawn ?? (element.type === 'freedraw' ? 'draw' : kindOf(element)), x: round(box.x), y: round(box.y), width: round(box.width), height: round(box.height),
      ...(element.customData?.knoteGroup ? { group: element.customData.knoteGroup } : {}), ...(angle ? { angle } : {}),
      ...(value ? { text: value } : {}), ...(source?.startsWith('knote-asset:') ? { image: source } : {}),
      ...(painted.backgroundColor && painted.backgroundColor !== 'transparent' ? { color: painted.backgroundColor } : {}),
      ...(painted.strokeColor && ![INK, 'transparent'].includes(painted.strokeColor) ? { stroke: painted.strokeColor } : {}),
      ...(element.startBinding ? { from: element.startBinding.elementId } : {}), ...(element.endBinding ? { to: element.endBinding.elementId } : {}),
    };
  });
}
export function sceneText(content: string): string {
  try { return readScene(content).elements.filter((element) => !element.isDeleted && element.type === 'text').map((element) => element.originalText ?? element.text ?? '').join('\n'); }
  catch { return ''; }
}
