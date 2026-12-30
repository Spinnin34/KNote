import { getDocument, GlobalWorkerOptions, OPS, PasswordResponses, Util } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy, PDFPageProxy, TextContent } from 'pdfjs-dist/types/src/display/api';
import { RICH_PREFIX, safeFontSize } from '@/components/block-editor/content';
import type { WorkspacePage } from '@/domain/workspace/types';
import { deleteBlockImage, retainBlockImage, saveBlockImage } from './block-images';
import { bounds, bulletRuns, editablePdf, overlaps, pdfGraphics, taskRuns, type PdfBox, type PdfFigure, type PdfPageContent, type PdfRun } from './pdf-layout';
import { readSource, SOURCE_NAME, type PageSource } from './pdf/source';

GlobalWorkerOptions.workerSrc = workerUrl;

export interface ImportedPdf { title: string; content: string; scannedPages: number; /** The page itself, when the PDF was made by KNote and carries it. */ page?: WorkspacePage }

export interface ImportOptions {
  preserveLayout: boolean;
  liftTitle: boolean;
  /** Asks for the password of a protected file. `wrong` when the last one did not open it. */
  password?: (wrong: boolean) => Promise<string>;
}

async function pageInside(pdf: PDFDocumentProxy): Promise<PageSource | null> {
  try {
    for (const [id, file] of await pdf.getAttachments() ?? []) {
      if (file.filename !== SOURCE_NAME) continue;
      const content = await pdf.getAttachmentContent(id);
      if (content) return readSource(content);
    }
  } catch { /* What can be seen in the file is still worth converting. */ }
  return null;
}

interface PdfFont { name?: string; bold?: boolean; black?: boolean; italic?: boolean; isMonospace?: boolean }
interface PdfLink extends PdfBox { url: string }
interface PdfAnnotation { subtype?: string; url?: string; rect?: number[] }

async function pageLinks(page: PDFPageProxy): Promise<PdfLink[]> {
  const viewport = page.getViewport({ scale: 1 });
  const annotations = await page.getAnnotations() as PdfAnnotation[];
  return annotations.flatMap(({ subtype, url, rect }) => {
    if (subtype !== 'Link' || !url || !/^(?:https?:|mailto:)/i.test(url) || rect?.length !== 4) return [];
    const [x1, y1] = viewport.convertToViewportPoint(rect[0], rect[1]);
    const [x2, y2] = viewport.convertToViewportPoint(rect[2], rect[3]);
    return [{ url, left: Math.min(x1, x2), right: Math.max(x1, x2), top: Math.min(y1, y2), bottom: Math.max(y1, y2) }];
  });
}

/** PDF.js may return a whole line as one run, so a link can cover only some of its words. */
function splitLinks(run: PdfRun, links: PdfLink[]): PdfRun[] {
  const middle = run.baseline - run.size * 0.3;
  const matches = links.filter((box) => middle >= box.top && middle <= box.bottom && box.left < run.right - 1 && box.right > run.left + 1);
  if (!matches.length) return [run];
  const words = run.text.match(/\s+|\S+/g) ?? [];
  const character = (run.right - run.left) / run.text.length;
  const pieces: PdfRun[] = [];
  let position = 0;
  for (const word of words) {
    const left = run.left + position * character, right = left + word.length * character;
    position += word.length;
    const center = (left + right) / 2;
    const href = matches.find((box) => center >= box.left && center <= box.right)?.url;
    const last = pieces.at(-1);
    if (last && last.href === href) { last.text += word; last.right = right; }
    else pieces.push({ ...run, text: word, left, right, href });
  }
  return pieces;
}

