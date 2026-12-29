import { describe, expect, it } from 'vitest';
import type { PageEntry, WorkspacePage } from '../workspace/types';
import { normalizePages } from '../workspace/normalizers';
import { diffPage, applyPagePatch, mergePage } from '../live/page-patch';
import { exportCsv, importCsv } from './csv';
import { compileFormula, displayFormula, evaluateFormula, hasFormulaCycle } from './formula';
import { applyStage, entryStage, formatNumber, pageProperties, parseNumber, propertyText, propertyValue } from './properties';
import { convertField, setStages, stagesProblem } from './schema';
import { buildDatabaseTemplate, DATABASE_TEMPLATE_IDS } from './templates';
import { activeViewOf, defaultViews, groupEntries, matchesRule, moveToGroup, newView, sortEntries, summarize, viewEntries } from './views';

let count = 0;
const makeId = () => `id-${count += 1}`;
const entry = (title: string, extra: Partial<PageEntry> = {}): PageEntry => ({ id: makeId(), title, status: 'Por hacer', ...extra });
const table = (extra: Partial<WorkspacePage> = {}): WorkspacePage => ({
  id: 'p', title: 'Tienda', type: 'database', parentId: null, content: '', favorite: false, createdAt: 1, updatedAt: 1,
  fields: [
    { id: 'field-price', name: 'Precio', type: 'currency', currency: 'EUR' }, { id: 'field-tax', name: 'IVA', type: 'percent' },
    { id: 'field-kind', name: 'Tipo', type: 'select', options: [{ id: 'b', name: 'Bebida', color: 'blue' }, { id: 'a', name: 'Comida', color: 'green' }] },
    { id: 'field-total', name: 'Total', type: 'formula', format: 'currency', formula: '{field-price} * (1 + {field-tax})' },
  ],
  entries: [
    entry('Té', { fields: { 'field-price': '10', 'field-tax': '21', 'field-kind': 'b' }, due: '2027-03-10' }),
    entry('Pan', { fields: { 'field-price': '2.5', 'field-kind': 'a' }, status: 'Hecho', due: '2027-03-01' }),
    entry('Otro'),
  ],
  ...extra,
});
const property = (page: WorkspacePage, id: string) => pageProperties(page).find((item) => item.id === id)!;
const titles = (entries: readonly PageEntry[]) => entries.map((item) => item.title);

describe('formulas', () => {
  const run = (source: string, values: Record<string, number | string | boolean | null> = {}) => evaluateFormula(source, (id) => values[id] ?? null);
  it('calculates with the usual order of operations', () => {
    expect(run('2 + 3 * 4')).toBe(14);
    expect(run('(2 + 3) * -4')).toBe(-20);
    expect(run('0.1 + 0.2')).toBe(0.3);
    expect(run('redondear({a} / 3; 2)', { a: 10 })).toBe(3.33);
    expect(run('SUMA({a}, {b}, 1)', { a: 2, b: null })).toBe(3);
    expect(run('dias("2027-03-10"; "2027-03-01")')).toBe(9);
    expect(run('si({a} >= 5 ; "Sí" ; "No") & "!"', { a: 5 })).toBe('Sí!');
  });
  it('leaves blank what cannot be known, and never divides by zero', () => {
    expect(run('{a} * 3')).toBeNull();
    expect(run('5 / 0')).toBeNull();
    expect(run('{a} + 3')).toBe(3);
  });
  it('explains what is wrong instead of running it', () => {
    for (const [source, message] of [['2 +', 'incompleta'], ['(2', 'Falta'], ['Precio * 2', 'llaves'], ['alert(1)', 'No existe la función'], ['constructor(1)', 'No existe la función'], ['{Nada}', 'No existe la propiedad'], ['1 2', 'Sobra']]) {
      expect(() => compileFormula(source, [{ id: 'x', name: 'Precio' }]), source).toThrow(message);
    }
  });
  it('keeps working when a property is renamed, and notices circles', () => {
    const stored = compileFormula('{precio} * 2 & "{Precio}"', [{ id: 'field-1', name: 'Precio' }]);
    expect(stored).toBe('{field-1} * 2 & "{Precio}"');
    expect(displayFormula(stored, [{ id: 'field-1', name: 'Coste' }])).toBe('{Coste} * 2 & "{Precio}"');
    expect(hasFormulaCycle('a', '{b}', [{ id: 'b', formula: '{c}' }, { id: 'c', formula: '{a}' }])).toBe(true);
    expect(hasFormulaCycle('a', '{b}', [{ id: 'b', formula: '{c}' }, { id: 'c' }])).toBe(false);
  });
});

