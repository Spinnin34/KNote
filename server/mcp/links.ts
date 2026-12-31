import { pageOf } from '../../src/domain/links.js';
import type { WorkspacePage } from '../../src/domain/workspace/types.js';
import { walkTasks } from '../../src/domain/workspace/task-tree.js';
import { contentLinks, unreadLinks } from './markdown.js';

const written = (page: WorkspacePage): string[] => [...(page.type === 'doc' ? [page.content] : []), ...[...walkTasks(page.entries)].map((entry) => entry.content ?? '')].filter(Boolean);
/** The pages that the documents and descriptions lead to. */
export function linkedPages(contents: readonly string[]): string[] {
  const found = new Set<string>();
  for (const content of contents) for (const address of contentLinks(content)) { const page = pageOf(address); if (page) found.add(page); }
  return [...found];
}
export const pageLinks = (page: WorkspacePage): string[] => linkedPages(written(page));

/** Does something that writes Markdown and says which of its links could not be understood. */
export function reviewLinks<T>(write: () => T): { value: T; dropped: string[] } {
  const { value, dropped } = unreadLinks(write);
  return { value, dropped: [...new Set(dropped)] };
}
export function linkNotes(dropped: readonly string[], missing: readonly string[]): string[] {
  const some = (items: readonly string[]) => items.slice(0, 8).map((item) => `«${item.slice(0, 80)}»`).join(', ') + (items.length > 8 ? '…' : '');
  return [
    ...(dropped.length ? [`Estos enlaces se quedaron en texto porque no llevan a ningún sitio que KNote pueda abrir: ${some(dropped)}. Usa una dirección https completa, un correo, tel: o #<id de página>.`] : []),
    ...(missing.length ? [`Hay enlaces a páginas que no existen: ${some(missing)}. Busca el id con list_pages, o usa #<key> para una página creada en la misma llamada.`] : []),
  ];
}

/** Turns `#key` into the page it names, in links of the text and in the addresses of the components. */
export function nameLinks<T>(value: T, ids: ReadonlyMap<string, string>): T {
  if (!ids.size) return value;
  if (typeof value === 'string') return value.replace(/(\]\(\s*<?|"\s*:\s*"|\bhref=")#([^\s"()<>]+)/g, (whole, before: string, key: string) => { const id = ids.get(key); return id ? `${before}#${id}` : whole; }) as T;
  if (Array.isArray(value)) return value.map((item) => nameLinks(item as unknown, ids)) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, nameLinks(item as unknown, ids)])) as T;
  return value;
}
/** A copy of several pages links to its own pages, not to the originals. */
export function relinkPages(page: WorkspacePage, ids: ReadonlyMap<string, string>): WorkspacePage {
  return JSON.parse(JSON.stringify(page).replace(/#([\w-]+)/g, (whole, id: string) => { const next = ids.get(id); return next ? '#' + next : whole; })) as WorkspacePage;
}