function textRuns(page: PDFPageProxy, content: TextContent, links: PdfLink[]): PdfRun[] {
  const viewport = page.getViewport({ scale: 1 });
  const fonts = new Map<string, { bold: boolean; italic: boolean; mono: boolean }>();
  return content.items.flatMap((item) => {
    if (!('str' in item) || !item.str) return [];
    const [a, b, c, d, x, baseline] = Util.transform(viewport.transform, item.transform);
    const size = safeFontSize(String(Math.round(Math.hypot(c, d) * 10) / 10)) ?? 11;
    const height = Math.hypot(c, d) || Math.abs(item.height) || size;
    const style = content.styles[item.fontName];
    let font = fonts.get(item.fontName);
    if (!font) {
      const obj: PdfFont | undefined = page.commonObjs.has(item.fontName) ? page.commonObjs.get(item.fontName) : undefined;
      const name = obj?.name ?? '';
      font = {
        // pdfmake uses Roboto Medium for its bold face.
        bold: Boolean(obj?.bold || obj?.black || /bold|black|heavy|demi|roboto[-_, ]?medium/i.test(name)),
        italic: Boolean(obj?.italic || /italic|oblique|slanted/i.test(name)),
        mono: Boolean(obj?.isMonospace || style?.fontFamily === 'monospace' || /mono|courier|consolas|menlo/i.test(name)),
      };
      fonts.set(item.fontName, font);
    }
    const advance = Math.abs(item.width * viewport.scale);
    const horizontal = Math.abs(a) >= Math.abs(b);
    const left = horizontal && a < 0 ? x - advance : x;
    const right = left + (horizontal ? advance : height);
    return splitLinks({
      text: item.str, ...font, baseline, size, rtl: item.dir === 'rtl',
      left, right,
      top: baseline - height * (style?.ascent || 0.85),
      bottom: baseline + height * Math.abs(style?.descent || 0.2),
    }, links);
  });
}

function imageBoxes(coords: ArrayLike<number> | undefined, width: number, height: number): PdfBox[] {
  const result: PdfBox[] = [];
  if (!coords) return result;
  for (let i = 0; i + 5 < coords.length && result.length < 100; i += 6) {
    const [x1, y1, x2, y2, x3, y3] = Array.from({ length: 6 }, (_, offset) => coords[i + offset]);
    const x4 = x2 + x3 - x1, y4 = y2 + y3 - y1;
    const box = {
      left: Math.max(0, Math.min(x1, x2, x3, x4) * width), right: Math.min(width, Math.max(x1, x2, x3, x4) * width),
      top: Math.max(0, Math.min(y1, y2, y3, y4) * height), bottom: Math.min(height, Math.max(y1, y2, y3, y4) * height),
    };
    if (box.right - box.left < 4 || box.bottom - box.top < 4) continue;
    if (result.some((other) => Math.abs(other.left - box.left) < 1 && Math.abs(other.top - box.top) < 1 &&
      Math.abs(other.right - box.right) < 1 && Math.abs(other.bottom - box.bottom) < 1)) continue;
    result.push(box);
  }
  return mergeTiles(result);
}

/** Some producers slice one picture into strips; put it back together. */
function mergeTiles(boxes: PdfBox[]): PdfBox[] {
  const result = [...boxes];
  for (let i = 0; i < result.length; i++) {
    for (let j = i + 1; j < result.length; j++) {
      const a = result[i], b = result[j];
      const sameX = Math.abs(a.left - b.left) < 1.5 && Math.abs(a.right - b.right) < 1.5;
      const sameY = Math.abs(a.top - b.top) < 1.5 && Math.abs(a.bottom - b.bottom) < 1.5;
      const union = bounds([a, b]);
      const inside = [a, b].some((box) => Math.abs(union.left - box.left) < 1 && Math.abs(union.right - box.right) < 1 && Math.abs(union.top - box.top) < 1 && Math.abs(union.bottom - box.bottom) < 1);
      if (!inside && !((sameX || sameY) && overlaps(a, b, 1.5))) continue;
      result[i] = union;
      result.splice(j, 1);
      i = -1;
      break;
    }
  }
  return result;
}

/** Reads the color of each run from the rendered page and keeps the ones that carry meaning. */
function withColors(runs: PdfRun[], canvas: HTMLCanvasElement, scale: number): PdfRun[] {
  const context = canvas.getContext('2d');
  if (!context) return runs;
  return runs.map((run) => {
    if (!/[\p{L}\p{N}]/u.test(run.text)) return run;
    const x = Math.max(0, Math.floor(run.left * scale)), y = Math.max(0, Math.floor((run.baseline - run.size * 0.7) * scale));
    const width = Math.min(canvas.width - x, Math.ceil(Math.min(run.right - run.left, run.size * 12) * scale)), height = Math.min(canvas.height - y, Math.ceil(run.size * 0.7 * scale));
    if (width < 2 || height < 2) return run;
    const { data } = context.getImageData(x, y, width, height);
    const dark: number[][] = [];
    let light = 0;
    for (let i = 0; i < data.length; i += 4) {
      const brightness = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
      if (brightness > 215) light++;
      else dark.push([brightness, data[i], data[i + 1], data[i + 2]]);
    }
    // Light text on a dark fill has no equivalent on the page background; the strip above the letters shows the fill.
    const above = context.getImageData(x, Math.max(0, Math.floor((run.baseline - run.size * 0.95) * scale)), width, 1).data;
    let paper = 0;
    for (let i = 0; i < above.length; i += 4) if (Math.min(above[i], above[i + 1], above[i + 2]) > 200) paper++;
    if (!dark.length || light < data.length / 4 * 0.3 || paper < width * 0.6) return run;
    const core = dark.sort((a, b) => a[0] - b[0]).slice(0, Math.max(1, Math.ceil(dark.length * 0.25)));
    const color = accentColor([1, 2, 3].map((channel) => core.reduce((sum, pixel) => sum + pixel[channel], 0) / core.length));
    return color ? { ...run, color } : run;
  });
}

