import type { Content, ContentCanvas, ContentText, Style, TDocumentDefinitions } from 'pdfmake/interfaces';
import { fontRuns, loadFonts, type ReadFont } from './fonts';
import { INK } from './colors';

export interface Area { x: number; y: number; w: number; h: number }
export interface Sheet { page: number; width: number; height: number; /** Whether the box starts or ends on this page. */ first: boolean; last: boolean }
export interface BoxLook {
  fill?: string; stroke?: string; line?: number; radius?: number;
  /** Left, top, right and bottom. */
  pad?: [number, number, number, number];
  margin?: [number, number, number, number];
  /** Boxes with the same row are as tall as the tallest one. */
  row?: symbol;
  /** Anything else to draw under the content once its size is known. */
  draw?: (area: Area, sheet: Sheet) => Content[];
}
interface Position { pageNumber: number; left: number; top: number }
interface Mark extends ContentCanvas { positions?: Position[] }
interface Box { start: Mark; end: Mark; width: number; look: BoxLook }
interface Drawn { run: ContentText; text: string; size: number; color: string; bold: boolean; link?: string }
interface Marked { runs: ContentText[]; fill: string; size: number; link?: string }
export type TextStyle = Style & { link?: string };
export type Margins = [number, number, number, number];

// Links tell where a text ended up: the first pass gives one to whatever has something to draw behind it.
const GLYPH = 'https://glyph.knote.invalid/';
const MARKED = 'https://marked.knote.invalid/';
const mark = (): Mark => ({ canvas: [{ type: 'rect', x: 0, y: 0, w: 0, h: 0 }] });
type Block = Record<string, unknown>;
/** The room that the last thing of a list leaves under it, which inside a box only makes it look crooked. */
function tail(content: readonly Content[] | undefined): number {
  const last = content?.at(-1) as Block | undefined;
  if (!last || typeof last !== 'object') return 0;
  const own = Array.isArray(last.margin) ? Number(last.margin[3]) || 0 : 0;
  if (Array.isArray(last.stack)) return own + tail(last.stack as Content[]);
  const list = (last.ul ?? last.ol) as Content[] | undefined;
  if (Array.isArray(list)) return own + tail(list);
  if (Array.isArray(last.columns)) return own + Math.min(...(last.columns as Block[]).filter((column) => !(typeof column.width === 'number' && column.width <= 22)).map((column) => tail(column.stack as Content[] | undefined)), 99) % 99;
  return own;
}
const plain = (columns: Content[], gap: number, margin?: Margins): Content => ({ columns, columnGap: gap, ...(margin ? { margin } : {}) } as Content);

