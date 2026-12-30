import { OPS, Util } from 'pdfjs-dist';
import type { PDFOperatorList } from 'pdfjs-dist/types/src/display/api';
import { columnHtml, columnLayout, escapeHtml, normalizeTableData, tableBlockHtml, TABLE_LIMITS, type EditorTableData } from '@/components/block-editor/content';

export interface PdfBox { left: number; top: number; right: number; bottom: number }
export interface PdfRun extends PdfBox {
  text: string;
  baseline: number;
  size: number;
  bold: boolean;
  italic: boolean;
  rtl: boolean;
  mono?: boolean;
  href?: string;
  /** Readable accent color; ordinary dark text has none. */
  color?: string;
}
export interface PdfFigure extends PdfBox { asset: string }
/** A tinted box behind some text. */
export interface PdfPanel extends PdfBox { color: string }
/** A box to tick. */
export interface PdfCheck extends PdfBox { done: boolean }
export interface PdfRule { horizontal: boolean; axis: number; from: number; to: number }
export interface PdfPageContent {
  width: number;
  height: number;
  runs: PdfRun[];
  figures: PdfFigure[];
  rules: PdfRule[];
  panels?: PdfPanel[];
  /** Asset with the whole page, for pages without selectable text. */
  scan?: string;
}

type Marker = { kind: 'bullet' | 'number' | 'letter'; value: number; length: number; textLeft: number; done?: boolean };
interface Line extends PdfBox { runs: PdfRun[]; baseline: number; size: number; rtl: boolean; text: string; bold: boolean; color?: string; marker?: Marker; breakBefore?: boolean }
interface Piece { text: string; bold: boolean; italic: boolean; mono: boolean; href?: string; color?: string }
interface TextBlock extends PdfBox { kind: 'text'; lines: Line[]; align?: 'center' | 'right' }
interface ListItem { lines: Line[]; done?: boolean; children?: ListBlock }
interface ListBlock extends PdfBox { kind: 'list'; ordered: boolean; start: number; items: ListItem[]; lineCount: number }
interface CodeBlock extends PdfBox { kind: 'code'; lines: Line[] }
interface TableBlock extends PdfBox { kind: 'table'; data: EditorTableData }
interface FigureBlock extends PdfBox { kind: 'figure'; asset: string; width: number; offset: number; caption: Line[] }
/** A box with a coloured background. */
interface NoteBlock extends PdfBox { kind: 'note'; color: string; blocks: Block[] }
interface ColumnsBlock extends PdfBox { kind: 'columns'; columns: Block[][]; widths: number[] }
type Block = TextBlock | ListBlock | CodeBlock | TableBlock | FigureBlock | NoteBlock | ColumnsBlock;
interface Grid { x: number[]; y: number[]; ruled: boolean }

const strokeOps = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
const fillOps = new Set([OPS.fill, OPS.eoFill]);

/** Reads the straight rules (table borders), the areas with vector drawings and the small shapes that may be list bullets. */
export function pdfGraphics(operators: PDFOperatorList, viewport: number[], page: { width: number; height: number }): { rules: PdfRule[]; drawings: PdfBox[]; dots: PdfBox[]; panels: PdfPanel[]; checks: PdfCheck[] } {
  let transform = viewport, fill = '#000000', opacity = 1;
  const stack: [transform: number[], fill: string, opacity: number][] = [];
  const rules: PdfRule[] = [];
  const panels: PdfPanel[] = [];
  const checks: PdfCheck[] = [];
  let shapes: (PdfBox & { complex: number; boxy?: boolean })[] = [];
  const dots: PdfBox[] = [];
  function point(x: number, y: number): number[] {
    const result = [x, y];
    Util.applyTransform(result, transform);
    return result;
  }
  function segment([x1, y1]: number[], [x2, y2]: number[]): boolean {
    if (Math.abs(y1 - y2) <= 1) {
      if (Math.abs(x1 - x2) >= 8) rules.push({ horizontal: true, axis: (y1 + y2) / 2, from: Math.min(x1, x2), to: Math.max(x1, x2) });
      return true;
    }
    if (Math.abs(x1 - x2) <= 1) {
      if (Math.abs(y1 - y2) >= 5) rules.push({ horizontal: false, axis: (x1 + x2) / 2, from: Math.min(y1, y2), to: Math.max(y1, y2) });
      return true;
    }
    return false;
  }
  operators.fnArray.forEach((op, index) => {
    const args = operators.argsArray[index];
    switch (op) {
      case OPS.save: case OPS.paintFormXObjectBegin:
        stack.push([transform, fill, opacity]);
        if (op === OPS.paintFormXObjectBegin && args?.[0]) transform = Util.transform(transform, args[0]);
        return;
      case OPS.restore: case OPS.paintFormXObjectEnd:
        [transform, fill, opacity] = stack.pop() ?? [viewport, '#000000', 1];
        return;
      case OPS.setFillRGBColor: fill = typeof args?.[0] === 'string' ? args[0] : '#000000'; return;
      // Patterns and gradients have no single colour.
      case OPS.setFillColorN: fill = '#000000'; return;
      case OPS.setGState:
        for (const [key, value] of (Array.isArray(args?.[0]) ? args[0] : []) as [string, unknown][]) if (key === 'ca' && typeof value === 'number') opacity = value;
        return;
      case OPS.transform: transform = Util.transform(transform, args); return;
      case OPS.constructPath: break;
      default: return;
    }
    const [paint, [path], limits] = args;
    const stroked = strokeOps.has(paint);
    if (!path || !limits || rules.length >= 5_000 || (!stroked && !fillOps.has(paint))) return;
    const [x1, y1, x2, y2] = limits;
    if (!stroked && x2 - x1 <= 2) segment(point((x1 + x2) / 2, y1), point((x1 + x2) / 2, y2));
    else if (!stroked && y2 - y1 <= 2) segment(point(x1, (y1 + y2) / 2), point(x2, (y1 + y2) / 2));
    // DrawOPS encodes the path in the PDF.js operator list.
    let start: number[] | undefined;
    let previous: number[] | undefined;
    let complex = 0, longest = 0;
    const ends: number[][] = [];
    const line = (from: number[], to: number[]) => {
      if (Math.abs(from[1] - to[1]) < 1) longest = Math.max(longest, Math.abs(from[0] - to[0]));
      if (stroked ? !segment(from, to) : Math.abs(from[0] - to[0]) > 1 && Math.abs(from[1] - to[1]) > 1) complex++;
    };
    for (let i = 0; i < path.length && rules.length < 5_000;) {
      const command = path[i++];
      if (command === 4) {
        if (previous && start) line(previous, start);
        previous = start;
      } else {
        if (command === 2) i += 4;
        if (command === 3) i += 2;
        const next = point(path[i++], path[i++]);
        if (command === 0) start = next;
        if (command === 1 && previous) line(previous, next);
        if (command === 2 || command === 3) complex++;
        previous = next;
        ends.push(next);
      }
    }
    const corners = [point(x1, y1), point(x2, y1), point(x1, y2), point(x2, y2)];
    const xs = corners.map(([x]) => x), ys = corners.map(([, y]) => y);
    const box = { left: Math.max(0, Math.min(...xs)), right: Math.min(page.width, Math.max(...xs)), top: Math.max(0, Math.min(...ys)), bottom: Math.min(page.height, Math.max(...ys)) };
    if (box.right < box.left || box.bottom < box.top) return;
    if ((box.right - box.left) > page.width * 0.9 && (box.bottom - box.top) > page.height * 0.5) return;
    const width = box.right - box.left, height = box.bottom - box.top;
    if (width >= 1.5 && width <= 8 && Math.abs(width - height) < 1 && dots.length < 2_000) dots.push(box);
    // Straight or with rounded corners: every stretch starts and ends on one of its sides.
    const boxy = longest > width * 0.3 && ends.every(([x, y]) => Math.min(Math.abs(x - box.left), Math.abs(x - box.right), Math.abs(y - box.top), Math.abs(y - box.bottom)) < 1.5);
    const square = Math.abs(width - height) < 1 && width >= 6.5 && width <= 18;
    const known = checks.find((check) => overlaps(check, box, -1));
    if (known && width <= 18 && height <= 18) {
      // The tick, or the filling of the same box.
      if (!boxy || vivid(fill, opacity) && !stroked) known.done = true;
    } else if (square && boxy && checks.length < 1_000) checks.push({ ...box, done: !stroked && vivid(fill, opacity) });
    const color = !stroked && boxy && width > page.width * 0.3 && width < page.width * 0.97 && height >= 18 && panels.length < 500 && tint(fill, opacity);
    if (color) panels.push({ ...box, color });
    if (shapes.length < 4_000) shapes.push({ ...box, complex: Math.min(complex, 12), boxy });
  });
  // The background of a note and its border are not part of a drawing.
  shapes = shapes.filter((shape) => !shape.boxy || !panels.some((panel) => Math.abs(panel.left - shape.left) < 3 && Math.abs(panel.right - shape.right) < 3 && Math.abs(panel.top - shape.top) < 3 && Math.abs(panel.bottom - shape.bottom) < 3));
  if (shapes.reduce((sum, shape) => sum + shape.complex, 0) < 6) return { rules, drawings: [], dots, panels, checks };
  const clusters: (PdfBox & { complex: number })[] = [];
  for (const shape of shapes) {
    let merged = { ...shape };
    for (let index = 0; index < clusters.length; index++) {
      const other = clusters[index];
      if (!overlaps(other, merged, 6)) continue;
      merged = { ...bounds([other, merged]), complex: other.complex + merged.complex };
      clusters.splice(index, 1);
      index = -1;
    }
    clusters.push(merged);
  }
  return { rules, drawings: clusters.filter((box) => box.complex >= 6 && box.right - box.left >= 60 && box.bottom - box.top >= 40), dots, panels, checks };
}