/** Moves a color to a brightness that stays readable on both the light and the dark theme. */
export function accentColor(rgb: number[]): string | undefined {
  if (Math.max(...rgb) - Math.min(...rgb) < 28) return;
  const gray = (rgb[0] + rgb[1] + rgb[2]) / 3;
  // Dark inks look dull once lightened, so recover some saturation.
  const vivid = rgb.map((value) => Math.min(255, Math.max(0, gray + (value - gray) * 1.3)));
  const linear = vivid.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
  const luminance = (color: number[]) => color[0] * 0.2126 + color[1] * 0.7152 + color[2] * 0.0722;
  const target = 0.215;
  let result = linear.map((value) => value * target / Math.max(0.001, luminance(linear)));
  if (Math.max(...result) > 1) {
    const peak = Math.max(...result);
    result = result.map((value) => value / peak);
    const missing = (target - luminance(result)) / (1 - luminance(result));
    result = result.map((value) => value + (1 - value) * Math.max(0, missing));
  }
  return '#' + result.map((value) => Math.round(Math.min(1, value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055) * 255).toString(16).padStart(2, '0')).join('');
}

/** Finds the useful part of a picture: no blank margins nor slivers of neighboring text left by the original crop. */
export function trimmedArea(pixels: Uint8ClampedArray, width: number, height: number): PdfBox {
  const whole = { left: 0, top: 0, right: width, bottom: height };
  const rows = new Uint32Array(height), columns = new Uint32Array(width);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 238) { rows[y]++; columns[x]++; }
    }
  }
  function limits(ink: Uint32Array): [number, number] {
    const size = ink.length;
    const edge = (at: (index: number) => number): number => {
      let index = 0;
      while (index < size && !at(index)) index++;
      let end = index;
      while (end < size && at(end)) end++;
      let next = end;
      while (next < size && !at(next)) next++;
      // A thin strip touching the border and separated from the rest is debris.
      return index <= size * 0.01 && end <= size * 0.04 && next - end >= Math.max(3, size * 0.012) && next < size * 0.4 ? next : index;
    };
    return [edge((index) => ink[index]), size - edge((index) => ink[size - 1 - index])];
  }
  const [top, bottom] = limits(rows);
  const [left, right] = limits(columns);
  if (right - left < width * 0.3 || bottom - top < height * 0.3) return whole;
  // Photographs reach their borders and need no padding.
  const pad = Math.round(Math.max(width, height) * 0.025);
  return { left: left ? Math.max(0, left - pad) : 0, top: top ? Math.max(0, top - Math.min(pad, top > height * 0.04 ? pad : 2)) : 0, right: Math.min(width, right + pad), bottom: Math.min(height, bottom + pad) };
}

function jpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(
    (blob) => blob ? resolve(blob) : reject(new Error('No se pudo guardar una imagen del PDF.')), 'image/jpeg', 0.92,
  ));
}

function trimBox(canvas: HTMLCanvasElement, box: PdfBox, scale: number): PdfBox {
  const context = canvas.getContext('2d');
  const x = Math.floor(box.left * scale), y = Math.floor(box.top * scale);
  const width = Math.floor(box.right * scale) - x, height = Math.floor(box.bottom * scale) - y;
  if (!context || width < 60 || height < 60) return box;
  const area = trimmedArea(context.getImageData(x, y, width, height).data, width, height);
  return { left: (x + area.left) / scale, top: (y + area.top) / scale, right: (x + area.right) / scale, bottom: (y + area.bottom) / scale };
}

async function cropImage(canvas: HTMLCanvasElement, original: PdfBox, scale: number): Promise<{ blob: Blob; box: PdfBox }> {
  const box = trimBox(canvas, original, scale);
  const crop = document.createElement('canvas');
  const left = Math.floor(box.left * scale), top = Math.floor(box.top * scale);
  crop.width = Math.max(1, Math.ceil(box.right * scale) - left);
  crop.height = Math.max(1, Math.ceil(box.bottom * scale) - top);
  try {
    const context = crop.getContext('2d');
    if (!context) throw new Error('No se pudo preparar una imagen del PDF.');
    context.drawImage(canvas, left, top, crop.width, crop.height, 0, 0, crop.width, crop.height);
    return { blob: await jpeg(crop), box };
  } finally { crop.width = crop.height = 0; }
}

