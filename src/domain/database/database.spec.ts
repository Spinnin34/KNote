import { describe, expect, it } from 'vitest';
import type { PageEntry, WorkspacePage } from '../workspace/types';
import { normalizePages } from '../workspace/normalizers';
import { diffPage, applyPagePatch, mergePage } from '../live/page-patch';
import { exportCsv, importCsv } from './csv';
import { compileFormula, displayFormula, evaluateFormula, hasFormulaCycle } from './formula';
import { applyStage, entryStage, formatNumber, pageProperties, parseNumber, propertyText, propertyValue } from './properties';
import { choiceItems, choicesProblem, convertField, setChoices, setStages, stagesProblem } from './schema';
import { axisOf, buildChart, chartFigures, tickText } from './charts';
import { applyKit, KIT_BASES, KIT_PIECE_IDS, kitProblem, readMetric } from './kit';
import { activeViewOf, dashboardSpans, defaultViews, groupEntries, matchesRule, moveToGroup, newView, normalizeViews, showsTotals, sortEntries, summarize, tabViews, viewEntries, withValues } from './views';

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
  it.each([...KIT_BASES.map((base) => [base.id, base.pieces] as const), ['todas', KIT_PIECE_IDS] as const])('the kit %s survives being stored', (_, pieces) => {
    const page = table({ fields: [], entries: [], views: [] });
    applyKit(page, { pieces, item: 'Cosa', choices: { categoria: ['Una', 'Dos'], estados: ['Idea', 'Haciendo', 'Listo'], prioridad: ['Poca', 'Mucha'] } }, makeId);
    const [stored] = normalizePages([JSON.parse(JSON.stringify(page))]);
    expect([stored.fields, stored.views, stored.database]).toEqual([page.fields, page.views, page.database]);
    const ids = new Set(pageProperties(page).map((item) => item.id));
    for (const view of page.views!) {
      for (const used of [view.groupBy, view.colorBy, view.dateBy, view.cover, view.measure?.property, view.chart?.x, view.chart?.y, ...view.chart?.measures?.map((measure) => measure.property) ?? [], ...view.hidden]) if (used) expect(ids.has(used), `${view.name} ${used}`).toBe(true);
      for (const id of view.panels ?? []) expect(page.views!.some((item) => item.id === id && item.type === 'chart')).toBe(true);
      // Nobody asked for totals.
      expect(showsTotals(view)).toBe(false);
    }
    expect(new Set(page.views!.map((view) => view.name)).size).toBe(page.views!.length);
  });
  it('adds pieces to a page without touching what it has', () => {
    const page = table({ views: [newView('table', 'mine', table(), 'Mía')] });
    const before = JSON.parse(JSON.stringify(page)) as WorkspacePage;
    const added = applyKit(page, { pieces: ['estados', 'precio', 'cantidad', 'fecha'] }, makeId);
    expect(page.fields!.slice(0, 4)).toEqual(before.fields);
    // «Precio» and «Total» were there already.
    expect(page.fields!.slice(4).map((field) => field.name)).toEqual(['Cantidad']);
    expect([page.views![0], page.entries, page.database]).toEqual([before.views![0], before.entries, before.database]);
    expect(added.map((view) => view.type)).toEqual(expect.arrayContaining(['board', 'calendar']));
    expect(kitProblem({ pieces: [] })).toContain('una pieza');
    expect([readMetric('Latencia (ms) −'), readMetric('Acierto (%) +'), readMetric('Coste ($) -'), readMetric('F1-score')]).toEqual([{ name: 'Latencia', type: 'number', unit: 'ms', better: 'lower' }, { name: 'Acierto', type: 'percent', better: 'higher' }, { name: 'Coste', type: 'currency', currency: 'USD', better: 'lower' }, { name: 'F1-score', type: 'number' }]);
  });
  it('changes statuses, priorities and options without losing where things were', () => {
    const page = table({ views: [{ ...newView('table', 'v', table()), filters: [{ id: 'f', property: 'priority', operator: 'is', value: 'Baja' }, { id: 'g', property: 'field-kind', operator: 'is', value: 'a' }] }] });
    page.entries[0].priority = 'Baja'; page.entries[1].priority = 'Alta';
    const priority = property(page, 'priority');
    const kept = choiceItems(page, priority).filter((item) => item.id !== 'Baja');
    setChoices(page, priority, [...kept, { id: 'option-top', name: 'Crítica', color: '#ff4d6d' }], new Map([['Baja', 'Media']]));
    expect(page.entries.map((item) => item.priority)).toEqual(['Media', 'Alta', undefined]);
    expect(page.views![0].filters[0].value).toBe('Media');
    page.entries[2].priority = 'option-top';
    expect(propertyText(page, page.entries[2], priority)).toBe('Crítica');
    expect(titles(sortEntries(page, page.entries, [{ property: 'priority', direction: 'desc' }]))).toEqual(['Otro', 'Pan', 'Té']);
    setChoices(page, property(page, 'field-kind'), choiceItems(page, property(page, 'field-kind')).filter((item) => item.id !== 'a'));
    expect(page.entries[1].fields).toEqual({ 'field-price': '2.5' });
    expect(page.views![0].filters).toHaveLength(1);
    expect(choicesProblem(priority, [])).toContain('al menos una');
    const [stored] = normalizePages([JSON.parse(JSON.stringify(page))]);
    expect(stored.database).toEqual(page.database);
    expect(stored.entries[2].priority).toBe('option-top');
  });
  it('shows the tabs and totals that were asked for', () => {
    const views = ['a', 'b', 'c'].map((id) => newView('table', id, table()));
    views[1].tucked = true;
    expect([tabViews(views).map((view) => view.id), tabViews(views, 'b').length, tabViews([views[1]]).length]).toEqual([['a', 'c'], 3, 1]);
    expect([showsTotals({}), showsTotals({ summaries: {} }), showsTotals({ summaries: { x: 'sum' } }), showsTotals({ totals: true }), showsTotals({ totals: false, summaries: { x: 'sum' } })]).toEqual([false, false, true, true, false]);
  });
});