describe('values', () => {
  it('reads prices with their tax and formats them', () => {
    const page = table();
    expect(propertyValue(page, page.entries[0], property(page, 'field-total'))).toBe(12.1);
    expect(propertyText(page, page.entries[0], property(page, 'field-total')).replace(/\s/g, ' ')).toBe('12,10 €');
    expect(propertyText(page, page.entries[0], property(page, 'field-tax')).replace(/\s/g, ' ')).toBe('21 %');
    expect(propertyValue(page, page.entries[2], property(page, 'field-total'))).toBeNull();
    expect(formatNumber(1234.5, { type: 'currency', currency: 'EUR' }).replace(/\s/g, ' ')).toBe('1.234,50 €');
  });
  it('understands numbers written in either way', () => {
    expect(['1.234,50 €', '1,234.50', '12,5', '3.75', '-2', '1.234.567', 'nada'].map(parseNumber)).toEqual([1234.5, 1234.5, 12.5, 3.75, -2, 1234567, null]);
  });
  it('does not loop on formulas that refer to each other', () => {
    const page = table({ fields: [{ id: 'field-a', name: 'A', type: 'formula', formula: '{field-b}' }, { id: 'field-b', name: 'B', type: 'formula', formula: '{field-a}' }] });
    expect(propertyValue(page, page.entries[0], property(page, 'field-a'))).toBeNull();
  });
});

describe('views', () => {
  it('filters, sorts and leaves empty values at the end', () => {
    const page = table();
    const rule = (id: string, operator: never, value?: string) => ({ id: 'f', property: id, operator, value });
    const now = '2027-03-04';
    const matching = (...args: [string, unknown, string?]) => titles(page.entries.filter((item) => matchesRule(page, item, rule(args[0], args[1] as never, args[2]), now)));
    expect(matching('field-price', 'gt', '5')).toEqual(['Té']);
    expect(matching('field-kind', 'is', 'a')).toEqual(['Pan']);
    expect(matching('field-kind', 'is_not', 'a')).toEqual(['Té', 'Otro']);
    expect(matching('due', 'this_week')).toEqual(['Pan']);
    expect(matching('due', 'next_7_days')).toEqual(['Té']);
    expect(matching('due', 'past')).toEqual(['Pan']);
    expect(matching('title', 'contains', 'TE')).toEqual(['Té']);
    expect(matching('field-gone', 'is', 'x')).toHaveLength(3);
    expect(titles(sortEntries(page, page.entries, [{ property: 'field-price', direction: 'desc' }]))).toEqual(['Té', 'Pan', 'Otro']);
    expect(titles(sortEntries(page, page.entries, [{ property: 'field-price', direction: 'asc' }]))).toEqual(['Pan', 'Té', 'Otro']);
    expect(titles(viewEntries(page, { filters: [], match: 'all', sorts: [] }, 'bebida'))).toEqual(['Té']);
  });
  it('groups by a choice, moves between groups and adds up', () => {
    const page = table();
    const groups = groupEntries(page, page.entries, 'field-kind');
    expect(groups.map((group) => [group.name, titles(group.entries)])).toEqual([['Bebida', ['Té']], ['Comida', ['Pan']], ['Sin tipo', ['Otro']]]);
    expect(moveToGroup(page, page.entries[2], 'field-kind', 'a')).toBe(true);
    expect(page.entries[2].fields).toEqual({ 'field-kind': 'a' });
    expect(moveToGroup(page, page.entries[0], 'field-total', '3')).toBe(false);
    expect(summarize(page, page.entries, { property: 'field-price', kind: 'sum' }).value).toBe(12.5);
    expect(summarize(page, page.entries, { property: 'field-price', kind: 'average' }).value).toBe(6.25);
    expect(summarize(page, page.entries, { property: 'due', kind: 'max' }).value).toBe('2027-03-10');
  });
  it('keeps the settings of pages from before saved views', () => {
    const page = table();
    const state = { view: 'board' as const, query: '', filter: 'Hecho' as const, sort: 'priority' as const, properties: ['status' as const], hiddenFields: ['field-tax'], collapsedEntryIds: [] };
    const view = activeViewOf(page, state);
    expect(view.type).toBe('board');
    expect(view.hidden).toEqual(['content', 'priority', 'due', 'tags', 'field-tax']);
    expect(view.sorts).toEqual([{ property: 'priority', direction: 'desc' }]);
    expect(titles(viewEntries(page, view))).toEqual(['Pan']);
    expect(defaultViews(page)[0].type).toBe('table');
  });
});

