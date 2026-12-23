import type { WorkspacePage } from './types';

export interface FolderPreview {
  kind: 'text' | 'columns' | 'rows' | 'icon';
  /** What the page holds, in a few words. */
  summary: string;
  text?: string;
  columns?: { status: string; count: number }[];
  rows?: { label: string; done: boolean }[];
}

const STATUSES = ['Por hacer', 'En curso', 'Hecho'];
const count = (amount: number, one: string, many: string) => `${amount} ${amount === 1 ? one : many}`;

/** The first words of a document, without its markup or its embedded pictures. */
export function pageExcerpt(html: string, length = 220): string {
  const text = html.slice(0, 6000)
    .replace(/<(style|script)[\s\S]*?(<\/\1>|$)/gi, ' ')
    .replace(/<[^>]*(>|$)/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
  return text.length > length ? text.slice(0, length).trimEnd() + '…' : text;
}

/** What a page looks like from outside: enough to recognise it without opening it. */
export function folderPreview(page: WorkspacePage, pages: readonly WorkspacePage[]): FolderPreview {
  if (page.type === 'folder') {
    const inside = pages.filter((item) => item.parentId === page.id);
    const summary = count(inside.length, 'página', 'páginas');
    return inside.length
      ? { kind: 'rows', summary, rows: inside.slice(0, 3).map((item) => ({ label: item.title || 'Sin título', done: false })) }
      : { kind: 'icon', summary };
  }
  if (page.type === 'doc') {
    const text = pageExcerpt(page.content);
    return text ? { kind: 'text', summary: '', text } : { kind: 'icon', summary: '' };
  }
  if (page.type === 'code') {
    const text = page.content.slice(0, 220).trim();
    return text ? { kind: 'text', summary: '', text } : { kind: 'icon', summary: '' };
  }
  if (page.type === 'whiteboard' || !page.entries.length) return { kind: 'icon', summary: '' };
  if (page.type === 'board') {
    return {
      kind: 'columns', summary: count(page.entries.length, 'tarjeta', 'tarjetas'),
      columns: STATUSES.map((status) => ({ status, count: page.entries.filter((entry) => entry.status === status).length })),
    };
  }
  const done = page.entries.filter((entry) => entry.status === 'Hecho').length;
  return {
    kind: 'rows',
    summary: page.type === 'tasks' ? `${done} de ${page.entries.length} hechas`
      : page.type === 'calendar' ? count(page.entries.length, 'evento', 'eventos') : count(page.entries.length, 'fila', 'filas'),
    rows: page.entries.slice(0, 3).map((entry) => ({ label: entry.title || 'Sin título', done: entry.status === 'Hecho' })),
  };
}