describe('filters with several choices', () => {
  it('waits for a filter without a value, also when one is enough', () => {
    const page = table({ entries: [entry('A'), entry('B', { status: 'Hecho' })] });
    const view = { ...newView('table', 'v', page), match: 'any' as const, filters: [{ id: 'f', property: 'status', operator: 'is' as const, value: 'Hecho' }, { id: 'g', property: 'title', operator: 'contains' as const, value: '' }] };
    expect(viewEntries(page, view).map((item) => item.title)).toEqual(['B']);
    expect(viewEntries(page, { ...view, filters: view.filters.slice(1) })).toHaveLength(2);
  });
  it('does not bring back in a new view what every other one has put away', () => {
    const page = table({ views: [{ ...newView('table', 'v', table()), hidden: ['due', 'tags'] }] });
    expect(newView('board', 'w', page).hidden).toEqual(['due', 'tags']);
    applyKit(page, { pieces: ['fecha', 'estados'] }, makeId);
    expect(page.views!.filter((view) => view.type !== 'chart').map((view) => view.hidden.includes('due'))).not.toContain(true);
    expect(page.views!.find((view) => view.type === 'board')!.hidden).toEqual(['tags']);
  });

  it('accepts any of them, or none, and follows the ones that change', () => {
    const page = { id: 'p', title: 'P', type: 'board', content: '', parentId: null, favorite: false, createdAt: 0, updatedAt: 0, entries: [
      { id: 'a', title: 'A', status: 'Por hacer', content: '' }, { id: 'b', title: 'B', status: 'En curso', content: '' }, { id: 'c', title: 'C', status: 'Hecho', content: '' },
    ] } as unknown as WorkspacePage;
    const rule = withValues({ id: 'f', property: 'status', operator: 'is' }, ['Por hacer', 'Hecho']);
    const ids = (operator: 'is' | 'is_not') => page.entries.filter((entry) => matchesRule(page, entry, { ...rule, operator })).map((entry) => entry.id);
    expect(ids('is')).toEqual(['a', 'c']);
    expect(ids('is_not')).toEqual(['b']);
    page.views = normalizeViews([{ id: 'v', name: 'V', type: 'table', filters: [rule] }]);
    expect(page.views![0].filters[0].values).toEqual(['Por hacer', 'Hecho']);
    expect(withValues(rule, ['Hecho'])).toEqual({ id: 'f', property: 'status', operator: 'is', value: 'Hecho' });
  });
});

