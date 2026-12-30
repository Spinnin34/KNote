import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { getStroke } from 'perfect-freehand';
import type { Drawable, Options } from 'roughjs/bin/core';
import { RoughGenerator } from 'roughjs/bin/generator.js';
import type { BoardElement, Scene } from './board.js';
import { ToolError } from './errors.js';
import { boundsOf, turn, type Box, type Point } from './figures.js';

/**
 * Whiteboards as a picture, for agents to see what they have drawn. There is no browser here,
 * so the shapes are worked out as Excalidraw does, with its same libraries and measures.
 */
const FONT_FILES = ['Excalifont', 'ComicShanns', 'Lilita', 'Virgil', 'Cascadia', 'Liberation'];
/** By the number the editor gives them. Nunito cannot be read by the renderer. */
const FONTS: Record<number, { family: string; em: number; up: number; down: number }> = {
  1: { family: 'Virgil', em: 1000, up: 886, down: -374 }, 3: { family: 'Cascadia Code', em: 2048, up: 1900, down: -480 }, 5: { family: 'Excalifont', em: 1000, up: 886, down: -374 },
  6: { family: 'Liberation Sans', em: 1000, up: 1011, down: -353 }, 7: { family: 'Lilita One', em: 1000, up: 923, down: -220 }, 8: { family: 'Comic Shanns Regular', em: 1000, up: 750, down: -250 }, 9: { family: 'Liberation Sans', em: 2048, up: 1854, down: -434 },
};
const MAX_ELEMENTS = 5_000;
const PADDING = 24;
const generator = new RoughGenerator();
const HEAD_SIZE: Record<string, number> = { arrow: 25, diamond: 12, diamond_outline: 12, crowfoot_many: 20, crowfoot_one: 20, crowfoot_one_or_many: 20 };
const HEAD_ANGLE: Record<string, number> = { bar: 90, arrow: 20 };

