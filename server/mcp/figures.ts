import { ToolError } from './errors.js';

export type Point = [number, number];
/** One line of a drawing. Closed ones can be filled. */
export interface Stroke { points: Point[]; closed: boolean }
export interface Box { x: number; y: number; width: number; height: number }

const MAX_POINTS = 6_000;

const regular = (corners: number, inner = 1, turn = -90): string => {
  const steps = inner === 1 ? corners : corners * 2;
  const points = Array.from({ length: steps }, (_, index): Point => {
    const angle = (turn + (index * 360) / steps) * Math.PI / 180;
    const reach = index % 2 && inner !== 1 ? inner : 1;
    return [Math.cos(angle) * reach, Math.sin(angle) * reach];
  });
  const box = boundsOf(points);
  return 'M' + points.map(([x, y]) => `${((x - box.x) / box.width) * 100} ${((y - box.y) / box.height) * 100}`).join(' L') + 'Z';
};

/**
 * Figures the editor does not have, drawn inside a square of 100. The first line is the outline.
 * `room` is how much of the figure its text can use, and `size` what it measures when nobody says.
 */
export const FIGURES = {
  triangle: { d: 'M50 0 L100 100 L0 100Z', room: 0.42, size: [150, 130] },
  pentagon: { d: regular(5), room: 0.65, size: [140, 130] },
  hexagon: { d: 'M25 0 L75 0 L100 50 L75 100 L25 100 L0 50Z', room: 0.7, size: [160, 120] },
  octagon: { d: regular(8, 1, -112.5), room: 0.8, size: [130, 130] },
  star: { d: regular(5, 0.45), room: 0.4, size: [140, 135] },
  burst: { d: regular(12, 0.78), room: 0.6, size: [150, 150] },
  heart: { d: 'M50 100 C20 76 0 56 0 28 C0 10 13 0 27 0 C38 0 46 7 50 17 C54 7 62 0 73 0 C87 0 100 10 100 28 C100 56 80 76 50 100Z', room: 0.6, size: [130, 120] },
  cloud: { d: 'M24 100 C8 100 0 88 0 74 C0 60 9 50 20 48 C18 26 30 10 46 10 C56 10 64 16 69 26 C84 22 95 36 92 54 C98 58 100 66 100 75 C100 90 91 100 78 100Z', room: 0.68, size: [190, 120] },
  parallelogram: { d: 'M20 0 L100 0 L80 100 L0 100Z', room: 0.68, size: [180, 80] },
  trapezoid: { d: 'M20 0 L80 0 L100 100 L0 100Z', room: 0.65, size: [180, 80] },
  cylinder: { d: 'M0 12 A50 12 0 0 1 100 12 L100 88 A50 12 0 0 1 0 88Z M0 12 A50 12 0 0 0 100 12', room: 0.72, size: [130, 130] },
  document: { d: 'M0 0 L100 0 L100 88 C75 70 60 78 50 86 C38 96 22 108 0 92Z', room: 0.75, size: [150, 110] },
  speech: { d: 'M10 0 L90 0 Q100 0 100 12 L100 88 Q100 100 90 100 L40 100 L18 126 L22 100 L10 100 Q0 100 0 88 L0 12 Q0 0 10 0Z', room: 0.9, size: [180, 90] },
  cross: { d: 'M33 0 L67 0 L67 33 L100 33 L100 67 L67 67 L67 100 L33 100 L33 67 L0 67 L0 33 L33 33Z', room: 0.6, size: [110, 110] },
  check: { d: 'M0 55 L16 38 L38 62 L84 0 L100 14 L40 100Z', room: 0.4, size: [100, 85] },
  lightning: { d: 'M60 0 L0 58 L42 58 L25 100 L100 38 L55 38Z', room: 0.4, size: [90, 130] },
  moon: { d: 'M100 4.2 A71.43 50 0 1 0 100 95.8 A100 50 0 0 1 100 4.2Z', room: 0.4, size: [110, 130] },
  drop: { d: 'M50 0 C62 24 100 44 100 68 C100 87 78 100 50 100 C22 100 0 87 0 68 C0 44 38 24 50 0Z', room: 0.55, size: [100, 130] },
  arrow_right: { d: 'M0 25 L62 25 L62 0 L100 50 L62 100 L62 75 L0 75Z', room: 0.5, size: [190, 110] },
  arrow_left: { d: 'M100 25 L38 25 L38 0 L0 50 L38 100 L38 75 L100 75Z', room: 0.5, size: [190, 110] },
  arrow_up: { d: 'M25 100 L25 38 L0 38 L50 0 L100 38 L75 38 L75 100Z', room: 0.45, size: [110, 170] },
  arrow_down: { d: 'M25 0 L25 62 L0 62 L50 100 L100 62 L75 62 L75 0Z', room: 0.45, size: [110, 170] },
} satisfies Record<string, { d: string; room: number; size: Point }>;
export type FigureName = keyof typeof FIGURES;
export const FIGURE_NAMES = Object.keys(FIGURES) as [FigureName, ...FigureName[]];
export const isFigure = (type: unknown): type is FigureName => typeof type === 'string' && Object.hasOwn(FIGURES, type);

