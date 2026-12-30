import { describe, expect, it } from 'vitest';
import { tableDataFromBlock } from '@/components/block-editor/content';
import { OPS } from 'pdfjs-dist';
import { bulletRuns, editablePdf, pdfGraphics, taskRuns, type PdfPageContent, type PdfRule, type PdfRun } from './pdf-layout';

const asset = '5c6579bb-01c9-4613-99a8-252717055c50';

function run(text: string, left: number, baseline: number, size = 11, options: Partial<PdfRun> = {}): PdfRun {
  return { text, left, right: left + text.length * size * 0.45, top: baseline - size * 0.8, bottom: baseline + size * 0.2, baseline, size, bold: false, italic: false, rtl: false, ...options };
}

function page(runs: PdfRun[], extra: Partial<PdfPageContent> = {}): PdfPageContent {
  return { width: 600, height: 800, runs, figures: [], rules: [], ...extra };
}

function convert(...pages: PdfPageContent[]): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = editablePdf(pages).html;
  return template.content;
}

const long = 'Esta línea ocupa casi todo el ancho de la página para formar un párrafo que continúa';
const texts = (root: ParentNode, selector: string) => Array.from(root.querySelectorAll(selector), (element) => element.textContent);

describe('editable PDF reconstruction', () => {
  it('joins wrapped lines into clean paragraphs and separates them by their spacing', () => {
    const html = convert(page([
      run(long, 50, 100), run('en la línea siguiente con una pala-', 50, 114), run('bra partida.', 50, 128),
      run('Otro párrafo con ', 50, 154), run('negrita', 127, 154, 11, { bold: true }), run(' dentro.', 162, 154),
    ]));
    expect(texts(html, 'p')).toEqual([`${long} en la línea siguiente con una palabra partida.`, 'Otro párrafo con negrita dentro.']);
    expect(html.querySelector('strong')?.textContent).toBe('negrita');
    expect(html.querySelector('br, span, [style]')).toBeNull();
  });

  it('gives headings a level from their size across the whole document', () => {
    const bold = { bold: true };
    const html = convert(
      page([run('Título', 50, 60, 26, bold), run('Sección', 50, 100, 17, bold), run(long, 50, 130), run('Apartado', 50, 160, 13, bold), run(long, 50, 190)]),
      page([run('Otra sección', 50, 60, 17.5, bold), run(long, 50, 90)]),
    );
    expect(texts(html, 'h1')).toEqual(['Título']);
    expect(texts(html, 'h2')).toEqual(['Sección', 'Otra sección']);
    expect(texts(html, 'h3')).toEqual(['Apartado']);
    expect(html.querySelector('h1 strong, hr')).toBeNull();
  });

  it('rebuilds nested lists whose markers are separate from the text', () => {
    const html = convert(page([
      run('•', 60, 100), run(long, 85, 100), run('segunda línea del punto', 85, 114), run('•', 60, 128), run('Segundo', 85, 128),
      run('o', 90, 142), run('Interior', 112, 142), run('Texto normal.', 50, 170),
      run('1.', 60, 200), run('Uno', 85, 200), run('2.', 60, 214), run('Dos', 85, 214),
    ]));
    const list = html.querySelector('ul')!;
    expect(list.children).toHaveLength(2);
    expect(list.children[0].textContent).toBe(`${long} segunda línea del punto`);
    expect(texts(list, ':scope ul li')).toEqual(['Interior']);
    expect(texts(html, 'ol li')).toEqual(['Uno', 'Dos']);
    expect(texts(html, 'p')).toEqual(['Texto normal.']);
  });

  it('lifts the title, keeps subtitles as text and gives numbered sections one level', () => {
    const bold = { bold: true };
    const color = '#3f8a80';
    const source = [page([run('Antenas', 50, 60, 26, bold), run('Tema 2', 50, 85, 13, { ...bold, color }), run('5.1 Uno', 50, 120, 13, { ...bold, color }), run(long, 50, 150),
      run('5.2 Dos', 50, 190, 17, { ...bold, color }), run(long, 50, 220), run('1. Detalle', 50, 260, 14, bold), run(long, 50, 290)])];
    const result = editablePdf(source, true);
    const template = document.createElement('template');
    template.innerHTML = result.html;
    expect(result.title).toBe('Antenas');
    expect(template.content.querySelector('h1')).toBeNull();
    expect(texts(template.content, 'h2')).toEqual(['5.1 Uno', '5.2 Dos']);
    expect(texts(template.content, 'h3')).toEqual(['1. Detalle']);
    expect(template.content.querySelector('p')?.textContent).toBe('Tema 2');
    expect(template.content.querySelector('h2 span')?.getAttribute('data-knote-text-color')).toBe(color);
  });

  it('turns bullets drawn as shapes into list items', () => {
    const runs = [run('Uno', 80, 100), run('Dos', 80, 114), run('Sin viñeta', 50, 150)];
    const dot = (top: number) => ({ left: 66, right: 70, top, bottom: top + 4 });
    const html = convert(page([...runs, ...bulletRuns([dot(94), dot(108), { left: 400, right: 404, top: 94, bottom: 98 }], runs)]));
    expect(texts(html, 'ul li')).toEqual(['Uno', 'Dos']);
    expect(html.textContent).not.toContain('•');
  });

  it('turns written and drawn boxes to tick into a task list', () => {
    const written = convert(page([run('☐ Comprar pan', 40, 100), run('☑ Llamar a casa', 40, 116), run('[ ] Pagar la luz', 40, 132), run('[x] Regar', 40, 148)]));
    expect(Array.from(written.querySelectorAll('li'), (item) => [item.dataset.task, item.textContent])).toEqual([['false', 'Comprar pan'], ['true', 'Llamar a casa'], ['false', 'Pagar la luz'], ['true', 'Regar']]);
    const labels = [run('Comprar pan', 60, 100), run('Llamar a casa', 60, 116)];
    const box = (top: number, done: boolean) => ({ left: 44, right: 54, top, bottom: top + 10, done });
    const drawn = convert(page([...labels, ...taskRuns([box(91, false), box(107, true), box(400, true)], labels)]));
    expect(Array.from(drawn.querySelectorAll('li'), (item) => [item.dataset.task, item.textContent])).toEqual([['false', 'Comprar pan'], ['true', 'Llamar a casa']]);
  });

  it('turns text over a pale box into a note of its colour', () => {
    const rectangle = [[0, 40, 90, 1, 560, 90, 1, 560, 150, 1, 40, 150, 4]];
    const read = (color: string) => pdfGraphics({ fnArray: [OPS.setFillRGBColor, OPS.constructPath], argsArray: [[color], [OPS.fill, rectangle, [40, 90, 560, 150]]] } as never, [1, 0, 0, 1, 0, 0], { width: 600, height: 800 });
    const { panels, drawings } = read('#fff3cd');
    expect(drawings).toEqual([]);
    expect(panels).toMatchObject([{ left: 40, top: 90, right: 560, bottom: 150 }]);
    const runs = [run('Antes del recuadro hay un párrafo.', 40, 60), run('Recuerda llevar el pasaporte y las tarjetas.', 60, 115), run('• Y el cargador', 60, 135), run('Después sigue el texto.', 40, 200)];
    const root = convert(page(runs, { panels }));
    const note = root.querySelector<HTMLElement>('.knote-callout')!;
    expect(note.dataset.knoteColor).toMatch(/^#ff[\da-f]{2}96$/);
    expect(note.innerHTML).toBe('<p>Recuerda llevar el pasaporte y las tarjetas.<br>• Y el cargador</p>');
    expect(Array.from(root.children).filter((item) => item.tagName === 'P').map((item) => item.textContent)).toEqual(['Antes del recuadro hay un párrafo.', 'Después sigue el texto.']);
    for (const color of ['#ffffff', '#1f2937', '#dc2626']) expect(read(color).panels).toEqual([]);
  });

  it('places a picture beside its text with its caption', () => {
    const html = convert(page([
      run(long, 50, 60), run('Este es un texto largo situado junto a la imagen del documento que', 50, 128), run('sigue en otra línea.', 50, 142), run('Figura 2.1. Antena', 410, 216, 9),
    ], { figures: [{ asset, left: 400, right: 550, top: 105, bottom: 204 }] }));
    const columns = html.querySelector('.knote-preview-columns')!;
    expect(columns.children[0].textContent).toBe('Este es un texto largo situado junto a la imagen del documento que sigue en otra línea.');
    expect(columns.children[1].querySelector('img')?.dataset.assetId).toBe(asset);
    expect(columns.children[1].querySelector('figcaption')?.textContent).toBe('Figura 2.1. Antena');
  });

  it('keeps every line when a picture overlaps the text that wraps around it', () => {
    const html = convert(page([run(long, 50, 110), run('y sigue más estrecho porque la imagen le quita bastante sitio', 50, 124), run('hasta el final.', 50, 138)],
      { figures: [{ asset, left: 380, right: 550, top: 95, bottom: 200 }] }));
    expect(html.textContent).toBe(`${long} y sigue más estrecho porque la imagen le quita bastante sitio hasta el final.`);
    expect(html.querySelectorAll('img')).toHaveLength(1);
  });

  it('reads newspaper columns one after the other', () => {
    const column = (name: string, left: number) => Array.from({ length: 8 }, (_, index) => run(`${name}${index} texto de esta columna estrecha`, left, 100 + index * 14));
    const html = convert(page([...column('a', 50), ...column('b', 320)]));
    expect(html.querySelector('.knote-preview-columns')).toBeNull();
    const text = html.textContent!;
    expect(html.querySelector('[style]')).toBeNull();
    expect(text.indexOf('a7')).toBeLessThan(text.indexOf('b0'));
  });

  it('removes repeated headers and page numbers and joins paragraphs across pages', () => {
    const pages = [1, 2, 3].map((number) => page([
      run('Apuntes de clase', 50, 30, 9), run(`Página ${number} de 3`, 280, 780, 9),
      run(number === 1 ? long : `continúa aquí ${number}, ${long}`, 50, 400),
    ]));
    expect(texts(convert(...pages), 'p')).toEqual([`${long} continúa aquí 2, ${long} continúa aquí 3, ${long}`]);
  });

  it('keeps links, exponents and code', () => {
    const mono = { mono: true };
    const html = convert(page([
      run('Superficie en m', 50, 100), run('2', 125, 96, 6), run('web', 50, 130, 11, { href: 'https://example.com/' }), run(long, 50, 160),
      run('if (a) {', 50, 200, 10, mono), run('b();', 68, 212, 10, mono), run('}', 50, 224, 10, mono),
    ]));
    expect(html.querySelector('p')?.textContent).toBe('Superficie en m²');
    expect(html.querySelector('a')?.getAttribute('href')).toBe('https://example.com/');
    expect(html.querySelector('pre')?.textContent).toBe('if (a) {\n    b();\n}');
  });

  it('reconstructs ruled tables with blank cells, joined lines and formatting', () => {
    const rules: PdfRule[] = [
      ...[100, 125, 160, 185].map((axis) => ({ horizontal: true, axis, from: 50, to: 350 })),
      ...[50, 150, 350].map((axis) => ({ horizontal: false, axis, from: 100, to: 185 })),
    ];
    const html = convert(page([run('Nombre', 55, 118, 11, { bold: true }), run('Estado', 155, 118, 11, { bold: true }),
      run('Caja de', 55, 138), run('madera', 55, 152), run('Carpeta', 55, 177), run('Listo', 155, 177, 11, { bold: true }),
      run('Fuera de la tabla', 55, 215)], { rules }));
    const table = tableDataFromBlock(html.querySelector('.knote-table-block')!);
    expect(table.headers).toEqual(['Nombre', 'Estado']);
    expect(table.rows).toEqual([['Caja de madera', ''], ['Carpeta', 'Listo']]);
    expect(table.columnWidths![0] + table.columnWidths![1]).toBeCloseTo(100, 0);
    expect(table.rowHtml?.[1][1]).toBe('<strong>Listo</strong>');
    expect(texts(html, 'p')).toEqual(['Fuera de la tabla']);
  });
});