let measuring: CanvasRenderingContext2D | null | undefined;
const drawnFont = (size: number, bold: boolean) => `${bold ? 650 : 400} ${size}px "Inter Variable", system-ui, "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
function measure(text: string, size: number, bold: boolean): number {
  measuring ??= document.createElement('canvas').getContext('2d');
  if (!measuring) return size * 1.2;
  measuring.font = drawnFont(100, bold);
  return Math.max(size * .3, measuring.measureText(text).width * size / 100);
}

/**
 * What a document of KNote needs beyond pdfmake: rounded boxes that are as tall as what they hold, and characters
 * that no font has. Both have to know where things ended up, so the pages are laid out twice: the second time,
 * with everything that goes underneath.
 */
export class Paper {
  readonly fonts = new Set<string>();
  private readonly boxes: Box[] = [];
  private readonly drawn: Drawn[] = [];
  private readonly marked: Marked[] = [];

  text(text: string, style: TextStyle = {}): ContentText[] {
    if (typeof style.background === 'string') {
      const { background, link, ...rest } = style;
      const runs = this.text(text, rest).map((run) => run.link ? run : { ...run, link: MARKED + this.marked.length });
      this.marked.push({ runs, fill: background, size: typeof style.fontSize === 'number' ? style.fontSize : 10.5, link });
      return runs;
    }
    return fontRuns(text, style, (value, look) => {
      const size = typeof look.fontSize === 'number' ? look.fontSize : 10.5;
      const run: ContentText = { text: '\u200b', fontSize: size, characterSpacing: measure(value, size, Boolean(look.bold || look.font === 'Display')), noWrap: true, link: GLYPH + this.drawn.length };
      this.drawn.push({ run, text: value, size, color: typeof look.color === 'string' ? look.color : INK, bold: Boolean(look.bold || look.font === 'Display'), link: look.link });
      return run;
    }, this.fonts);
  }

  /** `width` is all it takes; what it holds gets the rest after the padding. */
  box(content: Content[], width: number, look: BoxLook): Content {
    const [left, top, right, bottom] = look.pad ?? [14, 12, 14, 12];
    const box: Box = { start: mark(), end: mark(), width, look };
    this.boxes.push(box);
    return { stack: [box.start, { stack: content, margin: [left, top, right, bottom - tail(content)] }, box.end], margin: look.margin ?? [0, 0, 0, 0] };
  }

  /** Things of the same width, side by side in as many rows as needed. No row is cut by the end of a page. */
  grid(cells: ((width: number, row: symbol) => Content)[], width: number, columns: number, gap = 10): Content[] {
    const own = (width - gap * (columns - 1)) / columns;
    const rows: Content[] = [];
    for (let at = 0; at < cells.length; at += columns) {
      const row = Symbol('row');
      const content = cells.slice(at, at + columns).map((cell) => ({ width: own, stack: [cell(own, row)] }));
      rows.push({ ...plain(content, gap, [0, 0, 0, at + columns < cells.length ? gap : 0]) as object, unbreakable: true } as Content);
    }
    return rows;
  }

  private areas(margins: Margins, page: number, size: { width: number; height: number }): Content[] {
    const ends = new Map<symbol, { page: number; top: number }>();
    const placed = this.boxes.flatMap((box) => {
      const [start, end] = [box.start.positions?.[0], box.end.positions?.[0]];
      if (!start || !end) return [];
      const { row } = box.look;
      const known = row && ends.get(row);
      if (row && (!known || end.pageNumber > known.page || (end.pageNumber === known.page && end.top > known.top))) ends.set(row, { page: end.pageNumber, top: end.top });
      return [{ ...box, start, end }];
    });
    return placed.flatMap(({ start, end, width, look }) => {
      let finish = (look.row && ends.get(look.row)) ?? { page: end.pageNumber, top: end.top };
      // When only the edge did not fit, the box ends where its content does.
      if (finish.page > start.pageNumber && finish.top - margins[1] <= (look.pad?.[3] ?? 12) + 3) finish = { page: finish.page - 1, top: size.height - margins[3] + 8 };
      if (page < start.pageNumber || page > finish.page) return [];
      const [first, last] = [page === start.pageNumber, page === finish.page];
      const y = first ? start.top : margins[1] - 8;
      const area: Area = { x: start.left, y, w: width, h: (last ? finish.top : size.height - margins[3] + 8) - y };
      if (area.h < 1) return [];
      return [{ area, look, sheet: { page, ...size, first, last } }];
    }).sort((left, right) => right.area.w * right.area.h - left.area.w * left.area.h).flatMap(({ area, look, sheet }): Content[] => {
      const line = look.stroke ? look.line ?? .75 : 0;
      const shape: Content[] = look.fill || look.stroke ? [at({ canvas: [{
        type: 'rect', x: line / 2, y: line / 2, w: area.w - line, h: area.h - line, r: Math.min(look.radius ?? 9, area.h / 2, area.w / 2),
        ...(look.fill ? { color: look.fill } : {}), ...(look.stroke ? { lineColor: look.stroke, lineWidth: line } : {}),
      }] }, area.x, area.y)] : [];
      return [...shape, ...look.draw?.(area, sheet) ?? []];
    });
  }

  /** What goes right behind the letters of each page: highlights, and the characters that no font has. */
  private async glyphs(file: Uint8Array): Promise<Map<number, Content[]>> {
    const pages = new Map<number, Content[]>();
    if (!this.drawn.length && !this.marked.length) return pages;
    const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist');
    if (!GlobalWorkerOptions.workerSrc) GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
    const task = getDocument({ data: file.slice() });
    try {
      const pdf = await task.promise;
      for (let number = 1; number <= pdf.numPages; number += 1) {
        const page = await pdf.getPage(number);
        const { height } = page.getViewport({ scale: 1 });
        const strips: (Area & { id: number })[] = [];
        for (const { url, unsafeUrl, rect } of await page.getAnnotations() as { url?: string; unsafeUrl?: string; rect: number[] }[]) {
          const address = url ?? unsafeUrl;
          if (address?.startsWith(MARKED)) {
            const id = Number(address.slice(MARKED.length)), size = this.marked[id]?.size, top = height - Math.max(rect[1], rect[3]), last = strips.at(-1);
            if (!size) continue;
            // Each word comes on its own; those of a line are one strip.
            if (last?.id === id && Math.abs(last.y - top) < 1 && rect[0] - last.x - last.w < 2) last.w = rect[2] - last.x;
            else strips.push({ id, x: rect[0], y: top, w: rect[2] - rect[0], h: size * 1.3 });
            continue;
          }
          const glyph = address?.startsWith(GLYPH) ? this.drawn[Number(address.slice(GLYPH.length))] : undefined;
          const image = glyph && picture(glyph);
          if (!image) continue;
          const list = pages.get(number) ?? [];
          list.push(at({ image: image.source, width: image.width, height: image.height }, rect[0], height - Math.max(rect[1], rect[3])));
          pages.set(number, list);
        }
        if (strips.length) pages.set(number, [...strips.map(({ id, x, y, w, h }) => at({ canvas: [{ type: 'rect', x: 0, y: 0, w: w + 4, h, r: 3, color: this.marked[id].fill }] }, x - 2, y - h * .06)), ...pages.get(number) ?? []]);
      }
    } finally { await task.destroy(); }
    return pages;
  }

  async print(definition: TDocumentDefinitions & { pageMargins: Margins; pageSize: { width: number; height: number } }, reader?: ReadFont): Promise<Uint8Array> {
    const [{ default: pdfMake }, { fonts, files }] = await Promise.all([import('pdfmake/build/pdfmake'), loadFonts(this.fonts, reader)]);
    pdfMake.addVirtualFileSystem(Object.fromEntries(Object.entries(files).map(([name, data]) => [name, { data: data, encoding: 'binary' }])) as never);
    pdfMake.addFonts(fonts as never);
    const make = async (extra: Partial<TDocumentDefinitions> = {}) => new Uint8Array(await pdfMake.createPdf({ ...definition, ...extra }).getBuffer());
    const draft = await make();
    if (!this.boxes.length && !this.drawn.length && !this.marked.length) return draft;
    const glyphs = await this.glyphs(draft);
    for (const { run, link } of this.drawn) { if (link) run.link = link; else delete run.link; }
    for (const { runs, link } of this.marked) for (const run of runs) if (run.link?.startsWith(MARKED)) { if (link) run.link = link; else delete run.link; }
    // The second pass moves the marks again, so everything is worked out before it begins.
    const last = Math.max(0, ...this.boxes.map((box) => box.end.positions?.[0]?.pageNumber ?? 0), ...glyphs.keys());
    const under = Array.from({ length: last }, (_, index) => [...this.areas(definition.pageMargins, index + 1, definition.pageSize), ...glyphs.get(index + 1) ?? []]);
    return make({ background: (page) => under[page - 1]?.length ? { stack: under[page - 1] } : null });
  }
}

/** Puts something at a point of the page. */
export const at = (content: Content, x: number, y: number): Content => ({ ...content as object, absolutePosition: { x, y } } as Content);

function picture({ text, size, color, bold }: Drawn): { source: string; width: number; height: number } | null {
  const scale = 5, width = measure(text, size, bold), height = size * 1.35;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.scale(scale, scale);
  context.font = drawnFont(size, bold);
  context.fillStyle = color;
  context.fillText(text, 0, size * .97);
  return { source: canvas.toDataURL('image/png'), width, height };
}
