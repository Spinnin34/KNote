import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import { componentHtml } from '@/domain/components/block';
import { COMPONENTS, newComponent } from '@/domain/components/catalog';
import { RICH_PREFIX, tableBlockHtml } from '@/components/block-editor/content';
import { normalizePages } from '@/domain/workspace/normalizers';
import type { WorkspacePage } from '@/domain/workspace/types';
import { makePagePdf, pdfHas, type PdfOptions } from './pdf-export';
import { textPieces } from './pdf/fonts';
import { packSource, readSource, SOURCE_NAME } from './pdf/source';

// The usual build asks for a browser newer than what runs the tests.
vi.mock('pdfjs-dist', () => import('pdfjs-dist/legacy/build/pdf.mjs'));

const page = (data: Partial<WorkspacePage>): WorkspacePage => normalizePages([{ id: 'page', title: 'Página', type: 'doc', content: '', favorite: false, entries: [], createdAt: 1, updatedAt: 1, ...data }])[0];
const font = async (_: string, url: string) => new Uint8Array(await readFile((url.includes('pdf-resources') ? 'node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf' : new URL(url, 'http://localhost').pathname.replace(/^\/(?:@fs\/.*?\/(?=node_modules))?/, ''))));

async function open(source: WorkspacePage, options?: PdfOptions) {
  const made = await makePagePdf(source, undefined, options, font);
  const { getDocument } = await import('pdfjs-dist');
  const pdf = await getDocument({ data: made.data.slice() }).promise;
  let text = '';
  for (let number = 1; number <= pdf.numPages; number++) text += (await (await pdf.getPage(number)).getTextContent()).items.map((item) => 'str' in item ? item.str : '').join(' ') + '\n';
  return { made, pdf, text: text.replace(/\s+/g, ' ') };
}

describe('PDF export', () => {
  it('writes documents with their texts, tables and links', async () => {
    const table = tableBlockHtml({ caption: 'Gastos', headers: ['Concepto', 'Importe'], rows: [['Alquiler', '750 €'], ['Luz', '61 €']] });
    const { text, made } = await open(page({ title: 'Cuentas: enero/febrero', content: RICH_PREFIX + '<h1>Resumen</h1><p>Hay <strong>dos</strong> gastos y <mark>uno</mark> sube.</p>' + table }));
    for (const part of ['Resumen', 'gastos', 'Concepto', 'Alquiler', '750 €', 'Documento']) expect(text).toContain(part);
    expect(made.name).toBe('Cuentas- enero-febrero.pdf');
  }, 30_000);

  it('draws every component', async () => {
    const { text } = await open(page({ content: RICH_PREFIX + COMPONENTS.map((item) => componentHtml(newComponent(item.id))).join('') }), { source: false });
    expect(text.length).toBeGreaterThan(400);
    expect(text).not.toMatch(/undefined|\[object|NaN/);
  }, 60_000);

  it('never tells the solutions of an exam that is not handed in', async () => {
    const question = newComponent('question');
    const secret = { ...question, kind: 'short', text: '¿Dónde respira la célula?', accept: ['Mitocondria'], model: 'En la mitocondria', explanation: 'Porque la mitocondria…' };
    const source = page({ content: RICH_PREFIX + componentHtml(secret) });
    const { text } = await open(source);
    expect(text).toContain('respira la célula');
    expect(text.toLowerCase()).not.toContain('mitocondria');
    expect((await packSource(source))!.toLowerCase()).not.toContain('mitocondria');
  }, 30_000);

  it('offers an index and the texts of the entries only when there are any', () => {
    expect(pdfHas(page({ content: RICH_PREFIX + '<p>Nada</p>' })).titles).toBe(false);
    expect(pdfHas(page({ content: RICH_PREFIX + '<h1>Uno</h1><p>a</p><h2>Dos</h2><p>b</p>' })).titles).toBe(true);
    expect(pdfHas(page({ type: 'database', entries: [{ id: 'a', title: 'A', status: 'Hecho', content: 'Texto' }] })).details).toBe(true);
  });

  it('carries the page inside, and can leave it out', async () => {
    const source = page({ type: 'database', title: 'Catálogo', entries: [{ id: 'a', title: 'Lámpara', status: 'Hecho', content: 'Con dos bombillas' }] });
    const file = [...await (await open(source)).pdf.getAttachments() ?? []].find(([, item]) => item.filename === SOURCE_NAME);
    expect(file).toBeDefined();
    expect(await (await open(source, { source: false })).pdf.getAttachments()).toBeNull();
  }, 60_000);
});

describe('page inside the PDF', () => {
  const bytes = (value: string) => new TextEncoder().encode(value);

  it('comes back as it was', async () => {
    const source = page({ type: 'board', title: 'Tareas', entries: [{ id: 'a', title: 'Pintar', status: 'En curso', content: 'Azul', subtasks: [{ id: 'b', title: 'Comprar', status: 'Hecho', done: true, content: '' }] }] });
    const back = readSource(bytes((await packSource(source))!))!.page;
    expect(back).toMatchObject({ type: 'board', title: 'Tareas', entries: [{ title: 'Pintar', status: 'En curso', content: 'Azul', subtasks: [{ title: 'Comprar' }] }] });
  });

  it('does not say what the PDF leaves out', async () => {
    const source = page({ type: 'database', entries: [{ id: 'a', title: 'A', status: 'Hecho', content: 'Privado' }] });
    expect(await packSource(source, { details: false })).not.toContain('Privado');
  });

  it('refuses other files', () => {
    expect(readSource(bytes('{'))).toBeNull();
    expect(readSource(bytes('{"page":{}}'))).toBeNull();
    expect(readSource(bytes(JSON.stringify({ format: 'knote-page', version: 99, page: { type: 'doc' }, assets: [] })))).toBeNull();
  });
});

describe('letters of the PDF', () => {
  it('finds a font for each part and leaves the rest to be drawn', () => {
    expect(textPieces('Año α')).toMatchObject([{ text: 'Año ', script: 'latin' }, { text: 'α', script: 'greek' }]);
    expect(textPieces('Hola 🎉').at(-1)).toMatchObject({ text: '🎉', script: null });
    expect(textPieces('H₂O')).toMatchObject([{ text: 'H' }, { text: '2', raised: 'sub' }, { text: 'O' }]);
  });
});
