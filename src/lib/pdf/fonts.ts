import type { ContentText, Style } from 'pdfmake/interfaces';

/**
 * The letters of KNote on paper. Inter comes in one file for each script, so a text is cut into pieces that
 * one file can write whole. What no file has (emoji, Arabic, Chinese…) is drawn as a picture.
 */
type Script = 'latin' | 'ext' | 'greek' | 'cyrillic' | 'symbols';
type FontFile = 'text' | 'heavy' | 'italic' | 'heavyItalic';

// Measured from the files themselves.
const COVERAGE: Record<Script, string> = {
  latin: '20-7e a0-ac ae-ff 131 152-153 2c6 2da 2dc 200b 2013-2014 2018-201a 201c-201e 2022 2026 2032-2033 2039-203a 2044 20ac 2122 2191 2193 2212',
  ext: '100-130 132-148 14a-151 154-17f 18f 192 1a0-1a1 1af-1b0 1cd-1ce 1e6-1e7 1ea-1eb 1fc-1ff 218-21b 1e80-1e85 1e9e 1ef2-1ef9 2020 20ab 20ae 20bd 20bf 2113',
  greek: '384-38a 38c 38e-3a1 3a3-3cf',
  cyrillic: '401-40c 40e-44f 451-45c 45e-45f 490-491 2116',
  symbols: '2010-2011 2015 2017 201b 2021 2030 203c 203e 207f 20a3-20a4 20a7 2105 2126 212e 215b-215e 2190-2195 21a8 2202 2206 220f 2211 2215 2219-221a 221e-221f 2229 222b 2248 2260-2261 2264-2265 2302 2310 2320-2321 2500 2502 250c 2510 2514 2518 251c 2524 252c 2534 253c 2550-256c 2580 2584 2588 258c 2590-2593 25a0-25a1 25aa-25ac 25b2 25ba 25bc 25c4 25ca-25cb 25cf 25d8-25d9 25e6 2640 2642 2660 2663 2665-2666 266a-266b fb01-fb02',
};
const RANGES = (Object.entries(COVERAGE) as [Script, string][]).map(([script, list]) => ({
  script, ranges: list.split(' ').map((range) => range.split('-').map((value) => Number.parseInt(value, 16))).map(([from, to = from]) => [from, to] as const),
}));
/** They change what is before them, or cannot be seen. */
const INVISIBLE = /^(?:[\u00ad\u2028-\u202e\u2060-\u2064\ufeff]|\u200c|\u200d|\u200e|\u200f|\ufe0e)$/;
const SAME: Record<string, string> = { '\u2002': ' ', '\u2003': ' ', '\u2007': '\u00a0', '\u2009': ' ', '\u200a': ' ', '\u202f': '\u00a0', '\t': '    ', '‐': '-', '‑': '-', '−': '−' };
const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁱ', LOWERED = '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎', PLAIN = '0123456789+−=()i';

function scriptOf(cluster: string): Script | null {
  const codes = [...cluster].map((character) => character.codePointAt(0)!);
  return RANGES.find(({ ranges }) => codes.every((code) => ranges.some(([from, to]) => code >= from && code <= to)))?.script ?? null;
}
const clusters = (text: string): string[] => typeof Intl.Segmenter === 'function' ? Array.from(new Intl.Segmenter('es', { granularity: 'grapheme' }).segment(text), (item) => item.segment) : [...text];

export type TextPiece = { text: string; script: Script | null; raised?: 'sup' | 'sub' };
/** Cuts a text by the file that writes each part. `null` means that it has to be drawn. */
export function textPieces(text: string): TextPiece[] {
  const pieces: TextPiece[] = [];
  for (const original of clusters(text.normalize('NFC'))) {
    if (original === '\n' || original === '\r\n') { pieces.push({ text: '\n', script: 'latin' }); continue; }
    if (INVISIBLE.test(original)) continue;
    let cluster = SAME[original] ?? original;
    const [up, down] = [RAISED.indexOf(cluster), LOWERED.indexOf(cluster)];
    const raised = up >= 0 && !'¹²³'.includes(cluster) ? 'sup' : down >= 0 ? 'sub' : undefined;
    if (raised) cluster = PLAIN[raised === 'sup' ? up : down];
    const last = pieces.at(-1);
    // Spaces and signs go with the letters next to them, so that words are not cut.
    const script = last?.script && last.raised === raised && RANGES.find((item) => item.script === last.script)!.ranges.some(([from, to]) => [...cluster].every((character) => character.codePointAt(0)! >= from && character.codePointAt(0)! <= to)) ? last.script : scriptOf(cluster);
    if (last && last.text !== '\n' && last.script === script && last.raised === raised && (script || !/\s/.test(cluster) && !/[\u2e80-\u9fff\uac00-\ud7af]|\p{Extended_Pictographic}/u.test(cluster + last.text))) last.text += cluster;
    else pieces.push({ text: cluster, script, ...(raised ? { raised } : {}) });
  }
  return pieces;
}
export const isDrawable = (text: string): boolean => textPieces(text).every((piece) => piece.script);

const familyFor = (family: string, script: Script): string => script === 'symbols' ? 'Symbols' : script === 'latin' ? family : `${family}-${script}`;

export type Word = (text: string, style: Style & { link?: string }) => ContentText;
/** One text with one style, ready for the PDF. `draw` makes what the letters do not have, and `used` remembers the fonts it takes. */
export function fontRuns(text: string, style: Style & { link?: string }, draw: Word, used: Set<string>): ContentText[] {
  return textPieces(text).map((piece) => {
    if (!piece.script) return draw(piece.text, style);
    const font = familyFor(style.font ?? 'Inter', piece.script);
    used.add(font);
    return { ...style, text: piece.text, ...(font === 'Inter' ? {} : { font }), ...(piece.raised ? { [piece.raised]: true } : {}) };
  });
}