const number = (value: number) => String(Math.round(value * 100) / 100);
const escape = (value: string) => value.replace(/\p{Cc}/gu, ' ').replace(/[&<>"]/g, (letter) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[letter]!);
/** Colours come from the drawing, which may have been written by anyone. */
const paint = (value: unknown) => (typeof value === 'string' && /^(#[\da-f]{3,8}|[a-z]+|rgba?\([\d.,%\s]+\))$/i.test(value) ? value : 'transparent');
const visible = (color: string) => color !== 'transparent' && !/^#(?:[\da-f]{6}00|[\da-f]{3}0)$/i.test(color);
const isLoop = (points: readonly Point[]) => points.length >= 3 && Math.hypot(points[0][0] - points.at(-1)![0], points[0][1] - points.at(-1)![1]) <= 8;

function options(element: BoardElement, continuous = false): Options {
  const { strokeWidth: width, strokeStyle, roughness, fillStyle, seed } = element as BoardElement & { strokeWidth: number; strokeStyle: string; roughness: number; fillStyle: string; seed: number };
  const [small, big] = [Math.min(element.width, element.height), Math.max(element.width, element.height)];
  const steady = (small >= 20 && big >= 50) || (small >= 15 && Boolean(element.roundness)) || (Boolean(element.points) && big >= 50);
  const fill = paint(element.backgroundColor);
  const filled = element.type === 'arrow' ? false : element.points ? isLoop(element.points) : true;
  const stroke = paint(element.strokeColor);
  return {
    seed, stroke: visible(stroke) ? stroke : 'none', roughness: steady ? roughness : Math.min(roughness / (big < 10 ? 3 : 2), 2.5), preserveVertices: continuous || roughness < 2,
    ...(strokeStyle === 'dashed' ? { strokeLineDash: [8, 8 + width] } : strokeStyle === 'dotted' ? { strokeLineDash: [1.5, 6 + width] } : {}),
    disableMultiStroke: strokeStyle !== 'solid', strokeWidth: strokeStyle === 'solid' ? width : width + 0.5, fillWeight: width / 2, hachureGap: width * 4,
    ...(filled && visible(fill) ? { fill, fillStyle } : {}), ...(element.type === 'ellipse' ? { curveFitting: 1 } : {}),
  };
}
function radius(size: number, element: BoardElement): number {
  const { type, value } = (element.roundness ?? {}) as { type?: number; value?: number };
  return type === 1 || type === 2 ? size * 0.25 : type === 3 ? Math.min(size * 0.25, value ?? 32) : 0;
}

/** The end of an arrow, along the last stretch of its curve. */
function headShapes(element: BoardElement, line: Drawable, atStart: boolean, head: string, style: Options, background: string): Drawable[] {
  const ops = line.sets.find((set) => set.type === 'path')?.ops ?? [];
  const points = element.points!;
  const index = atStart ? 1 : ops.length - 1;
  const [data, previous] = [ops[index]?.data, ops[index - 1]?.data];
  if (data?.length !== 6 || !previous) return [];
  const [p0, p1, p2, p3]: Point[] = [previous.slice(-2) as Point, [data[0], data[1]], [data[2], data[3]], [data[4], data[5]]];
  const near = (axis: 0 | 1) => 0.343 * p3[axis] + 0.441 * p2[axis] + 0.189 * p1[axis] + 0.027 * p0[axis];
  const tip = atStart ? p0 : p3;
  const [dx, dy] = [tip[0] - near(0), tip[1] - near(1)];
  const distance = Math.hypot(dx, dy);
  if (!distance) return [];
  const [end, before] = atStart ? [points[0], points[1]] : [points.at(-1)!, points.at(-2)!];
  const size = Math.min(HEAD_SIZE[head] ?? 15, Math.hypot(end[0] - before[0], end[1] - before[1]) * (head.startsWith('diamond') ? 0.25 : 0.5));
  const base: Point = [tip[0] - (dx / distance) * size, tip[1] - (dy / distance) * size];
  const angle = (HEAD_ANGLE[head] ?? 25) * Math.PI / 180;
  const plain = { ...style, strokeLineDash: undefined };
  const solid = { ...plain, fillStyle: 'solid', fill: head.endsWith('_outline') ? background : style.stroke, roughness: Math.min(1, style.roughness ?? 0) };
  if (head === 'dot' || head.startsWith('circle')) return [generator.circle(tip[0], tip[1], size + Number(element.strokeWidth) - 2, solid)];
  const sides = (from: Point, around: Point) => [turn(from, around, -angle), turn(from, around, angle)];
  const [left, right] = sides(base, tip);
  if (head.startsWith('triangle')) return [generator.polygon([tip, left, right, tip], solid)];
  if (head.startsWith('diamond')) return [generator.polygon([tip, left, [tip[0] - (dx / distance) * size * 2, tip[1] - (dy / distance) * size * 2], right, tip], solid)];
  const lines = { ...plain, roughness: Math.min(1, style.roughness ?? 0), ...(element.strokeStyle === 'dotted' ? { strokeLineDash: [1.5, 4 + Number(element.strokeWidth)] } : {}) };
  const line2 = (from: Point, to: Point) => generator.line(from[0], from[1], to[0], to[1], lines);
  if (head === 'crowfoot_one') return [line2(left, right)];
  if (head.startsWith('crowfoot')) return [...sides(tip, base).map((side) => line2(side, base)), ...(head === 'crowfoot_one_or_many' ? [line2(left, right)] : [])];
  return [line2(left, tip), line2(right, tip)];
}

function shapesOf(element: BoardElement, background: string): Drawable[] {
  const { width: w, height: h } = element;
  if (element.type === 'ellipse') return [generator.ellipse(w / 2, h / 2, w, h, options(element))];
  if (element.type === 'diamond') {
    const [middle, side] = [Math.floor(w / 2) + 1, Math.floor(h / 2) + 1];
    if (!element.roundness) return [generator.polygon([[middle, 0], [w, side], [middle, h], [0, side]], options(element))];
    const [a, b] = [radius(middle, element), radius(side, element)];
    return [generator.path(`M ${middle + a} ${b} L ${w - a} ${side - b} C ${w} ${side}, ${w} ${side}, ${w - a} ${side + b} L ${middle + a} ${h - b} C ${middle} ${h}, ${middle} ${h}, ${middle - a} ${h - b} L ${a} ${side + b} C 0 ${side}, 0 ${side}, ${a} ${side - b} L ${middle - a} ${b} C ${middle} 0, ${middle} 0, ${middle + a} ${b}`, options(element, true))];
  }
  if (element.type === 'line' || element.type === 'arrow') {
    const points = element.points ?? [];
    if (points.length < 2) return [];
    const style = options(element);
    const line = element.roundness && !element.elbowed ? generator.curve(points, style) : style.fill ? generator.polygon(points, style) : generator.linearPath(points, style);
    if (element.type === 'line') return [line];
    // The ends of straight sections are worked out as if they were a curve.
    const guide = element.elbowed || !element.roundness ? null : line;
    const along = (from: Point, to: Point) => generator.curve([from, to], { ...style, roughness: 0 });
    const heads = ([[true, element.startArrowhead], [false, element.endArrowhead === undefined ? 'arrow' : element.endArrowhead]] as const).flatMap(([atStart, head]) => (typeof head === 'string'
      ? headShapes(element, guide ?? (atStart ? along(points[0], points[1]) : along(points.at(-2)!, points.at(-1)!)), atStart, head, style, background) : []));
    return [line, ...heads];
  }
  const r = radius(Math.min(w, h), element);
  if (!r) return [generator.rectangle(0, 0, w, h, options(element))];
  return [generator.path(`M ${r} 0 L ${w - r} 0 Q ${w} 0, ${w} ${r} L ${w} ${h - r} Q ${w} ${h}, ${w - r} ${h} L ${r} ${h} Q 0 ${h}, 0 ${h - r} L 0 ${r} Q 0 0, ${r} 0`, options(element, true))];
}
function drawableSvg(shape: Drawable): string {
  return shape.sets.map((set) => {
    const { stroke, strokeWidth, fill, fillWeight, strokeLineDash } = shape.options;
    const d = generator.opsToPath(set, 2);
    if (set.type === 'fillPath') return `<path d="${d}" fill="${fill}" fill-rule="evenodd"/>`;
    if (set.type === 'fillSketch') return `<path d="${d}" fill="none" stroke="${fill}" stroke-width="${number(fillWeight)}"/>`;
    return stroke === 'none' ? '' : `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${number(strokeWidth)}"${strokeLineDash?.length ? ` stroke-dasharray="${strokeLineDash.map(number).join(' ')}"` : ''}/>`;
  }).join('');
}
function strokeSvg(element: BoardElement): string {
  const points = element.points ?? [];
  const pressures = element.pressures as number[] | undefined;
  const simulatePressure = element.simulatePressure !== false;
  const outline = getStroke(simulatePressure ? points : points.map(([x, y], index) => [x, y, pressures?.[index] ?? 0.5]), {
    simulatePressure, size: Number(element.strokeWidth) * 4.25, thinning: 0.6, smoothing: 0.5, streamline: 0.5, easing: (t) => Math.sin(t * Math.PI / 2), last: Boolean(element.lastCommittedPoint),
  }) as Point[];
  const fill = isLoop(points) && visible(paint(element.backgroundColor)) ? drawableSvg(generator.curve(points, { ...options(element), stroke: 'none' })) : '';
  if (!outline.length) return fill;
  const middle = ([ax, ay]: Point, [bx, by]: Point) => `${number((ax + bx) / 2)} ${number((ay + by) / 2)}`;
  const d = outline.map((point, index) => `${number(point[0])} ${number(point[1])} ${middle(point, outline[(index + 1) % outline.length])}`).join(' ');
  return `${fill}<path d="M${number(outline[0][0])} ${number(outline[0][1])} Q${d} Z" fill="${paint(element.strokeColor)}"/>`;
}
function textSvg(element: BoardElement): string {
  const size = element.fontSize ?? 20;
  const font = FONTS[Number(element.fontFamily)] ?? FONTS[5];
  const height = size * Number(element.lineHeight ?? 1.25);
  const baseline = (size * (font.up + font.down)) / font.em / 2 + height / 2;
  const [x, anchor] = element.textAlign === 'center' ? [element.width / 2, 'middle'] : element.textAlign === 'right' ? [element.width, 'end'] : [0, 'start'];
  return (element.text ?? '').split('\n').map((line, index) => `<text x="${number(x)}" y="${number(index * height + baseline)}" text-anchor="${anchor}" font-family="${font.family}" font-size="${number(size)}" fill="${paint(element.strokeColor)}" xml:space="preserve">${escape(line)}</text>`).join('');
}
function imageSvg(element: BoardElement, picture: string | undefined): string {
  const { width: w, height: h } = element;
  if (!picture) return `<rect width="${number(w)}" height="${number(h)}" fill="#e9ecef" stroke="#adb5bd"/><path d="M0 0L${number(w)} ${number(h)}M${number(w)} 0L0 ${number(h)}" stroke="#adb5bd"/>`;
  const [flipX, flipY] = (element.scale as Point | undefined) ?? [1, 1];
  const crop = element.crop as { x: number; y: number; width: number; height: number; naturalWidth: number; naturalHeight: number } | null | undefined;
  const inside = crop ? `<svg width="${number(w)}" height="${number(h)}" viewBox="${[crop.x, crop.y, crop.width, crop.height].map(number).join(' ')}" preserveAspectRatio="none"><image width="${number(crop.naturalWidth)}" height="${number(crop.naturalHeight)}" preserveAspectRatio="none" href="${picture}"/></svg>`
    : `<image width="${number(w)}" height="${number(h)}" preserveAspectRatio="none" href="${picture}"/>`;
  return flipX === 1 && flipY === 1 ? inside : `<g transform="translate(${flipX < 0 ? number(w) : 0} ${flipY < 0 ? number(h) : 0}) scale(${Number(flipX) < 0 ? -1 : 1} ${Number(flipY) < 0 ? -1 : 1})">${inside}</g>`;
}

/** The room an element takes, also when it is turned. */
export function roomOf(element: BoardElement): Box {
  const box = element.points?.length ? boundsOf(element.points.map(([x, y]): Point => [element.x + x, element.y + y])) : { x: element.x, y: element.y, width: element.width, height: element.height };
  const angle = Number(element.angle) || 0;
  if (!angle) return box;
  const middle: Point = [box.x + box.width / 2, box.y + box.height / 2];
  return boundsOf(([[box.x, box.y], [box.x + box.width, box.y], [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]] as Point[]).map((corner) => turn(corner, middle, angle)));
}
export function roomOfAll(elements: readonly BoardElement[]): Box {
  return boundsOf(elements.flatMap((element) => { const { x, y, width, height } = roomOf(element); return [[x, y], [x + width, y + height]] as Point[]; }));
}

export function sceneSvg(scene: Scene, view: Box, scale: number, pictures: ReadonlyMap<string, string> = new Map()): string {
  const background = visible(paint(scene.appState?.viewBackgroundColor)) ? paint(scene.appState?.viewBackgroundColor) : '#ffffff';
  const present = scene.elements.filter((element) => !element.isDeleted);
  const inView = present.filter((element) => {
    const room = roomOf(element);
    return room.x <= view.x + view.width + 40 && room.x + room.width >= view.x - 40 && room.y <= view.y + view.height + 40 && room.y + room.height >= view.y - 40;
  });
  if (inView.length > MAX_ELEMENTS) throw new ToolError(`Hay demasiados elementos para una sola imagen (${inView.length}). Mira la pizarra por partes con «area».`);
  const masks: string[] = [];
  const body = inView.map((element) => {
    const own = element.points?.length ? boundsOf(element.points) : { x: 0, y: 0, width: element.width, height: element.height };
    const angle = (Number(element.angle) || 0) * 180 / Math.PI;
    const place = `translate(${number(element.x)} ${number(element.y)})${angle ? ` rotate(${number(angle)} ${number(own.x + own.width / 2)} ${number(own.y + own.height / 2)})` : ''}`;
    const opacity = Number(element.opacity ?? 100);
    const content = element.type === 'text' ? textSvg(element) : element.type === 'image' ? imageSvg(element, pictures.get(String(element.fileId))) : element.type === 'freedraw' ? strokeSvg(element)
      : element.type.endsWith('frame') ? `<rect width="${number(element.width)}" height="${number(element.height)}" rx="8" fill="none" stroke="#bbb" stroke-width="2"/><text y="-8" font-family="Liberation Sans" font-size="14" fill="#999">${escape(String(element.name ?? 'Marco'))}</text>`
        : shapesOf(element, background).map(drawableSvg).join('');
    const drawn = `<g transform="${place}"${opacity < 100 ? ` opacity="${number(opacity / 100)}"` : ''} stroke-linecap="round" stroke-linejoin="round">${content}</g>`;
    // An arrow opens where its text goes.
    const label = element.type === 'arrow' && present.find((item) => item.type === 'text' && item.containerId === element.id);
    if (!label) return drawn;
    const mask = `m${masks.length}`;
    const area = `x="${number(view.x - 100)}" y="${number(view.y - 100)}" width="${number(view.width + 200)}" height="${number(view.height + 200)}"`;
    masks.push(`<mask id="${mask}" maskUnits="userSpaceOnUse" ${area}><rect ${area} fill="#fff"/><rect x="${number(label.x)}" y="${number(label.y)}" width="${number(label.width)}" height="${number(label.height)}" fill="#000"/></mask>`);
    return `<g mask="url(#${mask})">${drawn}</g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.max(1, Math.round(view.width * scale))}" height="${Math.max(1, Math.round(view.height * scale))}" viewBox="${[view.x, view.y, view.width, view.height].map(number).join(' ')}"><defs>${masks.join('')}</defs><rect x="${number(view.x)}" y="${number(view.y)}" width="${number(view.width)}" height="${number(view.height)}" fill="${background}"/>${body.join('')}</svg>`;
}

/** The renderer and the letters weigh a few megabytes: they are loaded the first time someone looks at a board. */
let engine: Promise<(svg: string) => Buffer> | undefined;
async function load() {
  const require = createRequire(import.meta.url);
  const folder = new URL('../../node_modules/@excalidraw/excalidraw/dist/prod/fonts/', import.meta.url);
  const fontBuffers = (await Promise.all(FONT_FILES.map(async (name) => {
    const files = (await readdir(new URL(`${name}/`, folder))).filter((file) => file.endsWith('.woff2'));
    // Each font comes in pieces by alphabet, and only the first is used by its name. The Latin one is the largest.
    return (await Promise.all(files.map(async (file) => new Uint8Array(await readFile(new URL(`${name}/${file}`, folder)))))).sort((left, right) => right.length - left.length);
  }))).flat();
  // Last, because it can only be done once.
  const { initWasm, Resvg } = await import('@resvg/resvg-wasm');
  await initWasm(await readFile(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
  return (svg: string) => {
    const renderer = new Resvg(svg, { font: { fontBuffers, defaultFontFamily: 'Excalifont', sansSerifFamily: 'Liberation Sans' } });
    try {
      const image = renderer.render();
      try { return Buffer.from(image.asPng()); } finally { image.free(); }
    } finally { renderer.free(); }
  };
}

const DETAIL = 2;
export interface Photo { png: Buffer; view: Box; scale: number }
/** `side` is the longest side of the picture, in pixels. */
export async function photograph(scene: Scene, area: Box, side: number, pictures?: ReadonlyMap<string, string>): Promise<Photo> {
  const view = { x: area.x - PADDING, y: area.y - PADDING, width: area.width + PADDING * 2, height: area.height + PADDING * 2 };
  const scale = Math.min(DETAIL, side / Math.max(view.width, view.height));
  const svg = sceneSvg(scene, view, scale, pictures);
  try {
    engine ??= load().catch((error: unknown) => { engine = undefined; throw error; });
    return { png: (await engine)(svg), view, scale };
  } catch (error) {
    console.error('[KNote MCP] Whiteboard picture failed', { errorType: error instanceof Error ? error.name : 'UnknownError' });
    throw new ToolError('No se pudo convertir la pizarra en imagen. Comprueba el dibujo con read_page, que da las posiciones y los tamaños.');
  }
}