/** The colour of a pale background, strong enough for a note of KNote. White, dark and vivid ones are not backgrounds for text. */
function tint(fill: string, opacity: number): string | undefined {
  if (!/^#[\da-f]{6}$/i.test(fill)) return;
  const paper = [1, 3, 5].map((at) => 255 - (255 - Number.parseInt(fill.slice(at, at + 2), 16)) * opacity);
  const low = Math.min(...paper), high = Math.max(...paper);
  if (low > 251 || (paper[0] * 0.299 + paper[1] * 0.587 + paper[2] * 0.114) < 190) return;
  if (high - low < 6) return '#d4d4d8';
  const strength = Math.max(1, (high - 150) / (high - low));
  return '#' + paper.map((value) => Math.round(Math.max(0, high - (high - value) * strength)).toString(16).padStart(2, '0')).join('');
}

function vivid(fill: string, opacity: number): boolean {
  const [red, green, blue] = [1, 3, 5].map((at) => Number.parseInt(fill.slice(at, at + 2), 16));
  return opacity > 0.5 && red * 0.299 + green * 0.587 + blue * 0.114 < 190;
}

/** Boxes to tick are nearly always drawn, not written. Only those with text right after them count. */
export function taskRuns(checks: PdfCheck[], runs: PdfRun[]): PdfRun[] {
  const visible = runs.filter((run) => run.text.trim());
  return checks.flatMap((check) => {
    const middle = (check.top + check.bottom) / 2;
    const row = visible.filter((run) => middle < run.baseline + run.size * 0.2 && middle > run.baseline - run.size);
    const text = row.filter((run) => run.left >= check.right - 0.5 && run.left - check.right < run.size * 2).sort((a, b) => a.left - b.left)[0];
    if (!text || check.right - check.left < text.size * 0.62 || check.right - check.left > text.size * 1.7) return [];
    if (row.some((run) => run.left < check.right - 1 && run.right > check.left - run.size * 2)) return [];
    return [{ ...check, text: check.done ? '☑' : '☐', baseline: text.baseline, size: text.size, bold: false, italic: false, rtl: text.rtl }];
  });
}

/** Some generators draw bullets as shapes; turn them into text so their lists can be rebuilt. */
export function bulletRuns(dots: PdfBox[], runs: PdfRun[]): PdfRun[] {
  const visible = runs.filter((run) => run.text.trim());
  const result: PdfRun[] = [];
  for (const dot of dots) {
    const middle = (dot.top + dot.bottom) / 2;
    if (result.some((other) => overlaps(other, dot))) continue;
    const row = visible.filter((run) => middle < run.baseline && middle > run.baseline - run.size * 0.8);
    const text = row.filter((run) => run.left > dot.right && run.left - dot.right < run.size * 2.5).sort((a, b) => a.left - b.left)[0];
    if (!text || dot.right - dot.left > text.size * 0.6 || row.some((run) => run.left < dot.left && run.right > dot.left - run.size * 3)) continue;
    result.push({ ...dot, text: '•', baseline: text.baseline, size: text.size, bold: false, italic: false, rtl: text.rtl });
  }
  return result;
}

export function overlaps(a: PdfBox, b: PdfBox, margin = 0): boolean {
  return a.left < b.right + margin && a.right > b.left - margin && a.top < b.bottom + margin && a.bottom > b.top - margin;
}

export function bounds(boxes: PdfBox[]): PdfBox {
  return boxes.reduce((result, box) => ({
    left: Math.min(result.left, box.left), top: Math.min(result.top, box.top),
    right: Math.max(result.right, box.right), bottom: Math.max(result.bottom, box.bottom),
  }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
}

function median(values: number[], fallback = 11): number {
  return values.sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)] ?? fallback;
}

// Text --------------------------------------------------------------------

const SUPERSCRIPT: Record<string, string> = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻', n: 'ⁿ' };
const SUBSCRIPT: Record<string, string> = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '−': '₋' };

/** Puts exponents and indices on the baseline of the text they belong to. */
function alignScripts(runs: PdfRun[]): PdfRun[] {
  const visible = runs.filter((run) => run.text.trim());
  const usual = median(visible.map((run) => run.size));
  return runs.map((run) => {
    if (run.size > usual * 0.85 || !run.text.trim() || run.text.trim().length > 6) return run;
    const host = visible.find((other) => other.size * 0.8 > run.size &&
      run.baseline > other.baseline - other.size * 0.7 && run.baseline < other.baseline + other.size * 0.35 &&
      Math.abs(run.baseline - other.baseline) > 0.4 &&
      ((run.left - other.right > -1.5 && run.left - other.right < other.size * 0.4) || (other.left - run.right > -1.5 && other.left - run.right < other.size * 0.15)));
    if (!host) return run;
    const table = run.baseline < host.baseline ? SUPERSCRIPT : SUBSCRIPT;
    const characters = [...run.text.trim()];
    const text = characters.every((character) => character in table) ? characters.map((character) => table[character]).join('') : run.text;
    return { ...run, text, baseline: host.baseline, size: host.size };
  });
}

function textRows(runs: PdfRun[]): PdfRun[][] {
  const rows: PdfRun[][] = [];
  for (const run of [...runs].sort((a, b) => a.baseline - b.baseline || a.left - b.left)) {
    const row = rows.at(-1);
    const first = row?.[0];
    if (row && first && run.baseline - first.baseline <= Math.max(2, Math.min(first.size, run.size) * 0.24)) row.push(run);
    else rows.push([run]);
  }
  rows.forEach((row) => row.sort((a, b) => a.left - b.left));
  return rows;
}

const BULLETS = '•◦▪▫‣●○■□➢➤►▶✓✔❖∙⁃';
// Symbol and Wingdings store their bullets in the private use area.
const SYMBOL_BULLETS = '\\uf0b7\\uf0a7\\uf0d8\\uf0fc\\uf076\\uf0a8\\uf0be\\uf071\\uf02d';
const bulletPattern = new RegExp(`^(?:[${BULLETS}${SYMBOL_BULLETS}]\\s*|[·*–—-]\\s+)(?=\\S)`);
// ☐ and ☑, those of Wingdings, and the ones typed by hand.
const taskPattern = new RegExp(`^(?:[${BULLETS}]\\s*)?(?:([☐\\uf06f]|\\[ ?\\])|[☑☒\\uf0fe]|\\[[xX✓✔]\\])\\s*(?=\\S)`);
const loneMarker = new RegExp(`^(?:[☐☑☒\\uf06f\\uf0fe]|\\[[ xX✓✔]?\\]|[${BULLETS}${SYMBOL_BULLETS}·*–—o-]|\\d{1,3}[.)]|[a-zA-Z][.)])$`);