export function boundsOf(points: readonly Point[]): Box {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) { left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y); }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
export function turn([x, y]: Point, [centerX, centerY]: Point, angle: number): Point {
  if (!angle) return [x, y];
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return [centerX + (x - centerX) * cos - (y - centerY) * sin, centerY + (x - centerX) * sin + (y - centerY) * cos];
}
/** Takes what is in one box to another, stretching it. */
export function fit(points: readonly Point[], from: Box, to: Box): Point[] {
  const [scaleX, scaleY] = [from.width ? to.width / from.width : 1, from.height ? to.height / from.height : 1];
  return points.map(([x, y]) => [to.x + (x - from.x) * scaleX, to.y + (y - from.y) * scaleY]);
}
const same = (left: Point, right: Point) => Math.hypot(left[0] - right[0], left[1] - right[1]) < 1e-6;

/** A soft line through every point (Catmull-Rom). */
export function smooth(points: readonly Point[], closed = false): Point[] {
  const list = points.filter((point, index) => !index || !same(point, points[index - 1]));
  if (closed && list.length > 1 && same(list[0], list.at(-1)!)) list.pop();
  if (list.length < 3) return closed && list.length ? [...list, list[0]] : list;
  const at = (index: number) => (closed ? list[(index + list.length) % list.length] : list[Math.max(0, Math.min(list.length - 1, index))]);
  const steps = Math.max(2, Math.min(10, Math.floor(2_000 / list.length)));
  const result: Point[] = [list[0]];
  for (let index = 0; index < (closed ? list.length : list.length - 1); index += 1) {
    const [before, start, end, after] = [at(index - 1), at(index), at(index + 1), at(index + 2)];
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      const mix = (axis: 0 | 1) => 0.5 * (2 * start[axis] + (end[axis] - before[axis]) * t + (2 * before[axis] - 5 * start[axis] + 4 * end[axis] - after[axis]) * t ** 2 + (3 * start[axis] - before[axis] - 3 * end[axis] + after[axis]) * t ** 3);
      result.push([mix(0), mix(1)]);
    }
  }
  return result;
}

const ARGUMENTS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** The numbers of a command. In arcs, the two flags may be stuck to what follows. */
function readNumbers(source: string, command: string): number[] {
  const numbers: number[] = [];
  let rest = source;
  while ((rest = rest.replace(/^[\s,]+/, ''))) {
    const flag = command === 'A' && [3, 4].includes(numbers.length % 7);
    const match = (flag ? /^[01]/ : /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i).exec(rest);
    if (!match) throw new ToolError(`El trazado «d» tiene algo que no se entiende: «${rest.slice(0, 20)}».`);
    numbers.push(Number(match[0]));
    rest = rest.slice(match[0].length);
  }
  return numbers;
}

function arc([x1, y1]: Point, rx: number, ry: number, rotation: number, large: number, sweep: number, [x2, y2]: Point): Point[] {
  let [radiusX, radiusY] = [Math.abs(rx), Math.abs(ry)];
  if (!radiusX || !radiusY || same([x1, y1], [x2, y2])) return [[x2, y2]];
  const phi = rotation * Math.PI / 180;
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
  const [dx, dy] = [(x1 - x2) / 2, (y1 - y2) / 2];
  const [px, py] = [cos * dx + sin * dy, -sin * dx + cos * dy];
  const excess = (px / radiusX) ** 2 + (py / radiusY) ** 2;
  if (excess > 1) { radiusX *= Math.sqrt(excess); radiusY *= Math.sqrt(excess); }
  const below = (radiusX * py) ** 2 + (radiusY * px) ** 2;
  const factor = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, ((radiusX * radiusY) ** 2 - below) / below));
  const [cxp, cyp] = [factor * radiusX * py / radiusY, -factor * radiusY * px / radiusX];
  const [cx, cy] = [cos * cxp - sin * cyp + (x1 + x2) / 2, sin * cxp + cos * cyp + (y1 + y2) / 2];
  const start = Math.atan2((py - cyp) / radiusY, (px - cxp) / radiusX);
  let sweepAngle = Math.atan2((-py - cyp) / radiusY, (-px - cxp) / radiusX) - start;
  if (sweep && sweepAngle < 0) sweepAngle += 2 * Math.PI;
  if (!sweep && sweepAngle > 0) sweepAngle -= 2 * Math.PI;
  const steps = Math.max(2, Math.ceil(Math.abs(sweepAngle) / (Math.PI / 20)));
  return Array.from({ length: steps }, (_, index): Point => {
    if (index === steps - 1) return [x2, y2];
    const angle = start + sweepAngle * (index + 1) / steps;
    const [x, y] = [radiusX * Math.cos(angle), radiusY * Math.sin(angle)];
    return [cos * x - sin * y + cx, sin * x + cos * y + cy];
  });
}
function bezier(start: Point, controls: readonly Point[], steps: number): Point[] {
  return Array.from({ length: steps }, (_, index) => {
    const t = (index + 1) / steps;
    let points: Point[] = [start, ...controls];
    while (points.length > 1) points = points.slice(1).map(([x, y], at): Point => [points[at][0] + (x - points[at][0]) * t, points[at][1] + (y - points[at][1]) * t]);
    return points[0];
  });
}