function imageHtml(asset: string, alt: string): string {
  return `<figure class="knote-image-block"><img src="knote-asset:${asset}" data-asset-id="${asset}" alt="${alt}"><figcaption></figcaption></figure>`;
}

async function convertPage(
  page: PDFPageProxy, preserveLayout: boolean, signal: AbortSignal, storeImage: (blob: Blob) => Promise<string>,
): Promise<{ content: PdfPageContent; reference: string }> {
  const original = page.getViewport({ scale: 1 });
  const scale = Math.min(4, 2200 / Math.max(original.width, original.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const graphics = document.createElement('canvas');
  try {
    // The print intent does not wait for animation frames, so it is much faster and works in background tabs.
    const render = page.render({ canvas, viewport, intent: 'print', recordImages: true, background: 'white' });
    const [text, operators, links] = await Promise.all([page.getTextContent(), page.getOperatorList({ intent: 'print' }), pageLinks(page), render.promise]);
    signal.throwIfAborted();
    let runs = textRuns(page, text, links);
    const size = { width: original.width, height: original.height };
    if (!runs.some((run) => run.text.trim())) {
      return { content: { ...size, runs: [], figures: [], rules: [], scan: await storeImage(await jpeg(canvas)) }, reference: '' };
    }
    const images = imageBoxes(render.imageCoordinates, original.width, original.height);
    const coversPage = (box: PdfBox) => box.right - box.left > original.width * 0.88 && box.bottom - box.top > original.height * 0.84;
    const hasScanWithText = images.some(coversPage);
    const textInside = (box: PdfBox) => runs.filter((run) => run.text.trim() && overlaps(run, box, -2));
    // Only text that lies completely inside a picture can be one of its labels; anything else is prose and must survive.
    const isLabelled = (box: PdfBox) => {
      const labels = textInside(box);
      return labels.reduce((sum, run) => sum + run.text.length, 0) <= 240 &&
        labels.every((run) => run.left >= box.left - 3 && run.right <= box.right + 3 && run.baseline >= box.top - 3 && run.baseline <= box.bottom + 3);
    };
    const { rules, drawings, dots, panels, checks } = pdfGraphics(operators, original.transform, size);
    // Diagrams keep their labels inside the picture instead of scattering them over the page.
    const diagrams = hasScanWithText ? [] : drawings.filter(isLabelled).map((box) => {
      const whole = bounds([box, ...textInside({ left: box.left - 8, top: box.top - 8, right: box.right + 8, bottom: box.bottom + 8 }).filter((run) => run.text.length <= 30)]);
      return { left: Math.max(0, whole.left - 2), top: Math.max(0, whole.top - 2), right: Math.min(original.width, whole.right + 2), bottom: Math.min(original.height, whole.bottom + 2) };
    });
    const boxes = [...diagrams, ...images.filter((box) => !coversPage(box) && (box.right - box.left >= 14 || box.bottom - box.top >= 14) &&
      !diagrams.some((diagram) => overlaps(box, diagram)))];
    const labelled = boxes.filter((box) => diagrams.includes(box) || (box.right - box.left > 100 && box.bottom - box.top > 60 && textInside(box).length > 0 && isLabelled(box)));
    const inside = new Set(labelled.flatMap(textInside).filter((run) => labelled.some((box) => run.left >= box.left - 3 && run.right <= box.right + 3)));
    const remaining = runs.filter((run) => !inside.has(run));
    if (boxes.some((box) => !labelled.includes(box) && textInside(box).length)) {
      graphics.width = canvas.width;
      graphics.height = canvas.height;
      await page.render({
        canvas: graphics, viewport, intent: 'print', background: 'white',
        operationsFilter: (index, list) => list.fnArray[index] !== OPS.showText && list.fnArray[index] !== OPS.showSpacedText,
      }).promise;
    }
    const figures: PdfFigure[] = [];
    for (const box of boxes) {
      signal.throwIfAborted();
      const source = graphics.width === canvas.width && !labelled.includes(box) && textInside(box).length ? graphics : canvas;
      const crop = await cropImage(source, box, scale);
      figures.push({ ...crop.box, asset: await storeImage(crop.blob) });
    }
    runs = [...withColors(remaining, canvas, scale), ...bulletRuns(dots.filter((dot) => !boxes.some((box) => overlaps(dot, box))), remaining), ...taskRuns(checks.filter((check) => !boxes.some((box) => overlaps(check, box))), remaining)];
    const reference = preserveLayout || hasScanWithText ? await storeImage(await jpeg(canvas)) : '';
    return {
      content: { ...size, runs, figures, panels, rules: rules.filter((rule) => !diagrams.some((box) => rule.horizontal
        ? rule.axis > box.top && rule.axis < box.bottom && rule.from < box.right && rule.to > box.left
        : rule.axis > box.left && rule.axis < box.right && rule.from < box.bottom && rule.to > box.top)) },
      reference,
    };
  } finally {
    canvas.width = canvas.height = graphics.width = graphics.height = 0;
    page.cleanup();
  }
}

export async function importPdf(
  file: File, signal: AbortSignal, { preserveLayout, liftTitle, password }: ImportOptions, progress: (current: number, total: number) => void,
  accept: (document: ImportedPdf) => void,
): Promise<void> {
  signal.throwIfAborted();
  const data = new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  const resources = new URL(import.meta.env.BASE_URL + 'pdf-resources/', location.origin).href;
  const task = getDocument({
    data, cMapUrl: resources + 'cmaps/', cMapPacked: true, standardFontDataUrl: resources + 'standard_fonts/',
    wasmUrl: resources + 'wasm/', iccUrl: resources + 'iccs/', useSystemFonts: true, fontExtraProperties: true,
  });
  if (password) task.onPassword = (open: (value: string) => void, reason: number) => {
    void password(reason === PasswordResponses.INCORRECT_PASSWORD).then(open, () => {});
  };
  let destruction: Promise<void> | undefined;
  const destroy = () => destruction ??= task.destroy();
  const abort = () => { void destroy().catch(() => {}); };
  signal.addEventListener('abort', abort, { once: true });
  const retained = new Map<string, () => void>();
  let committed = false;
  async function storeImage(blob: Blob): Promise<string> {
    signal.throwIfAborted();
    const id = crypto.randomUUID();
    retained.set(id, retainBlockImage(id));
    return saveBlockImage(blob, id);
  }
  try {
    const pdf = await task.promise;
    const source = await pageInside(pdf);
    if (source) {
      let text = JSON.stringify(source.page);
      // The pictures are new here, so that they never replace those of another page.
      for (const { id, blob } of source.assets) if (text.includes(id)) text = text.replaceAll(id, await storeImage(blob));
      const page = JSON.parse(text) as WorkspacePage;
      signal.throwIfAborted();
      accept({ title: page.title, content: page.content, scannedPages: 0, page });
      committed = true;
      return;
    }
    const pages: PdfPageContent[] = [];
    let references = '';
    for (let n = 1; n <= pdf.numPages; n++) {
      signal.throwIfAborted();
      progress(n, pdf.numPages);
      const page = await convertPage(await pdf.getPage(n), preserveLayout, signal, storeImage);
      pages.push(page.content);
      if (page.reference) references += `<details class="knote-pdf-reference"><summary>Original de la página ${n}</summary><div>${imageHtml(page.reference, `Página ${n} del PDF`)}</div></details>`;
    }
    const converted = editablePdf(pages, liftTitle);
    const content = RICH_PREFIX + (converted.html || '<p><br></p>') + references;
    if (content.length > 2_000_000) throw new Error('El texto supera el tamaño de una página de KNote. Divide el PDF e inténtalo de nuevo.');
    // Repeated logos and other discarded pictures must not stay in storage.
    for (const [id, release] of retained) {
      if (content.includes(id)) continue;
      release();
      retained.delete(id);
      await deleteBlockImage(id);
    }
    const scannedPages = pages.filter((page) => page.scan).length;
    signal.throwIfAborted();
    accept({ title: (liftTitle && converted.title || file.name.replace(/\.pdf$/i, '')).replace(/\s+/g, ' ').trim().slice(0, 500) || 'Documento importado', content, scannedPages });
    committed = true;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof Error && error.name === 'PasswordException') throw new Error('El PDF está protegido. Importa una copia desbloqueada.', { cause: error });
    if (error instanceof Error && error.name === 'InvalidPDFException') throw new Error('El archivo no es un PDF legible.', { cause: error });
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
    for (const release of retained.values()) release();
    if (!committed) await Promise.allSettled(Array.from(retained.keys(), deleteBlockImage));
    await destroy().catch(() => {});
  }
}