function linePieces(line: { runs: PdfRun[]; rtl: boolean }): { run: PdfRun; text: string }[] {
  const runs = line.rtl ? [...line.runs].reverse() : line.runs;
  const pieces = runs.map((run, index) => {
    const previous = runs[index - 1];
    const gap = previous && (line.rtl ? previous.left - run.right : run.left - previous.right);
    const space = gap && gap > run.size * 0.14 && !/^\s/.test(run.text) && !/\s$/.test(previous.text) ? ' ' : '';
    return { run, text: space + run.text };
  });
  while (pieces.length && !pieces[0].text.trim()) pieces.shift();
  while (pieces.length && !pieces.at(-1)!.text.trim()) pieces.pop();
  if (pieces.length) {
    pieces[0].text = pieces[0].text.trimStart();
    pieces.at(-1)!.text = pieces.at(-1)!.text.trimEnd();
  }
  return pieces;
}

function lineText(line: { runs: PdfRun[]; rtl: boolean }): string {
  return linePieces(line).map(({ text }) => text).join('').replace(/\s+/g, ' ');
}

function findMarker(line: Line): Marker | undefined {
  const pieces = linePieces(line);
  const text = pieces.map((piece) => piece.text).join('');
  const task = taskPattern.exec(text);
  const bullet = task ?? bulletPattern.exec(text) ?? (pieces[0]?.text.trim() === 'o' && /^o\s+\S/.test(text) ? /^o\s+/.exec(text) : null);
  const number = bullet ? null : /^(\d{1,3})[.)]\s+(?=\S)/.exec(text);
  const letter = bullet || number ? null : /^([a-z])[.)]\s+(?=\S)/i.exec(text);
  const match = bullet ?? number ?? letter;
  if (!match) return;
  let position = 0;
  let textLeft = line.left;
  for (const piece of pieces) {
    if (position + piece.text.length > match[0].length) {
      const inside = Math.max(0, match[0].length - position);
      textLeft = piece.run.left + (piece.run.right - piece.run.left) * inside / piece.text.length;
      break;
    }
    position += piece.text.length;
  }
  return {
    kind: bullet ? 'bullet' : number ? 'number' : 'letter', length: match[0].length, textLeft,
    value: number ? Number(number[1]) : letter ? letter[1].toLowerCase().charCodeAt(0) - 96 : 0,
    ...(task ? { done: task[1] === undefined } : {}),
  };
}

function lineFor(runs: PdfRun[]): Line {
  const visible = runs.filter((run) => run.text.trim());
  const box = bounds(visible.length ? visible : runs);
  const baseline = median(visible.map((run) => run.baseline), runs[0]?.baseline);
  const size = median(visible.flatMap((run) => Array<number>(Math.min(40, run.text.trim().length)).fill(run.size)));
  // Font metrics often exceed the visible glyphs; use a tight box so neighboring lines do not overlap.
  const line: Line = {
    left: box.left, right: box.right, top: baseline - size * 0.75, bottom: baseline + size * 0.2,
    runs, baseline, size, rtl: runs.some((run) => run.rtl), text: '', bold: false,
  };
  line.text = lineText(line);
  line.marker = findMarker(line);
  const content = visible.filter((run) => /[\p{L}\p{N}]/u.test(run.text) && !loneMarker.test(run.text.trim()));
  line.bold = content.length > 0 && content.every((run) => run.bold);
  if (content.length && content.every((run) => run.color)) line.color = content[0].color;
  return line;
}

function textLines(row: PdfRun[]): Line[] {
  const lines: Line[] = [];
  const visible = row.filter((run) => run.text.trim());
  let start = 0;
  for (let index = 1; index < visible.length; index++) {
    const gap = visible[index].left - visible[index - 1].right;
    if (gap < Math.max(16, visible[index].size * 1.45)) continue;
    // A bullet or number sits apart from its text, but belongs to the same line.
    if (gap < visible[index].size * 5 && loneMarker.test(visible.slice(start, index).map((run) => run.text).join('').trim())) continue;
    lines.push(lineFor(visible.slice(start, index)));
    start = index;
  }
  if (visible.length) lines.push(lineFor(visible.slice(start)));
  return lines;
}

/** Joins wrapped lines into running text, undoing end-of-line hyphenation. */
function inlinePieces(lines: Line[], skipMarker = true): Piece[] {
  const pieces: Piece[] = [];
  lines.forEach((line, index) => {
    let skip = index === 0 && skipMarker ? line.marker?.length ?? 0 : 0;
    const added = linePieces(line).flatMap(({ run, text: value }) => {
      const cut = Math.min(skip, value.length);
      skip -= cut;
      const text = value.slice(cut).replace(/\s+/g, ' ');
      return text ? [{ text, bold: run.bold, italic: run.italic, mono: Boolean(run.mono && /[a-z\d]/i.test(text)), href: run.href, color: run.color }] : [];
    });
    if (!added.length) return;
    const last = pieces.at(-1);
    if (last) {
      const next = added[0].text;
      if (line.breakBefore) last.text = last.text.trimEnd() + '\n';
      else if (/\u00ad$/.test(last.text)) last.text = last.text.slice(0, -1);
      else if (/\p{L}[-‐]$/u.test(last.text) && /^\p{Ll}/u.test(next)) last.text = last.text.slice(0, -1);
      else if (!/[\s/]$/.test(last.text) && !/^\s/.test(next) &&
        !(/[\u3040-\u30ff\u3400-\u9fff]$/.test(last.text) && /^[\u3040-\u30ff\u3400-\u9fff]/.test(next))) {
        // The space takes the style of the previous word only if the next one shares it.
        if (last.bold && !added[0].bold) added[0].text = ' ' + next;
        else last.text += ' ';
      }
    }
    pieces.push(...added);
  });
  const merged: Piece[] = [];
  for (const piece of pieces) {
    const last = merged.at(-1);
    const blank = !piece.text.trim() && !piece.text.includes('\n');
    if (last && last.href === piece.href && (blank || last.color === piece.color) && (blank || (last.bold === piece.bold && last.italic === piece.italic && last.mono === piece.mono))) last.text += piece.text;
    else merged.push({ ...piece });
  }
  for (const piece of merged) piece.text = piece.text.replaceAll('\u00ad', '');
  return merged;
}

function piecesText(pieces: Piece[]): string {
  return pieces.map((piece) => piece.text).join('').trim();
}

