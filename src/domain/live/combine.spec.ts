import { describe, expect, it } from 'vitest';
import { defaultPreferences } from '../workspace/constants';
import type { PageEntry, WorkspacePage } from '../workspace/types';
import { combinePages, combineState } from './combine';

const page = (more: Partial<WorkspacePage> = {}): WorkspacePage => ({
  id: 'a', title: 'Viaje', type: 'doc', parentId: null, content: 'knote-rich-v1:<p>Hotel</p><p>Vuelo</p>', favorite: false, createdAt: 1, updatedAt: 1, entries: [], ...more,
});
const rich = (...lines: string[]) => 'knote-rich-v1:' + lines.map((line) => `<p>${line}</p>`).join('');
const entry = (id: string, more: Partial<PageEntry> = {}): PageEntry => ({ id, title: id, status: 'Por hacer', ...more });

describe('combining two versions', () => {
  it('keeps edits in different places, and new paragraphs at the same one', () => {
    expect(combinePages(page(), page({ content: rich('Hotel Sol', 'Vuelo') }), page({ title: 'Viaje a Roma', content: rich('Hotel', 'Vuelo a las 9'), updatedAt: 5 })))
      .toMatchObject({ title: 'Viaje a Roma', content: rich('Hotel Sol', 'Vuelo a las 9'), updatedAt: 5 });
    const both = combinePages(page(), page({ content: rich('Hotel', 'Vuelo', 'Mapa') }), page({ content: rich('Hotel', 'Vuelo', 'Visado') }));
    expect(both?.content).toContain('Mapa');
    expect(both?.content).toContain('Visado');
  });

  it('asks when both changed the same thing', () => {
    expect(combinePages(page(), page({ title: 'Viaje a Roma' }), page({ title: 'Viaje a París' }))).toBeNull();
    expect(combinePages(page(), page({ content: rich('Hostal', 'Vuelo') }), page({ content: rich('Camping', 'Vuelo') }))).toBeNull();
    expect(combinePages(page(), page({ content: rich('Hoteles', 'Vuelo') }), page({ content: rich('Hotelito', 'Vuelo') }))).toBeNull();
    const row = (title: string) => page({ type: 'tasks', content: '', entries: [entry('1', { title })] });
    expect(combinePages(row('Hotel'), row('Hostal'), row('Camping'))).toBeNull();
    // In the same paragraph, different words are different things.
    expect(combinePages(page({ content: rich('Hotel en el centro') }), page({ content: rich('Hostal en el centro') }), page({ content: rich('Hotel en el puerto') }))?.content).toBe(rich('Hostal en el puerto'));
  });

  it('combines rows and cells, but not two values for the same cell', () => {
    const table = (...entries: PageEntry[]) => page({ type: 'database', content: '', entries });
    const base = table(entry('1'), entry('2'));
    const merged = combinePages(base, table(entry('1', { status: 'Hecho' }), entry('2'), entry('3')), table(entry('1', { due: '2027-01-09' }), entry('2'), entry('4')));
    expect(merged?.entries.map(({ id }) => id).sort()).toEqual(['1', '2', '3', '4']);
    expect(merged?.entries.find(({ id }) => id === '1')).toMatchObject({ status: 'Hecho', due: '2027-01-09' });
    // Crossed values have the same words on both sides, and still one of each pair would be lost.
    expect(combinePages(base, table(entry('1', { due: '2027-01-02' }), entry('2', { due: '2027-02-01' })), table(entry('1', { due: '2027-02-01' }), entry('2', { due: '2027-01-02' })))).toBeNull();
  });

  it('does not ask about a star or the order, and never mixes code at the same line', () => {
    expect(combinePages(page(), page({ sortOrder: 2, updatedAt: 3 }), page({ sortOrder: 9, updatedAt: 4 }))?.sortOrder).toBe(2);
    const code = (content: string) => page({ type: 'code', content });
    expect(combinePages(code('a = 1\n'), code('a = 1\nb = 2\n'), code('a = 1\nc = 3\n'))).toBeNull();
  });

  it('combines the tasks of today and asks about the same one', () => {
    const state = (...titles: [string, string][]) => ({ todayTasks: titles.map(([id, title]) => ({ id, title, done: false, group: '' })), preferences: defaultPreferences, databaseViewStates: {} });
    const merged = combineState(state(['1', 'Pan']), state(['1', 'Pan'], ['2', 'Leche']), state(['1', 'Pan integral']));
    expect(merged?.todayTasks.map(({ title }) => title).sort()).toEqual(['Leche', 'Pan integral']);
    expect(combineState(state(['1', 'Pan']), state(['1', 'Pan blanco']), state(['1', 'Pan integral']))).toBeNull();
  });
});
