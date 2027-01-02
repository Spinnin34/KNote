import { expect, it } from 'vitest';
import { tableDataFromBlock } from './content';
import { clipboardBlocks, type PasteNotice } from './paste';

function paste(rows: number, columns: number, { header = true, caption = '', cell = (row: number, column: number) => `${row}-${column}` } = {}) {
  const line = (row: number, tag: string) => '<tr>' + Array.from({ length: columns }, (_, column) => `<${tag}>${row < 0 ? 'C' + column : cell(row, column)}</${tag}>`).join('') + '</tr>';
  const html = `<table>${caption && `<caption>${caption}</caption>`}${header ? line(-1, 'th') : ''}${Array.from({ length: rows }, (_, row) => line(row, 'td')).join('')}</table>`;
  const notices: PasteNotice[] = [];
  const blocks = clipboardBlocks(html, (notice) => notices.push(notice));
  return { tables: blocks.map((block) => tableDataFromBlock(block as HTMLElement)), notices };
}

it('leaves a table that fits as it was, without a word', () => {
  const { tables, notices } = paste(200, 16, { caption: 'Ventas' });
  expect(tables).toHaveLength(1);
  expect(tables[0]).toMatchObject({ caption: 'Ventas' });
  expect(notices).toEqual([]);
});

it('shares out a big table without losing a single cell, and says so', () => {
  const { tables, notices } = paste(350, 20, { caption: 'Ventas' });
  expect(tables.map(({ headers, rows }) => [headers.length, rows.length])).toEqual([[16, 200], [5, 200], [16, 150], [5, 150]]);
  expect(tables.map(({ caption }) => caption)).toEqual([1, 2, 3, 4].map((part) => `Ventas (${part} de 4)`));
  expect(tables[3].headers).toEqual(['C0', 'C16', 'C17', 'C18', 'C19']);
  expect(tables[3].rows.at(-1)).toEqual(['349-0', '349-16', '349-17', '349-18', '349-19']);
  expect(new Set(tables.flatMap(({ rows }) => rows.flat())).size).toBe(350 * 20);
  expect(notices).toMatchObject([{ refused: false, title: 'Tabla repartida en varias' }]);
  expect(notices[0].description).toContain('350 filas y 20 columnas');
});

it('shares out a table without a header too', () => {
  const { tables } = paste(201, 2, { header: false });
  expect(tables.map(({ headerless, rows }) => [headerless, rows.length])).toEqual([[true, 200], [true, 1]]);
});

it('says how many cells had to be cut', () => {
  const { tables, notices } = paste(2, 2, { cell: (row) => row ? 'corto' : 'x'.repeat(2_001) });
  expect(tables[0].rows[0][0]).toHaveLength(2_000);
  expect(notices).toMatchObject([{ refused: false, description: expect.stringContaining('2 celdas') }]);
});

it('pastes nothing when it is too much for a document', () => {
  const { tables, notices } = paste(1_001, 16);
  expect(tables).toEqual([]);
  expect(notices).toMatchObject([{ refused: true }]);
  expect(notices[0].description).toContain('1001 filas');
});