function piecesHtml(pieces: Piece[], plain: { bold?: boolean; italic?: boolean; color?: boolean } = {}): string {
  return pieces.map((piece, index) => {
    let value = piece.text;
    if (index === 0) value = value.trimStart();
    if (index === pieces.length - 1) value = value.trimEnd();
    // Keep surrounding spaces outside the formatting so editing at its edges behaves well.
    const [, before, middle, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(value)!;
    let text = escapeHtml(middle);
    if (text) {
      if (piece.mono) text = `<code>${text}</code>`;
      if (piece.bold && !plain.bold) text = `<strong>${text}</strong>`;
      if (piece.italic && !plain.italic) text = `<em>${text}</em>`;
      if (piece.color && !piece.href && !plain.color) text = `<span data-knote-text-color="${piece.color}" style="color:${piece.color}">${text}</span>`;
      if (piece.href) text = `<a href="${escapeHtml(piece.href)}">${text}</a>`;
    }
    return (before + text + after).replaceAll('\n', '<br>');
  }).join('');
}

// Tables ------------------------------------------------------------------

function coordinates(values: number[]): number[] {
  const result: number[] = [];
  for (const value of values.sort((a, b) => a - b)) {
    if (!result.length || value - result.at(-1)! > 2) result.push(value);
  }
  return result;
}

function ruledGrids(rules: PdfRule[]): Grid[] {
  const horizontal = rules.filter((rule) => rule.horizontal);
  const vertical = rules.filter((rule) => !rule.horizontal);
  const groups = new Map<PdfRule, PdfRule>();
  function root(rule: PdfRule): PdfRule {
    let parent = rule;
    while (groups.has(parent)) parent = groups.get(parent)!;
    if (rule !== parent) groups.set(rule, parent);
    return parent;
  }
  const connected = new Set<PdfRule>();
  for (const h of horizontal) {
    for (const v of vertical) {
      if (v.axis < h.from - 2 || v.axis > h.to + 2 || h.axis < v.from - 2 || h.axis > v.to + 2) continue;
      const a = root(h), b = root(v);
      if (a !== b) groups.set(b, a);
      connected.add(h);
      connected.add(v);
    }
  }
  const components = new Map<PdfRule, PdfRule[]>();
  for (const rule of connected) {
    const parent = root(rule);
    const component = components.get(parent) ?? [];
    component.push(rule);
    components.set(parent, component);
  }
  const grids: Grid[] = [];
  for (const group of components.values()) {
    const x = coordinates(group.filter((rule) => !rule.horizontal).map((rule) => rule.axis));
    const y = coordinates(group.filter((rule) => rule.horizontal).map((rule) => rule.axis));
    if (x.length >= 3 && x.length <= TABLE_LIMITS.columns + 1 && y.length >= 3 && y.length <= TABLE_LIMITS.rows + 2) {
      grids.push({ x, y, ruled: true });
    }
  }
  return grids;
}

function borderlessGrids(rows: Line[][]): Grid[] {
  const grids: Grid[] = [];
  let group: Line[][] = [];
  function flush(): void {
    if (group.length >= 3 && group.length <= TABLE_LIMITS.rows) {
      const columns = group[0].length;
      const x = Array.from({ length: columns }, (_, col) => Math.min(...group.map((row) => row[col].left)) - 3);
      x.push(Math.max(...group.map((row) => row.at(-1)!.right)) + 4);
      const y = group.map((row, index) => index === 0 ? Math.min(...row.map((line) => line.top)) : (group[index - 1][0].baseline + row[0].baseline) / 2);
      y.push(Math.max(...group.at(-1)!.map((line) => line.bottom)) + 2);
      grids.push({ x, y, ruled: false });
    }
    group = [];
  }
  for (const row of rows) {
    // A repeated gutter between long prose lines is a column layout, not a table.
    const valid = row.length >= 2 && row.length <= TABLE_LIMITS.columns &&
      row.every((line) => lineText(line).trim().split(/\s+/).length <= 6) &&
      (row.length > 2 || row.some((line) => /^[-+\d€$£%.,\s]+$/.test(lineText(line))));
    if (!valid) { flush(); continue; }
    const previous = group.at(-1);
    if (previous && (previous.length !== row.length || row[0].baseline - previous[0].baseline > row[0].size * 2.8 ||
      row.some((line, column) => Math.abs(line.left - previous[column].left) > 9 && Math.abs(line.right - previous[column].right) > 9))) flush();
    group.push(row);
  }
  flush();
  return grids;
}

function tableFor(grid: Grid, runs: PdfRun[], used: Set<PdfRun>): TableBlock | undefined {
  const { x, y } = grid;
  const box = { left: x[0], right: x.at(-1)!, top: y[0], bottom: y.at(-1)! };
  const cells = Array.from({ length: y.length - 1 }, () => Array.from({ length: x.length - 1 }, (): PdfRun[] => []));
  const assigned: PdfRun[] = [];
  for (const run of runs) {
    if (used.has(run)) continue;
    const midpoint = (run.top + run.bottom) / 2;
    if (run.left < box.left - 1 || run.right > box.right + 3 || midpoint < box.top || midpoint >= box.bottom) continue;
    const row = y.findIndex((edge) => edge > midpoint) - 1;
    const col = x.findIndex((edge) => edge > Math.max(box.left, run.left + 1)) - 1;
    if (row < 0 || col < 0) continue;
    cells[row][col].push(run);
    assigned.push(run);
  }
  const nonEmpty = (cell: PdfRun[]) => cell.some((run) => run.text.trim());
  // Double borders leave slivers between cells; real blank rows and columns are kept.
  const columns = x.slice(1).map((_, col) => col).filter((col) => x[col + 1] - x[col] >= 8 || cells.some((row) => nonEmpty(row[col])));
  const kept = cells.filter((row, index) => y[index + 1] - y[index] >= 7 || row.some(nonEmpty)).map((row) => columns.map((col) => row[col]));
  if (kept.filter((row) => row.some(nonEmpty)).length < 2 || columns.filter((_, col) => kept.some((row) => nonEmpty(row[col]))).length < 2) return;
  if (!grid.ruled && kept.some((row) => row.filter(nonEmpty).length < 2)) return;
  const firstRowRuns = kept[0].flat().filter((run) => run.text.trim());
  const bodyRuns = kept.slice(1).flat(2).filter((run) => run.text.trim());
  const header = firstRowRuns.length > 0 && firstRowRuns.every((run) => run.bold) && bodyRuns.some((run) => !run.bold);
  const content = kept.map((row) => row.map((cell) => {
    const lines = textRows(cell).map(lineFor).filter((line) => line.text);
    lines.forEach((line, index) => {
      line.breakBefore = index > 0 && Boolean(line.marker || (/[.:;!?]$/.test(lines[index - 1].text) && line.baseline - lines[index - 1].baseline > line.size * 1.6));
    });
    return inlinePieces(lines, false);
  }));
  const values = content.map((row) => row.map(piecesText));
  const html = content.map((row, index) => row.map((cell) => piecesHtml(cell, { bold: header && index === 0 })));
  assigned.forEach((run) => used.add(run));
  return {
    ...box, kind: 'table',
    data: normalizeTableData({
      caption: '', headers: header ? values[0] : Array<string>(columns.length).fill(''),
      rows: header ? values.slice(1) : values, headerless: !header,
      headerHtml: header ? html[0] : undefined, rowHtml: header ? html.slice(1) : html,
      columnWidths: columns.map((col) => Math.round((x[col + 1] - x[col]) * 10) / 10),
    }),
  };
}

// Paragraphs and lists ------------------------------------------------------

function sameColumn(a: PdfBox, b: PdfBox): boolean {
  return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0;
}

function continuesParagraph(block: Line[], line: Line, limit: number, leading: number): boolean {
  const first = block[0], previous = block.at(-1)!;
  if (line.marker) return false;
  const size = Math.max(line.size, previous.size);
  const pitch = line.baseline - previous.baseline;
  if (Math.abs(line.size - previous.size) > size * 0.12) return false;
  if (pitch > size * Math.max(1.5, leading * 1.2)) return false;
  if (block.length > 1 && pitch > (previous.baseline - block.at(-2)!.baseline) * 1.25 + 1) return false;
  const firstWord = line.text.split(' ', 1)[0].length * line.size * 0.5;
  // The next word would have fit: the writer ended the line on purpose.
  const room = limit - previous.right - firstWord;
  const ended = /[.:;!?…]["”»)]?$/.test(previous.text);
  if (previous.bold !== line.bold && room > size * 2 && (previous.bold ? !line.runs[0].bold : !previous.runs.at(-1)!.bold)) return false;
  const centered = Math.abs((line.left + line.right) - (previous.left + previous.right)) < 6 && Math.abs(line.left - previous.left) > 3;
  if (centered) return true;
  if (line.rtl && previous.rtl) return Math.abs(line.right - previous.right) < size * 3;
  const own = Math.max(...block.map((item) => item.right), line.right);
  if (ended && own - previous.right - firstWord > size * 2) return false;
  if (first.marker) {
    if (Math.abs(line.left - first.marker.textLeft) > size && (Math.abs(line.left - first.left) > size * 0.6 || ended)) return false;
  } else if (block.length === 1) {
    if (line.left - first.left > size * 0.6 || first.left - line.left > size * 4) return false;
  } else if (Math.abs(line.left - previous.left) > size * 0.6) return false;
  return true;
}

/** Groups lines into paragraphs, following each column independently. */
function paragraphs(lines: Line[], obstacles: PdfBox[], area: PdfBox, leading: number): TextBlock[] {
  const blocks: Line[][] = [];
  for (const line of [...lines].sort((a, b) => a.baseline - b.baseline || a.left - b.left)) {
    let above: Line[] | undefined;
    for (const block of blocks) {
      const last = block.at(-1)!;
      if (last.baseline >= line.baseline - 1 || !sameColumn(last, line)) continue;
      if (!above || last.baseline > above.at(-1)!.baseline) above = block;
    }
    const previous = above?.at(-1);
    if (above && previous) {
      const between = { left: Math.max(previous.left, line.left), right: Math.min(previous.right, line.right), top: previous.bottom, bottom: line.top };
      const blocked = obstacles.some((box) => box.top >= previous.baseline - 2 && box.bottom <= line.bottom && sameColumn(box, between));
      const limit = Math.min(area.right, ...[...obstacles, ...lines].filter((box) => box.left > previous.right && box.top < previous.bottom && box.bottom > previous.top).map((box) => box.left - 5));
      if (!blocked && continuesParagraph(above, line, limit, leading)) {
        const width = area.right - area.left;
        const centered = Math.abs((line.left + line.right) - (previous.left + previous.right)) < 6 && Math.abs(line.left - previous.left) > 3;
        // Addresses, verses and similar text keep their deliberate line breaks.
        const usual = Math.max(line.right, ...lines.filter((other) => Math.abs(other.left - previous.left) < 4).map((other) => other.right));
        line.breakBefore = !centered && !line.rtl && !/[\p{L}][-‐\u00ad]$/u.test(previous.text) &&
          Math.min(limit, usual) - previous.right - line.text.split(' ', 1)[0].length * line.size * 0.5 > width * 0.35;
        above.push(line);
        continue;
      }
    }
    line.breakBefore = false;
    blocks.push([line]);
  }
  return blocks.map((block) => {
    const box = bounds(block);
    const leftGap = box.left - area.left, rightGap = area.right - box.right;
    // Every line of a column starts at the same place; only aligned text has an uneven left edge.
    const uneven = block.length === 1 || block.some((line) => Math.abs(line.left - box.left) > 3);
    const align = !uneven ? undefined : leftGap > 24 && Math.abs(leftGap - rightGap) < 14 ? 'center' as const
      : block[0].rtl || (rightGap < 6 && leftGap > (area.right - area.left) * 0.4) ? 'right' as const : undefined;
    return { ...box, kind: 'text' as const, lines: block, align };
  });
}

function nestList(blocks: TextBlock[]): ListBlock {
  const [first] = blocks;
  const marker = first.lines[0].marker!;
  const list: ListBlock = {
    ...bounds(blocks), kind: 'list', ordered: marker.kind === 'number', start: marker.value || 1, items: [],
    lineCount: blocks.reduce((sum, block) => sum + block.lines.length, 0),
  };
  for (let index = 0; index < blocks.length;) {
    const item: ListItem = { lines: blocks[index].lines, done: blocks[index].lines[0].marker!.done };
    const nested: TextBlock[] = [];
    while (++index < blocks.length && blocks[index].lines[0].left > first.lines[0].left + 8) nested.push(blocks[index]);
    if (nested.length) item.children = nestList(nested);
    list.items.push(item);
  }
  return list;
}

function lists(blocks: TextBlock[], obstacles: PdfBox[], style: DocumentStyle): Block[] {
  const result: Block[] = [];
  const open: TextBlock[][] = [];
  const isItem = (block: TextBlock) => {
    const kind = block.lines[0].marker?.kind;
    return kind === 'bullet' || (kind === 'number' && !headingScore(block, style));
  };
  for (const block of blocks) {
    if (!isItem(block)) { result.push(block); continue; }
    const marker = block.lines[0].marker!;
    const group = open.find((candidate) => {
      const last = candidate.at(-1)!;
      const gap = { left: block.left, right: block.right, top: last.bottom, bottom: block.top };
      if (block.top < last.bottom - 2 || block.top - last.bottom > block.lines[0].size * 2.4 || !sameColumn(last, block)) return false;
      if ([...obstacles, ...blocks].some((other) => other !== block && other !== last && other.top >= last.bottom - 2 && other.bottom <= block.top + 2 && sameColumn(other, gap))) return false;
      const left = block.lines[0].left;
      // The closest item at the same depth decides whether the numbering goes on.
      const sibling = [...candidate].reverse().find((item) => item.lines[0].left <= left + 8);
      if (!sibling) return false;
      if (sibling.lines[0].left < left - 8) return marker.kind === 'bullet' || marker.value === 1;
      const other = sibling.lines[0].marker!;
      return other.kind === marker.kind && (marker.kind === 'bullet' || marker.value === other.value + 1);
    });
    if (group) group.push(block);
    else open.push([block]);
  }
  for (const group of open) {
    // A lone "3." is usually a question or a clause, so its number stays in the text.
    if (group.length === 1 && group[0].lines[0].marker!.kind === 'number') result.push(group[0]);
    else result.push(nestList(group));
  }
  return result;
}

// Page structure ------------------------------------------------------------

const captionPattern = /^(?:fig(?:ura|ure|\.)|imagen|ilustraci[oó]n|gr[aá]fic[oa]|foto(?:graf[ií]a)?|image|chart|diagrama?|esquema)\s*\.?\s*\d/i;

function attachCaptions(blocks: Block[]): Block[] {
  const used = new Set<Block>();
  for (const figure of blocks) {
    if (figure.kind !== 'figure') continue;
    const caption = blocks.find((block): block is TextBlock => block.kind === 'text' && !used.has(block) && block.lines.length <= 4 &&
      captionPattern.test(block.lines[0].text) && block.top - figure.bottom > -6 && block.top - figure.bottom < 26 && sameColumn(block, figure));
    if (!caption) continue;
    used.add(caption);
    figure.caption = caption.lines;
    figure.bottom = Math.max(figure.bottom, caption.bottom);
  }
  return blocks.filter((block) => !used.has(block));
}

function lineCount(blocks: Block[]): number {
  return blocks.reduce((sum, block) => sum + (block.kind === 'text' || block.kind === 'code' ? block.lines.length : block.kind === 'list' ? block.lineCount : 0), 0);
}

function splitColumns(blocks: Block[]): Block[][] {
  const columns: Block[][] = [];
  let edge = -Infinity;
  for (const block of [...blocks].sort((a, b) => a.left - b.left)) {
    if (!columns.length || block.left > edge + 7) columns.push([block]);
    else columns.at(-1)!.push(block);
    edge = Math.max(edge, block.right);
  }
  return columns;
}

function placeFigure(figure: FigureBlock, area: PdfBox): void {
  const total = Math.max(1, area.right - area.left);
  figure.width = Math.round(Math.min(100, Math.max(12, (figure.right - figure.left) / total * 100)) * 10) / 10;
  const center = (figure.left + figure.right - area.left - area.right) / 2 / total;
  const offset = Math.abs(center) < 0.06 ? (100 - figure.width) / 2 : (figure.left - area.left) / total * 100;
  figure.offset = Math.round(Math.min(100 - figure.width, Math.max(0, offset)) * 10) / 10;
}

/** Chooses the share of a picture so that it ends roughly where the text beside it does. */
function balancedFigure(columns: Block[][], visual: boolean[]): number {
  const index = visual.indexOf(true);
  const [figure] = columns[index] ?? [];
  if (columns.length !== 2 || visual.every(Boolean) || columns[index]?.length !== 1) return 0;
  const blocks = columns[1 - index].filter((block) => block.kind === 'text' || block.kind === 'list');
  const characters = blocks.reduce((sum, block) => sum + (block.kind === 'text'
    ? block.lines.reduce((total, line) => total + line.text.length, 0) : block.lineCount * 45), 0);
  // Approximate metrics of the editor: 800px wide, 7.6px per character and 27px per line.
  const ratio = (figure.bottom - figure.top) / (figure.right - figure.left);
  let share = 0.42;
  while (share > 0.2) {
    const text = characters * 7.6 / ((1 - share) * 780) * 27 + blocks.length * 24;
    if (share * 780 * ratio <= text) break;
    share -= 0.01;
  }
  return share;
}

function sideBySide(columns: Block[][], area: PdfBox, style: DocumentStyle): Block[] {
  const boxes = columns.map(bounds);
  const edges = [area.left, ...boxes.slice(1).map((box, index) => (boxes[index].right + box.left) / 2), area.right];
  const total = Math.max(1, area.right - area.left);
  const visual = columns.map((column) => column.every((block) => block.kind === 'figure'));
  const balanced = balancedFigure(columns, visual);
  const widths = columns.map((_, index) => {
    if (balanced) return Math.round((visual[index] ? balanced : 1 - balanced) * 1000) / 10;
    // A picture only needs its own width; the text beside it gets the rest.
    const width = visual[index] && !visual.every(Boolean) ? Math.max(total * 0.24, boxes[index].right - boxes[index].left + 12) : edges[index + 1] - edges[index];
    return Math.max(1, Math.round(width * 10) / 10);
  });
  const hoisted: Block[] = [];
  const content = columns.map((column, index) => {
    const own = arrange(column, { ...boxes[index], left: Math.min(edges[index], boxes[index].left), right: Math.max(edges[index + 1], boxes[index].right) }, style);
    if (visual[index]) {
      for (const block of own) if (block.kind === 'figure') { block.width = 100; block.offset = 0; }
    } else if (visual.filter(Boolean).length === columns.length - 1) {
      // Section titles span the page so the outline stays readable.
      while (own.length > 1 && own[0].kind === 'text' && headingScore(own[0], style)) hoisted.push(own.shift()!);
    }
    return own;
  });
  return [...hoisted, { ...bounds(boxes), kind: 'columns', columns: content, widths }];
}

/** Orders blocks for reading and rebuilds the areas that really sit side by side. */
function arrange(blocks: Block[], area: PdfBox, style: DocumentStyle): Block[] {
  const groups: Block[][] = [];
  let bottom = -Infinity;
  for (const block of [...blocks].sort((a, b) => a.top - b.top || a.left - b.left)) {
    if (groups.length && block.top < bottom - 2) groups.at(-1)!.push(block);
    else groups.push([block]);
    bottom = Math.max(bottom, block.bottom);
  }
  // A narrow column often starts above its picture or ends below it.
  for (let index = 0; index < groups.length; index++) {
    const group = groups[index];
    if (!group.some((block) => block.kind === 'figure')) continue;
    const columns = splitColumns(group);
    const beside = columns.find((column) => column.every((block) => block.kind === 'text'));
    if (!beside || columns.length !== 2) continue;
    const column = bounds(beside);
    const belongs = (other: Block[] | undefined) => {
      if (other?.length !== 1 || other[0].kind !== 'text' || other[0].lines.length < 2 || headingScore(other[0], style)) return false;
      const [block] = other;
      const gap = Math.max(block.top - column.bottom, column.top - block.bottom);
      return Math.abs(block.left - column.left) < 3 && Math.abs(block.right - column.right) < (area.right - area.left) * 0.08 &&
        block.right < area.right - (area.right - area.left) * 0.2 && gap < style.body * 2;
    };
    while (belongs(groups[index - 1])) { column.top = groups[index - 1][0].top; group.unshift(...groups.splice(--index, 1)[0]); }
    while (belongs(groups[index + 1])) { column.bottom = groups[index + 1][0].bottom; group.push(...groups.splice(index + 1, 1)[0]); }
  }
  const textual = (block: Block) => block.kind === 'text' || block.kind === 'list' || block.kind === 'code';
  const result: Block[] = [];
  for (let index = 0; index < groups.length; index++) {
    const group = groups[index];
    if (group.length === 1) {
      if (group[0].kind === 'figure') placeFigure(group[0], area);
      result.push(group[0]);
      continue;
    }
    const columns = splitColumns(group);
    if (columns.length > 1 && columns.every((column) => column.some(textual))) {
      // Newspaper columns: follow the gutter down the page and read one column after the other.
      let gutter = { left: bounds(columns[0]).right, right: bounds(columns[1]).left };
      let end = index + 1;
      const members = [...group];
      let pending: Block[] = [];
      for (let next = end; next < groups.length; next++) {
        const box = { left: gutter.left, right: gutter.right };
        const left = groups[next].filter((block) => block.right <= box.right - 4);
        const right = groups[next].filter((block) => block.left >= box.left + 4 && !left.includes(block));
        if (left.length + right.length !== groups[next].length) break;
        pending.push(...groups[next]);
        const wide = bounds(groups[next]).right - bounds(groups[next]).left > (gutter.left - area.left) * 0.6;
        if ((left.length && right.length) || (wide && next === groups.length - 1)) {
          members.push(...pending);
          pending = [];
          end = next + 1;
          gutter = { left: Math.max(gutter.left, left.length ? bounds(left).right : -Infinity), right: Math.min(gutter.right, right.length ? bounds(right).left : Infinity) };
        }
      }
      const left = members.filter((block) => block.right <= gutter.right - 4);
      const right = members.filter((block) => !left.includes(block));
      if (lineCount(left) >= 4 && lineCount(right) >= 4 && lineCount(members) >= 14) {
        const middle = (gutter.left + gutter.right) / 2;
        result.push(...arrange(left, { ...area, right: middle }, style), ...arrange(right, { ...area, left: middle }, style));
        index = end - 1;
        continue;
      }
    }
    if (columns.length > 1 && columns.length <= 5) {
      if (columns.every((column) => column.length === 1 && column[0].kind === 'text' && column[0].lines.length === 1)) {
        const lines = columns.map(([block]) => (block as TextBlock).lines[0]);
        result.push({ ...bounds(group), kind: 'text', lines: [lineFor(lines.flatMap((line) => line.runs))] });
      } else result.push(...sideBySide(columns, area, style));
      continue;
    }
    // Text that wraps around a picture has no straight gutter: decide by each block's center.
    const figure = group.filter((block): block is FigureBlock => block.kind === 'figure')
      .sort((a, b) => (b.right - b.left) * (b.bottom - b.top) - (a.right - a.left) * (a.bottom - a.top))[0];
    const center = (block: Block) => (block.left + block.right) / 2;
    const others = group.filter((block) => block !== figure);
    const left = figure ? others.filter((block) => center(block) < figure.left) : [];
    const right = figure ? others.filter((block) => center(block) > figure.right) : [];
    if (figure && (left.length || right.length)) {
      const over = others.filter((block) => !left.includes(block) && !right.includes(block));
      const middle = (figure.top + figure.bottom) / 2;
      const before = over.filter((block) => (block.top + block.bottom) / 2 < middle);
      const sides = [left, [figure], right].filter((side) => side.length);
      result.push(...before.flatMap((block) => arrange([block], area, style)), ...sideBySide(sides, area, style),
        ...over.filter((block) => !before.includes(block)).flatMap((block) => arrange([block], area, style)));
    } else result.push(...group.flatMap((block) => arrange([block], area, style)));
  }
  return result;
}

function codeBlocks(blocks: TextBlock[]): (TextBlock | CodeBlock)[] {
  const result: (TextBlock | CodeBlock)[] = [];
  for (const block of [...blocks].sort((a, b) => a.top - b.top)) {
    if (!block.lines.every((line) => line.runs.every((run) => run.mono || !run.text.trim()))) { result.push(block); continue; }
    const previous = result.at(-1);
    if (previous?.kind === 'code' && block.top - previous.bottom < block.lines[0].size * 3) {
      previous.lines.push(...block.lines);
      Object.assign(previous, bounds([previous, block]));
    } else result.push({ ...bounds([block]), kind: 'code', lines: [...block.lines] });
  }
  return result.map((block) => block.kind === 'code' && block.lines.length === 1
    ? { ...bounds([block]), kind: 'text' as const, lines: block.lines } : block);
}

/** Text over a tinted background becomes a note of the same colour. */
function noteBlocks(page: PdfPageContent, lines: Line[], tables: TableBlock[], figures: FigureBlock[], style: DocumentStyle): { notes: NoteBlock[]; taken: Set<Line | FigureBlock> } {
  const notes: NoteBlock[] = [], taken = new Set<Line | FigureBlock>();
  const area = (box: PdfBox) => (box.right - box.left) * (box.bottom - box.top);
  for (const panel of [...page.panels ?? []].sort((a, b) => area(b) - area(a))) {
    if (notes.some((note) => overlaps(note, panel, -1)) || tables.some((table) => overlaps(table, panel, -2))) continue;
    const own = lines.filter((line) => overlaps(line, panel, -1));
    const icons = figures.filter((figure) => overlaps(figure, panel, -1));
    if (!own.length || icons.some((figure) => figure.right - figure.left > 36 || figure.bottom - figure.top > 36)) continue;
    if (own.some((line) => line.left < panel.left - 1 || line.right > panel.right + 1 || line.top < panel.top - 1 || line.bottom > panel.bottom + 1)) continue;
    const box = bounds(own);
    const length = own.reduce((sum, line) => sum + line.text.length, 0);
    // A marked line hugs its text, a word or two are a label, code has its own block, and several texts in one row are a table.
    if (panel.bottom - panel.top < box.bottom - box.top + 8 || length < 24 || length > 900) continue;
    if (own.every((line) => line.runs.every((run) => run.mono || !run.text.trim())) || own.some((line) => own.some((other) => other !== line && Math.abs(other.baseline - line.baseline) < 3))) continue;
    const blocks = lists(paragraphs(own, [], { ...panel, left: box.left, right: Math.max(box.right, panel.right - (box.left - panel.left)) }, style.leading), [], style).sort((a, b) => a.top - b.top);
    // A title with a band behind it is still a title.
    if (blocks.length === 1 && blocks[0].kind === 'text' && headingScore(blocks[0], style)) continue;
    notes.push({ left: panel.left, top: panel.top, right: panel.right, bottom: panel.bottom, kind: 'note', color: panel.color, blocks });
    own.forEach((line) => taken.add(line));
    icons.forEach((figure) => taken.add(figure));
  }
  return { notes, taken };
}

function pageBlocks(page: PdfPageContent, style: DocumentStyle): Block[] {
  if (page.scan) return [{ left: 0, top: 0, right: page.width, bottom: page.height, kind: 'figure', asset: page.scan, width: 100, offset: 0, caption: [] }];
  const runs = alignScripts(page.runs);
  const used = new Set<PdfRun>();
  const tables: TableBlock[] = [];
  for (const grid of [...ruledGrids(page.rules), ...borderlessGrids(textRows(runs).map(textLines))]) {
    const table = tableFor(grid, runs, used);
    if (table) tables.push(table);
  }
  const pictures = page.figures.filter((figure) => !tables.some((table) => overlaps(table, figure, -4) && figure.bottom - figure.top < 20))
    .map((figure): FigureBlock => ({ ...figure, kind: 'figure', width: 100, offset: 0, caption: [] }));
  const everyLine = textRows(runs.filter((run) => !used.has(run))).flatMap(textLines);
  const { notes, taken } = noteBlocks(page, everyLine, tables, pictures, style);
  const lines = everyLine.filter((line) => !taken.has(line)), figures = pictures.filter((figure) => !taken.has(figure));
  const content = [...lines, ...tables, ...notes];
  const occupied = content.length ? bounds(content) : { left: 0, top: 0, right: page.width, bottom: page.height };
  // Short pages must not look narrower than the document they belong to.
  const area = { ...occupied, left: Math.min(occupied.left, style.left), right: Math.max(occupied.right, Math.min(page.width, style.right)) };
  const obstacles = [...figures, ...tables, ...notes];
  const text = codeBlocks(paragraphs(lines, obstacles, area, style.leading));
  const prose = text.filter((block): block is TextBlock => block.kind === 'text');
  const code = text.filter((block) => block.kind === 'code');
  return arrange(attachCaptions([...lists(prose, [...obstacles, ...code], style), ...code, ...tables, ...notes, ...figures]), area, style);
}

// Document --------------------------------------------------------------------

interface DocumentStyle { body: number; leading: number; left: number; right: number }

function documentStyle(pages: PdfPageContent[]): DocumentStyle {
  const sizes = new Map<number, number>();
  const pitches = new Map<number, number>();
  const lefts: number[] = [], rights: number[] = [];
  for (const page of pages) {
    const lines = textRows(page.runs).flatMap(textLines);
    if (lines.length) {
      const box = bounds(lines);
      lefts.push(box.left);
      rights.push(box.right);
    }
    lines.forEach((line, index) => {
      const size = Math.round(line.size * 2) / 2;
      sizes.set(size, (sizes.get(size) ?? 0) + line.text.length);
      const previous = lines[index - 1];
      if (!previous || Math.abs(previous.size - line.size) > 0.5 || Math.abs(previous.left - line.left) > 3) return;
      const pitch = Math.round((line.baseline - previous.baseline) / line.size * 20) / 20;
      if (pitch >= 0.9 && pitch <= 2.4) pitches.set(pitch, (pitches.get(pitch) ?? 0) + line.text.length);
    });
  }
  const common = (counts: Map<number, number>, fallback: number) => [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
  return { body: common(sizes, 11), leading: common(pitches, 1.2), left: median(lefts, Infinity), right: median(rights, -Infinity) };
}

/** Returns the visual size of a heading, or 0 when the block is ordinary text. */
function headingScore(block: TextBlock, style: DocumentStyle): number {
  const text = block.lines.map((line) => line.text).join(' ');
  if (block.lines.length > 3 || text.length > 180 || !/\p{L}/u.test(text) || /[,;]$/.test(text) || block.lines[0].marker?.kind === 'bullet') return 0;
  const size = Math.max(...block.lines.map((line) => line.size));
  const ratio = size / style.body;
  const bold = block.lines.every((line) => line.bold);
  const sentence = /\.$/.test(text);
  if (ratio >= 1.15 && (bold || !sentence || ratio >= 1.4)) return size;
  if (!bold || sentence || block.lines[0].marker?.kind === 'letter') return 0;
  if (ratio >= 1.04) return size;
  if (ratio >= 0.7 && block.lines.length === 1 && text.length <= 70 && block.lines[0].color && !/[=:?]/.test(text)) return style.body;
  return ratio >= 0.95 && block.lines.length === 1 && text.length <= 70 && !/[=:?]/.test(text) && /^[\p{Lu}\d¿¡]/u.test(text) ? style.body : 0;
}

/** Decides the level of every heading from its size, its numbering and what surrounds it. */
function headingLevels(blocks: Block[], style: DocumentStyle): Map<TextBlock, number> {
  const sequence: { block?: TextBlock; score: number; text: string }[] = [];
  const visit = (items: Block[]) => items.forEach((block) => {
    if (block.kind === 'columns') { block.columns.forEach(visit); return; }
    const score = block.kind === 'text' ? headingScore(block, style) : 0;
    sequence.push(score && block.kind === 'text' ? { block, score, text: block.lines[0].text } : { score: 0, text: '' });
  });
  visit(blocks);
  const bySize = new Map<number, number>();
  let level = 0, reference = Infinity;
  for (const size of [...new Set(sequence.map((item) => item.score).filter(Boolean))].sort((x, y) => y - x)) {
    // Sizes that are almost equal belong to the same level.
    if (reference / size > 1.08) {
      level = level ? Math.min(4, level + 1) : size / style.body >= 1.6 ? 1 : 2;
      reference = size;
    }
    bySize.set(size, level);
  }
  // "5.1" and "5.2" are siblings even if the author gave them different sizes.
  const depth = (text: string) => /^\d+(?:\.\d+)+/.exec(text)?.[0].split('.').length ?? 0;
  const byDepth = new Map<number, number>();
  for (const { score, text } of sequence) {
    if (score && depth(text)) byDepth.set(depth(text), Math.min(byDepth.get(depth(text)) ?? 4, bySize.get(score)!));
  }
  const result = new Map<TextBlock, number>();
  sequence.forEach(({ block, score, text }, index) => {
    if (!block) return;
    let own = byDepth.get(depth(text)) ?? bySize.get(score)!;
    const previous = sequence[index - 1], next = sequence[index + 1];
    const above = previous?.block && result.get(previous.block);
    // A small line between the title and the first section is a subtitle.
    if (index === 1 && above === 1 && next?.score >= score && !depth(text)) own = 0;
    // An unnumbered heading right after a numbered one of the same size opens its content.
    else if (above === own && own < 4 && /^\d/.test(previous.text) && !/^\d/.test(text)) own++;
    result.set(block, own);
  });
  return result;
}

/** Drops running headers, footers and page numbers. */
function withoutFurniture(pages: PdfPageContent[]): PdfPageContent[] {
  const readable = pages.filter((page) => !page.scan).length;
  if (readable < 2) return pages;
  const found = new Map<string, number>();
  const required = Math.max(readable === 2 ? 2 : 3, Math.ceil(readable * 0.4));
  const candidates = pages.map((page) => {
    const entries: { key: string; run?: PdfRun[]; figure?: PdfFigure }[] = [];
    for (const row of textRows(page.runs)) {
      const line = lineFor(row);
      if (!line.text || (line.bottom > page.height * 0.09 && line.top < page.height * 0.91)) continue;
      const label = line.text.replace(/\d+/g, '#').toLowerCase();
      // With only two pages, repetition alone is weak evidence unless it is a page number.
      if (readable === 2 && !label.includes('#')) continue;
      entries.push({ key: `${Math.round(line.baseline / 6)}:${label}`, run: row });
    }
    for (const figure of page.figures) {
      if (readable === 2 || (figure.bottom > page.height * 0.16 && figure.top < page.height * 0.86)) continue;
      entries.push({ key: `figure:${[figure.left, figure.top, figure.right, figure.bottom].map((value) => Math.round(value / 4)).join()}`, figure });
    }
    new Set(entries.map((entry) => entry.key)).forEach((key) => found.set(key, (found.get(key) ?? 0) + 1));
    return entries;
  });
  return pages.map((page, index) => {
    const repeated = candidates[index].filter((entry) => found.get(entry.key)! >= required);
    if (!repeated.length) return page;
    const runs = new Set(repeated.flatMap((entry) => entry.run ?? []));
    const figures = new Set(repeated.map((entry) => entry.figure));
    return { ...page, runs: page.runs.filter((run) => !runs.has(run)), figures: page.figures.filter((figure) => !figures.has(figure)) };
  });
}

/** Rejoins paragraphs, lists and tables that a page break had split. */
function joinPages(pages: Block[][], style: DocumentStyle): Block[] {
  const result: Block[] = [];
  for (const blocks of pages) {
    const last = result.at(-1), first = blocks[0];
    let joined = false;
    if (last?.kind === 'text' && first?.kind === 'text' && !headingScore(last, style) && !headingScore(first, style)) {
      const end = last.lines.at(-1)!.text;
      joined = !first.lines[0].marker && !/[.:;!?…]["”»)]?$/.test(end) && /^[\p{Ll}\d(«“"]/u.test(first.lines[0].text) && Math.abs(last.lines[0].size - first.lines[0].size) < 1;
      if (joined) last.lines.push(...first.lines);
    } else if (last?.kind === 'list' && first?.kind === 'list' && last.ordered === first.ordered && Math.abs(last.left - first.left) < 8) {
      joined = !last.ordered || first.start === last.start + last.items.length;
      if (joined) { last.items.push(...first.items); last.lineCount += first.lineCount; }
    } else if (last?.kind === 'table' && first?.kind === 'table') {
      const a = last.data, b = first.data;
      const repeated = !a.headerless && !b.headerless && a.headers.join('\n') === b.headers.join('\n');
      joined = (repeated || Boolean(b.headerless)) && a.headers.length === b.headers.length && a.rows.length + b.rows.length <= TABLE_LIMITS.rows &&
        Boolean(a.columnWidths?.every((width, index) => Math.abs(width - (b.columnWidths?.[index] ?? 0)) < 4));
      if (joined) {
        const html = (data: EditorTableData) => data.rowHtml ?? data.rows.map((row) => row.map(() => ''));
        last.data = normalizeTableData({ ...a, rows: [...a.rows, ...b.rows], rowHtml: [...html(a), ...html(b)] });
      }
    }
    result.push(...(joined ? blocks.slice(1) : blocks));
  }
  return result;
}

/** Mixes the original widths with the amount of text, so short labels do not take half of the table. */
function readableWidths(data: EditorTableData): number[] {
  const { columnWidths } = data;
  const lengths = data.headers.map((header, column) => {
    const texts = [header, ...data.rows.map((row) => row[column])];
    const word = Math.max(...texts.flatMap((text) => text.split(/\s+/).map((part) => part.length)));
    return Math.max(word * 1.4, Math.sqrt(Math.max(...texts.map((text) => text.length)) * 12), 5);
  });
  const total = lengths.reduce((sum, value) => sum + value, 0);
  const original = columnWidths?.reduce((sum, value) => sum + value, 0) ?? 0;
  return lengths.map((value, index) => Math.round((value / total * (columnWidths ? 0.65 : 1) + (columnWidths ? columnWidths[index] / original * 0.35 : 0)) * 1000) / 10);
}

function codeText(lines: Line[]): string {
  const left = Math.min(...lines.map((line) => line.left));
  const widths = lines.flatMap((line) => line.runs.filter((run) => run.text.length > 1).map((run) => (run.right - run.left) / run.text.length));
  const character = Math.max(1, median(widths, 6));
  return lines.map((line, index) => {
    const previous = lines[index - 1];
    const blank = previous && line.baseline - previous.baseline > line.size * 2.1 ? '\n' : '';
    let text = '';
    for (const run of line.runs) text = text.padEnd(Math.round((run.left - left) / character)) + run.text;
    return blank + text.trimEnd();
  }).join('\n');
}

function renderList(list: ListBlock): string {
  const tag = list.ordered ? 'ol' : 'ul';
  const start = list.ordered && list.start !== 1 ? ` start="${list.start}"` : '';
  return `<${tag}${start}>${list.items.map((item) => `<li${item.done === undefined ? '>' : ` data-task="${item.done}"><input type="checkbox"${item.done ? ' checked' : ''}>`}${piecesHtml(inlinePieces(item.lines))}${item.children ? renderList(item.children) : ''}</li>`).join('')}</${tag}>`;
}

/** A note holds one paragraph, so what it says goes in lines. */
function noteLines(block: Block): string[] {
  if (block.kind === 'text') return [piecesHtml(inlinePieces(block.lines, false))];
  if (block.kind !== 'list') return [];
  return block.items.flatMap((item, index) => [
    (item.done === undefined ? block.ordered ? `${block.start + index}. ` : '• ' : item.done ? '☑ ' : '☐ ') + piecesHtml(inlinePieces(item.lines)),
    ...(item.children ? noteLines(item.children) : []),
  ]);
}

function render(blocks: Block[], style: DocumentStyle, levels: Map<TextBlock, number>): string {
  return blocks.map((block) => {
    switch (block.kind) {
      case 'list': return renderList(block);
      case 'table': return tableBlockHtml({ ...block.data, columnWidths: readableWidths(block.data) });
      case 'code': return `<pre data-language="plaintext"><code>${escapeHtml(codeText(block.lines))}</code></pre>`;
      case 'note': return `<div class="knote-callout knote-callout-plain" data-knote-callout="plain" data-empty="false" data-knote-color="${block.color}" style="--knote-callout-color:${block.color}"><p>${block.blocks.flatMap(noteLines).join('<br>')}</p></div>`;
      case 'columns': return `<div ${columnLayout(block.columns.length, block.widths)}>${block.columns.map((column) => columnHtml(render(column, style, levels))).join('')}</div>`;
      case 'figure': {
        const pieces = inlinePieces(block.caption, false);
        const alt = escapeHtml(piecesText(pieces) || 'Imagen del PDF');
        return `<figure class="knote-image-block" data-width="${block.width}" data-offset="${block.offset}"><img src="knote-asset:${block.asset}" data-asset-id="${block.asset}" alt="${alt}"><figcaption>${piecesHtml(pieces)}</figcaption></figure>`;
      }
      case 'text': {
        const level = levels.get(block);
        const align = block.align && !(level && level > 1) ? ` style="text-align:${block.align}"` : '';
        const pieces = inlinePieces(block.lines, false);
        if (!pieces.length) return '';
        // Headings already have their own weight; repeating it as formatting only gets in the way.
        return level ? `<h${level}${align}>${piecesHtml(pieces, { bold: true })}</h${level}>` : `<p${align}>${piecesHtml(pieces)}</p>`;
      }
    }
  }).join('');
}

/** Rebuilds a whole PDF as native KNote blocks. With `liftTitle`, the main title becomes the page title instead of a block. */
export function editablePdf(source: PdfPageContent[], liftTitle = false): { title: string; html: string } {
  const pages = withoutFurniture(source);
  const style = documentStyle(pages);
  const blocks = joinPages(pages.map((page) => pageBlocks(page, style)), style);
  const levels = headingLevels(blocks, style);
  const [first] = blocks;
  const isTitle = first?.kind === 'text' && levels.get(first) === 1 && [...levels.values()].filter((level) => level === 1).length === 1;
  const title = isTitle ? piecesText(inlinePieces(first.lines, false)) : '';
  return { title, html: render(liftTitle && isTitle ? blocks.slice(1) : blocks, style, levels) };
}
