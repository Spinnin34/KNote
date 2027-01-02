import { expect, it } from 'vitest';
import type { WorkspacePage } from './types';
import { compareLines, pageLines } from './compare-versions';

const page = (more: Partial<WorkspacePage>): WorkspacePage => ({
  id: 'a', title: 'Viaje', type: 'doc', parentId: null, content: '', favorite: false, createdAt: 1, updatedAt: 1, entries: [], ...more,
});

it('reads a document as plain lines, with its tasks, tables and images', () => {
  const table = JSON.stringify({ headers: ['Ciudad', 'Días'], rows: [['Roma', '3']] }).replaceAll('"', '&quot;');
  expect(pageLines(page({ content: `knote-rich-v1:<h1>Plan &amp; ruta</h1><ul><li data-task="true"><input type="checkbox" checked>Reservar <strong>hotel</strong></li></ul><div class="knote-table-block" contenteditable="false" data-knote-table="${table}"><br></div><figure><img src="knote-asset:1" alt="Mapa"></figure>` })))
    .toEqual(['Título: Viaje', 'Plan & ruta', '☑ Reservar hotel', 'Ciudad | Días', 'Roma | 3', '[Imagen: Mapa]']);
});

it('names the choices of a table instead of their ids', () => {
  expect(pageLines(page({
    type: 'database', fields: [{ id: 'f1', name: 'Color', type: 'select', options: [{ id: 'o1', name: 'Rojo', color: 'red' }] }],
    entries: [{ id: 'e', title: 'Silla', status: 'En curso', due: '2027-01-09', tags: ['casa'], fields: { f1: 'o1' } }],
  }))).toEqual(['Título: Viaje', '☐ Silla · En curso · 2027-01-09 · #casa · Color: Rojo']);
});

it('marks what is different on each side and folds the rest', () => {
  const lines = ['uno', 'dos', 'tres', 'cuatro', 'cinco'];
  expect(compareLines(lines, ['uno', 'dos', 'tres', 'CUATRO', 'cinco', 'seis'])).toEqual({
    cloud: [{ text: '2 líneas iguales', kind: 'skipped' }, { text: 'tres', kind: 'same' }, { text: 'cuatro', kind: 'changed' }, { text: 'cinco', kind: 'same' }],
    local: [{ text: '2 líneas iguales', kind: 'skipped' }, { text: 'tres', kind: 'same' }, { text: 'CUATRO', kind: 'changed' }, { text: 'cinco', kind: 'same' }, { text: 'seis', kind: 'changed' }],
  });
  expect(compareLines(lines, lines).cloud).toEqual([{ text: '5 líneas iguales', kind: 'skipped' }]);
});