describe('own columns', () => {
  const stages = [
    { id: 's1', name: 'Idea', color: 'gray' as const, status: 'Por hacer' as const }, { id: 's2', name: 'Revisión', color: 'blue' as const, status: 'En curso' as const }, { id: 's3', name: 'Publicado', color: 'green' as const, status: 'Hecho' as const },
  ];
  it('keep the meaning of the status, whoever changes it', () => {
    const page = table();
    setStages(page, stages);
    expect(page.entries.map((item) => item.stage)).toEqual(['s1', 's3', 's1']);
    applyStage(page, page.entries[0], 's3');
    expect(page.entries[0]).toMatchObject({ status: 'Hecho', done: true, stage: 's3' });
    page.entries[0].status = 'En curso';
    expect(entryStage(page, page.entries[0]).name).toBe('Revisión');
    setStages(page, [stages[0], stages[2]]);
    expect(page.entries[0]).toMatchObject({ status: 'Por hacer', stage: 's1' });
    expect(stagesProblem([stages[0]])).toContain('terminado');
    expect(stagesProblem(stages)).toBeNull();
  });
});

describe('schema', () => {
  it('converts values when the type of a property changes', () => {
    const page = table({ fields: [{ id: 'field-x', name: 'X', type: 'text' }], entries: [entry('a', { fields: { 'field-x': '1.200,50 €' } }), entry('b', { fields: { 'field-x': 'gratis' } })] });
    convertField(page, page.fields![0], 'currency', makeId);
    expect(page.entries.map((item) => item.fields)).toEqual([{ 'field-x': '1200.5' }, {}]);
    convertField(page, page.fields![0], 'select', makeId);
    expect(propertyText(page, page.entries[0], property(page, 'field-x'))).toBe('1200.5');
    convertField(page, page.fields![0], 'text', makeId);
    expect(page.entries[0].fields).toEqual({ 'field-x': '1200.5' });
  });
  it('brings in a spreadsheet and gives it back', () => {
    const page = table({ fields: [], entries: [] });
    expect(importCsv(page, 'Producto;Precio;Alta;Estado;Notas\n"Té ""verde""";1.234,50 €;01/03/2027;Hecho;=1+1\nPan;2 €;2/3/2027;;"dos\nlíneas"\n', makeId)).toEqual({ rows: 2, fields: 3 });
    expect(page.fields!.map((field) => field.type)).toEqual(['currency', 'date', 'text']);
    expect(page.entries[0]).toMatchObject({ title: 'Té "verde"', status: 'Hecho', fields: { [page.fields![0].id]: '1234.5', [page.fields![1].id]: '2027-03-01' } });
    const text = exportCsv(page, page.entries, { hidden: ['content', 'priority', 'due', 'tags'] });
    expect(text).toContain('Nombre;Estado;Precio;Alta;Notas');
    expect(text).toContain('"Té ""verde""";Hecho;1234,5;2027-03-01;\'=1+1');
    expect(() => importCsv(page, 'solo', makeId)).toThrow('no tiene filas');
  });
  it.each(DATABASE_TEMPLATE_IDS)('the template %s survives being stored', (id) => {
    const page = table(buildDatabaseTemplate(id, makeId));
    const [stored] = normalizePages([JSON.parse(JSON.stringify(page))]);
    expect(stored.fields).toEqual(page.fields);
    expect(stored.views).toEqual(page.views);
    expect(stored.database).toEqual(page.database);
    const ids = new Set(pageProperties(page).map((item) => item.id));
    for (const view of page.views!) {
      for (const used of [view.groupBy, view.colorBy, view.dateBy, view.cover, view.measure?.property, ...view.hidden, ...Object.keys(view.summaries ?? {}), ...view.sorts.map((rule) => rule.property)]) if (used) expect(ids.has(used), `${view.name} ${used}`).toBe(true);
      expect(viewEntries(page, view).length).toBeGreaterThan(0);
    }
    for (const field of page.fields!) if (field.type === 'formula') expect(page.entries.some((item) => propertyValue(page, item, property(page, field.id)) !== null), field.name).toBe(true);
  });
});

it('two people can change different views and columns at the same time', () => {
  const base = table({ views: [newView('table', 'v1', table(), 'Uno'), newView('board', 'v2', table(), 'Dos')] });
  const copy = () => JSON.parse(JSON.stringify(base)) as WorkspacePage;
  const [mine, theirs] = [copy(), copy()];
  mine.views![0].name = 'Precios';
  theirs.views![0].colorBy = 'status';
  theirs.views!.push(newView('chart', 'v3', table()));
  theirs.fields![2].options!.push({ id: 'c', name: 'Hogar', color: 'pink' });
  mine.fields![2].name = 'Categoría';
  const merged = mergePage(base, mine, theirs);
  expect(merged.views![0]).toMatchObject({ name: 'Precios', colorBy: 'status' });
  expect(merged.views).toHaveLength(3);
  expect(merged.fields![2]).toMatchObject({ name: 'Categoría', options: [{}, {}, { name: 'Hogar' }] });
  expect(applyPagePatch(base, diffPage(base, mine)!).views![0].name).toBe('Precios');
});
