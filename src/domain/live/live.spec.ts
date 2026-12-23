// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { PageEntry, WorkspacePage } from '../workspace/types';
import { applyPagePatch, diffPage, mergePage, mergeWhiteboard } from './page-patch';
import { applyHunks, mapOffset, mergeText, textHunks } from './text-merge';

const rich = (html: string) => 'knote-rich-v1:' + html;
const entry = (id: string, more: Partial<PageEntry> = {}): PageEntry => ({ id, title: id, status: 'Por hacer', content: '', tags: [], subtasks: [], done: false, ...more });
const page = (more: Partial<WorkspacePage> = {}): WorkspacePage => ({
  id: 'p', title: 'Plan', type: 'doc', parentId: null, content: '', favorite: false, createdAt: 1, updatedAt: 1, entries: [], ...more,
});

describe('text', () => {
  it('describes any edit exactly', () => {
    let seed = 7;
    const random = (max: number) => { seed = (seed * 48271) % 2147483647; return seed % max; };
    const pieces = ['<p>', '</p>', 'hola ', 'mundo', '&amp;', ' ', '😀', '<strong>', 'a', '\n'];
    const make = () => Array.from({ length: random(40) }, () => pieces[random(pieces.length)]).join('');
    for (let round = 0; round < 600; round += 1) {
      const before = make();
      const after = random(3) ? before.slice(0, random(before.length + 1)) + make() + before.slice(random(before.length + 1)) : make();
      expect(applyHunks(before, textHunks(before, after, round % 2 === 0))).toBe(after);
    }
  });
  it('keeps what both people write, even inside one word', () => {
    expect(mergeText('Hola mundo', 'Hola gran mundo', 'Hola mundo feliz')).toBe('Hola gran mundo feliz');
    expect(mergeText('casa', 'casas', 'la casa')).toBe('la casas');
    expect(mergeText('uno', 'uno mío', 'uno suyo')).toBe('uno suyo mío');
  });
  it('merges formatting and writing in different paragraphs', () => {
    expect(mergeText(rich('<p>uno</p><p>dos</p>'), rich('<p><strong>uno</strong></p><p>dos</p>'), rich('<p>uno</p><p>dos!</p><p>tres</p>')))
      .toBe(rich('<p><strong>uno</strong></p><p>dos!</p><p>tres</p>'));
  });
  it('keeps two new paragraphs added at the same place', () => {
    const merged = mergeText(rich('<p>a</p>'), rich('<p>a</p><p>mío</p>'), rich('<p>a</p><p>suyo</p>'));
    expect(merged).toContain('mío');
    expect(merged).toContain('suyo');
    expect(merged.match(/<p>/g)).toHaveLength(merged.match(/<\/p>/g)!.length);
  });
  it('merges different cells of the same document table', () => {
    const table = (rows: string[][]) => rich(`<div class="knote-table-block" contenteditable="false" data-knote-table="${JSON.stringify({ caption: 'T', headers: ['A', 'B'], rows }).replaceAll('"', '&quot;')}"><br></div>`);
    const merged = mergeText(table([['1', '2'], ['3', '4']]), table([['uno', '2'], ['3', '4']]), table([['1', '2'], ['3', 'cuatro']]));
    expect(merged).toBe(table([['uno', '2'], ['3', 'cuatro']]));
  });
  it('never leaves broken tags behind', () => {
    const base = rich('<p>uno dos tres</p>');
    const merged = mergeText(base, rich('<h2>uno dos tres</h2>'), rich('<p>uno <em>dos</em> tres</p>'));
    const stack: string[] = [];
    for (const [, closing, tag] of merged.matchAll(/<(\/?)(\w+)>/g)) { if (closing) expect(stack.pop()).toBe(tag); else stack.push(tag); }
    expect(stack).toEqual([]);
  });
  it('moves the caret with the text around it', () => {
    expect(mapOffset(8, textHunks('Hola mundo', 'Hola gran mundo', false))).toBe(13);
    expect(mapOffset(2, textHunks('Hola mundo', 'Hola gran mundo', false))).toBe(2);
  });
});

describe('pages', () => {
  it('repeats a patch on the same revision', () => {
    const before = page({ content: 'uno', icon: 'star', entries: [entry('a'), entry('b')] });
    const after = page({ content: 'uno dos', updatedAt: 5, entries: [entry('b', { title: 'B' }), entry('c')] });
    const patch = diffPage(before, after)!;
    expect(patch.entries!.put.map((item) => item.id)).toEqual(['b', 'c']);
    expect(applyPagePatch(before, JSON.parse(JSON.stringify(patch)))).toEqual(JSON.parse(JSON.stringify(after)));
    expect(diffPage(before, { ...before, updatedAt: 9 })).toBeNull();
  });
  it('refuses changes to where the page lives', () => {
    expect(() => applyPagePatch(page(), { set: { parentId: 'x' } })).toThrow();
    expect(diffPage(page(), page({ favorite: true }))).toBeNull();
  });
  it('merges rows, cells, subtasks, moves and removals', () => {
    const base = page({ type: 'database', entries: [entry('a', { subtasks: [{ ...entry('s'), done: false }] }), entry('b'), entry('c')] });
    const local = page({ type: 'database', entries: [entry('c'), entry('a', { status: 'Hecho', subtasks: [{ ...entry('s'), done: true }] }), entry('mine')] });
    const remote = page({ type: 'database', entries: [entry('a', { title: 'Nuevo', subtasks: [{ ...entry('s', { title: 'S' }), done: false }] }), entry('b'), entry('c'), entry('theirs')] });
    const merged = mergePage(base, local, remote);
    expect(merged.entries.map((item) => item.id).sort()).toEqual(['a', 'c', 'mine', 'theirs']);
    expect(merged.entries.findIndex((item) => item.id === 'c')).toBeLessThan(merged.entries.findIndex((item) => item.id === 'a'));
    expect(merged.entries.find((item) => item.id === 'a')).toMatchObject({ title: 'Nuevo', status: 'Hecho', subtasks: [{ title: 'S', done: true }] });
  });
  it('merges drawings by element and forgets unused images', () => {
    const shape = (id: string, version = 1, more = {}) => ({ id, version, versionNonce: 1, ...more });
    const scene = (elements: object[], files = {}) => JSON.stringify({ elements, appState: {}, files });
    const base = scene([shape('a'), shape('b')]);
    const merged = JSON.parse(mergeWhiteboard(base, scene([shape('a', 2), shape('b'), shape('n')]), scene([shape('a'), shape('i', 1, { fileId: 'f' })], { f: { id: 'f' }, x: { id: 'x' } })));
    expect(merged.elements.map((item: { id: string }) => item.id).sort()).toEqual(['a', 'i', 'n']);
    expect(merged.elements.find((item: { id: string }) => item.id === 'a').version).toBe(2);
    expect(Object.keys(merged.files)).toEqual(['f']);
  });
});