/** An SVG path as lines of points: everything `d` can have. */
export function readPath(d: string): Stroke[] {
  const strokes: Stroke[] = [];
  let line: Point[] = [];
  let [current, first]: Point[] = [[0, 0], [0, 0]];
  let [lastCubic, lastQuadratic]: (Point | null)[] = [null, null];
  let total = 0;
  const finish = (closed: boolean) => {
    if (line.length > 1) strokes.push({ points: line, closed: closed || (line.length > 3 && same(line[0], line.at(-1)!)) });
    line = [];
  };
  const add = (points: Point[]) => {
    if (!line.length) line = [current];
    line.push(...points);
    total += points.length;
    if (total > MAX_POINTS) throw new ToolError('El trazado es demasiado largo. Repártelo en varios elementos path.');
    current = points.at(-1)!;
  };
  const unknown = /[^\sMLHVCSQTAZe\d.,+-]/i.exec(d);
  if (unknown) throw new ToolError(`El trazado «d» tiene algo que no se entiende: «${unknown[0]}». Usa la sintaxis de los path de SVG.`);
  const commands = [...d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)];
  if (!commands.length || !/^\s*M/i.test(d)) throw new ToolError('El trazado «d» debe empezar por M, como en los path de SVG: «M0 0 L100 0 L50 80 Z».');
  for (const [, letter, source] of commands) {
    const command = letter.toUpperCase();
    const relative = letter !== command;
    const size = ARGUMENTS[command];
    const numbers = readNumbers(source, command);
    if (command === 'Z') {
      if (numbers.length) throw new ToolError('En el trazado «d», Z no lleva números.');
      if (line.length) { if (!same(current, first)) line.push(first); finish(true); }
      current = first;
      [lastCubic, lastQuadratic] = [null, null];
      continue;
    }
    if (!numbers.length || numbers.length % size) throw new ToolError(`En el trazado «d», ${letter} necesita grupos de ${size} ${size === 1 ? 'número' : 'números'} y tiene ${numbers.length}.`);
    for (let at = 0; at < numbers.length; at += size) {
      const values = numbers.slice(at, at + size);
      const point = (index: number): Point => [values[index] + (relative ? current[0] : 0), values[index + 1] + (relative ? current[1] : 0)];
      const mirror = (control: Point | null): Point => (control ? [2 * current[0] - control[0], 2 * current[1] - control[1]] : current);
      let [cubic, quadratic]: (Point | null)[] = [null, null];
      if (command === 'M' && !at) { finish(false); current = point(0); first = current; }
      else if (command === 'M' || command === 'L') add([point(0)]);
      else if (command === 'H') add([[values[0] + (relative ? current[0] : 0), current[1]]]);
      else if (command === 'V') add([[current[0], values[0] + (relative ? current[1] : 0)]]);
      else if (command === 'C') { cubic = point(2); add(bezier(current, [point(0), cubic, point(4)], 14)); }
      else if (command === 'S') { const from = mirror(lastCubic); cubic = point(0); add(bezier(current, [from, cubic, point(2)], 14)); }
      else if (command === 'Q') { quadratic = point(0); add(bezier(current, [quadratic, point(2)], 10)); }
      else if (command === 'T') { quadratic = mirror(lastQuadratic); add(bezier(current, [quadratic, point(0)], 10)); }
      else add(arc(current, values[0], values[1], values[2], values[3], values[4], point(5)));
      [lastCubic, lastQuadratic] = [cubic, quadratic];
    }
  }
  finish(false);
  if (!strokes.length) throw new ToolError('El trazado «d» no dibuja nada.');
  return strokes;
}

const outlines = new Map<FigureName, Stroke[]>();
/** A figure inside a box. Some have parts that stick out of it, such as the tail of a speech bubble. */
export function figureStrokes(name: FigureName, box: Box): Stroke[] {
  if (!outlines.has(name)) outlines.set(name, readPath(FIGURES[name].d));
  return outlines.get(name)!.map(({ points, closed }) => ({ closed, points: fit(points, { x: 0, y: 0, width: 100, height: 100 }, box) }));
}
/** How far along the way from the middle to a point the outline is crossed for the last time. */
export function reachOf(outline: readonly Point[], [x, y]: Point, [toX, toY]: Point): number | null {
  const [dx, dy] = [toX - x, toY - y];
  let reach: number | null = null;
  for (let index = 1; index < outline.length; index += 1) {
    const [[ax, ay], [bx, by]] = [outline[index - 1], outline[index]];
    const [ex, ey] = [bx - ax, by - ay];
    const cross = dx * ey - dy * ex;
    if (Math.abs(cross) < 1e-9) continue;
    const along = ((ax - x) * ey - (ay - y) * ex) / cross;
    const across = ((ax - x) * dy - (ay - y) * dx) / cross;
    if (along > 0 && across >= -1e-9 && across <= 1 + 1e-9) reach = Math.max(reach ?? 0, along);
  }
  return reach;
}