describe('charts', () => {
  const bench = () => table({
    fields: [
      { id: 'field-score', name: 'Nota', type: 'percent', better: 'higher' }, { id: 'field-ms', name: 'Latencia', type: 'number', unit: 'ms', better: 'lower' },
      { id: 'field-kind', name: 'Tipo', type: 'select', options: [{ id: 'o', name: 'Abierto', color: '#338ced' }, { id: 'c', name: 'Cerrado', color: '#e76624' }] },
    ],
    entries: [['A', '80', '400', 'c', '2027-01-05'], ['B', '92', '900', 'c', '2027-01-20'], ['C', '70', '100', 'o', '2027-04-02'], ['D', '65', '300', 'o', '2027-04-03']].map(([title, score, ms, kind, due]) => entry(title, { due, fields: { 'field-score': score, 'field-ms': ms, 'field-kind': kind } })),
  });
  const chart = (page: WorkspacePage, extra: Partial<WorkspacePage['views'] extends (infer V)[] | undefined ? V : never>) => buildChart(page, { ...newView('chart', 'v', page), groupBy: 'title', measure: { property: 'field-score', kind: 'average' }, ...extra }, page.entries);
  it('puts the best first, whichever end is good, and compares with a baseline', () => {
    const page = bench();
    expect(chart(page, {}).groups.map((group) => group.name)).toEqual(['B', 'A', 'C', 'D']);
    const slow = chart(page, { measure: { property: 'field-ms', kind: 'average' }, chart: { baseline: 'a' } });
    expect(slow.groups.map((group) => group.name)).toEqual(['C', 'D', 'A', 'B']);
    expect(slow.baseline).toBe('A');
    expect(slow.panels[0].series[0].values.map((value) => [value.text, value.best ?? false, value.change?.text, value.change?.good])).toEqual([['100\u00a0ms', true, '−75\u00a0%', true], ['300\u00a0ms', false, '−25\u00a0%', true], ['400\u00a0ms', false, undefined, undefined], ['900\u00a0ms', false, '×2,3', false]]);
    expect(slow.tiles).toEqual([{ label: 'Mejor en Latencia', text: '100\u00a0ms', note: 'C' }]);
  });
  it('never puts two scales in one drawing', () => {
    const measures = [{ property: 'field-score', kind: 'average' as const }, { property: 'field-ms', kind: 'average' as const }];
    expect(chart(bench(), { chart: { measures } }).panels.map((panel) => panel.name)).toEqual(['Nota', 'Latencia']);
    expect(chart(bench(), { chart: { measures, style: 'matrix' } }).panels).toHaveLength(1);
  });
  it('splits into series, fills the months between and leaves gaps where nothing was measured', () => {
    const page = bench();
    const { groups, panels } = chart(page, { groupBy: 'due', chart: { style: 'line', splitBy: 'field-kind', period: 'month' } });
    expect(groups.map((group) => group.id)).toEqual(['2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01']);
    expect(panels[0].series.map((series) => [series.name, series.color, series.values.map((value) => value.value)])).toEqual([['Abierto', '#338ced', [null, null, null, 67.5]], ['Cerrado', '#e76624', [86, null, null, null]]]);
    const counted = chart(page, { groupBy: 'due', measure: { property: 'title', kind: 'count' }, chart: { style: 'columns', period: 'month' } });
    expect(counted.panels[0].series[0].values.map((value) => value.value)).toEqual([2, 0, 0, 2]);
  });
  it('finds who nobody beats at both things', () => {
    const { dots } = chart(bench(), { chart: { style: 'scatter', x: 'field-ms', y: 'field-score' }, colorBy: 'field-kind' });
    expect(dots!.list.filter((dot) => dot.front).map((dot) => dot.name)).toEqual(['A', 'B', 'C']);
    expect(dots!.legend.map((item) => item.name)).toEqual(['Abierto', 'Cerrado']);
  });
  it('only shares out what adds up, and keeps a few parts', () => {
    const page = bench();
    expect(chart(page, { chart: { style: 'donut' } }).style).toBe('bars');
    page.entries = Array.from({ length: 12 }, (_, index) => entry('E' + index, { fields: { 'field-ms': String(index + 1) } }));
    const donut = chart(page, { measure: { property: 'field-ms', kind: 'sum' }, chart: { style: 'donut' } });
    expect([donut.groups.length, donut.groups.at(-1)!.name, donut.panels[0].series[0].values.reduce((sum, value) => sum + value.value!, 0)]).toEqual([7, 'Otros (6)', 78]);
    const bars = chart(page, { measure: { property: 'field-ms', kind: 'sum' }, chart: { limit: 5 } });
    expect([bars.groups.length, bars.hidden]).toEqual([5, 7]);
  });
  it('says why there is nothing to draw, and tells the figures', () => {
    const page = bench();
    expect(chartFigures(chart(page, {}))).toMatchObject({ style: 'bars', by: 'Nombre', panels: [{ series: [{ name: 'Nota', values: { B: '92\u00a0% ★', D: '65\u00a0%' } }] }] });
    page.entries = [];
    expect(chart(page, {}).problem).toContain('no hay datos');
    expect(chart(table({ fields: [] }), { chart: { style: 'scatter' } }).problem).toContain('dos propiedades numéricas');
  });
  it('marks the axis with round numbers', () => {
    expect(axisOf(3, 97, true).ticks).toEqual([0, 20, 40, 60, 80, 100]);
    expect(axisOf(92, 98, false)).toMatchObject({ min: 92, max: 98 });
    expect(axisOf(0, 0, true).ticks.length).toBeGreaterThan(1);
    expect(axisOf(-5, 5, true).ticks).toContain(0);
    expect(['GBP', 'MXN', 'USD'].map((currency) => tickText(500, { type: 'currency', currency }))).toEqual(['500\u00a0GBP', '500\u00a0MXN', '500\u00a0US$']);
    expect([tickText(1500, undefined), tickText(1_200_000, { type: 'currency', currency: 'EUR' }), tickText(45, { type: 'percent' }), tickText(20, { type: 'number', unit: 'ms' })]).toEqual(['1500', '1,2\u00a0M\u00a0€', '45\u00a0%', '20\u00a0ms']);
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

it('gives each chart of a dashboard the width it was given and shares only what is left', () => {
  // Nobody chose: two share a line and the last one takes the whole of the next.
  expect(dashboardSpans([{}, {}, {}])).toEqual([3, 3, 6]);
  expect(dashboardSpans([{ size: 'large' }, { size: 'large' }])).toEqual([6, 6]);
  expect(dashboardSpans([{}, {}, { size: 'medium' }])).toEqual([3, 3, 3]);
  expect(dashboardSpans([{ size: 'wide' }, {}])).toEqual([4, 6]);
  expect(dashboardSpans([{ size: 'small' }, {}])).toEqual([2, 4]);
  expect(dashboardSpans([])).toEqual([]);
});

it('opens the calendars of before as tables with the same entries', () => {
  const [page] = normalizePages([{ id: 'agenda', title: 'Agenda', type: 'calendar', content: '', entries: [{ id: 'a', title: 'Dentista', due: '2027-01-04' }] }]);
  expect(page).toMatchObject({ type: 'database', icon: 'calendar' });
  expect(page.views?.map((view) => [view.id, view.type])).toEqual([['view-calendar', 'calendar'], ['view-table', 'table']]);
  expect(page.entries[0].due).toBe('2027-01-04');
  expect(normalizePages([page])[0]).toEqual(page);
});