const inter = import.meta.glob<string>('/node_modules/@fontsource-variable/inter/files/inter-{latin,latin-ext,greek,cyrillic}-{wght,opsz}-{normal,italic}.woff2', { query: '?url', import: 'default', eager: true });
const mono = import.meta.glob<string>('/node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-{latin,latin-ext,greek,cyrillic}-wght-normal.woff2', { query: '?url', import: 'default', eager: true });
const FILES: Record<FontFile, string> = { text: 'wght-normal', heavy: 'opsz-normal', italic: 'wght-italic', heavyItalic: 'opsz-italic' };

function address(name: string): string {
  if (name === 'symbols') return new URL(import.meta.env.BASE_URL + 'pdf-resources/standard_fonts/LiberationSans-Regular.ttf', location.origin).href;
  const [family, script, file] = name.split('/');
  const folder = script === 'ext' ? 'latin-ext' : script;
  return family === 'Mono' ? mono[`/node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-${folder}-wght-normal.woff2`]
    : inter[`/node_modules/@fontsource-variable/inter/files/inter-${folder}-${FILES[file as FontFile]}.woff2`];
}

type Variation = Record<string, number>;
type Face = [file: string, variation?: Variation];
/** pdfmake accepts the settings of a variable font where its types only expect a name. */
export type FontTable = Record<string, Record<'normal' | 'bold' | 'italics' | 'bolditalics', string | [string, string]>>;

/** Every font a document may ask for, without loading any. Weights that share a file must not share it with the plain one: the PDF would take them for the same. */
function faces(scripts: ReadonlySet<Script>): Record<string, Record<'normal' | 'bold' | 'italics' | 'bolditalics', Face>> {
  const result: ReturnType<typeof faces> = {};
  for (const script of scripts) {
    if (script === 'symbols') { result.Symbols = { normal: ['symbols'], bold: ['symbols'], italics: ['symbols'], bolditalics: ['symbols'] }; continue; }
    const text = (file: FontFile) => `Inter/${script}/${file}`;
    const title: Face = [text('heavy'), { opsz: 32, wght: 650 }];
    result[familyFor('Inter', script)] = { normal: [text('text'), { wght: 400 }], bold: [text('heavy'), { opsz: 14, wght: 640 }], italics: [text('italic'), { wght: 400 }], bolditalics: [text('heavyItalic'), { opsz: 14, wght: 640 }] };
    result[familyFor('Display', script)] = { normal: title, bold: title, italics: title, bolditalics: title };
    const code: Face = [`Mono/${script}/text`, { wght: 420 }];
    result[familyFor('Mono', script)] = { normal: code, bold: code, italics: code, bolditalics: code };
  }
  return result;
}

const loaded = new Map<string, Promise<Uint8Array>>();
export type ReadFont = (name: string, url: string) => Promise<Uint8Array>;
const download: ReadFont = async (_, url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error('No se pudo cargar la tipografía del PDF. Comprueba la conexión y vuelve a intentarlo.');
  return new Uint8Array(await response.arrayBuffer());
};
function read(name: string, reader: ReadFont): Promise<Uint8Array> {
  let file = loaded.get(name);
  if (!file) {
    file = reader(name, address(name));
    loaded.set(name, file);
    file.catch(() => loaded.delete(name));
  }
  return file;
}

/** Loads only the files that these texts use. */
export async function loadFonts(fonts: ReadonlySet<string>, reader: ReadFont = download): Promise<{ fonts: FontTable; files: Record<string, Uint8Array> }> {
  const used = [...fonts, 'Inter', 'Display', 'Mono'];
  const scripts = new Set<Script>(used.map((name) => name === 'Symbols' ? 'symbols' : (name.split('-')[1] ?? 'latin') as Script));
  const wanted = Object.entries(faces(scripts)).filter(([name]) => used.includes(name));
  const files: Record<string, Uint8Array> = {};
  await Promise.all([...new Set(wanted.flatMap(([, face]) => Object.values(face).map(([file]) => file)))].map(async (name) => { files[name] = await read(name, reader); }));
  return { files, fonts: Object.fromEntries(wanted.map(([name, face]) => [name, Object.fromEntries(Object.entries(face).map(([style, [file, variation]]) => [style, variation ? [file, variation as unknown as string] : file]))])) as FontTable };
}

// Averages of Inter, in thousandths of its size, for when there is nothing to measure with.
const NARROW = 'iljtfrI.,:;!|\'()[] ·', WIDE = 'mwMW@%—';
let ruler: CanvasRenderingContext2D | null | undefined;
/** How wide a short text will be: a little more rather than less. The letters are those of the app, which are the same ones. */
export function textWidth(text: string, size: number, bold = false): number {
  ruler ??= document.createElement('canvas').getContext('2d');
  if (ruler) {
    ruler.font = `${bold ? 650 : 400} 100px "Inter Variable", system-ui, sans-serif`;
    return ruler.measureText(text).width * size / 98;
  }
  let units = 0;
  for (const character of text) units += WIDE.includes(character) ? 900 : NARROW.includes(character) ? 340 : /\p{Lu}/u.test(character) ? 700 : /\d/.test(character) ? 640 : character.codePointAt(0)! > 0x2e80 ? 1000 : 585;
  return units / 1000 * size * (bold ? 1.05 : 1);
}
