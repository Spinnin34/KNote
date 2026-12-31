import { pageOf } from '@/domain/links';

/** What the open workspace knows about its pages. A published page has none. */
export interface Pages { open: (id: string) => void; title: (id: string) => string | null; find: (words: string) => { id: string; title: string }[] }
let pages: Pages | null = null;
export function connectPages(source: Pages): () => void {
  pages = source;
  return () => { if (pages === source) pages = null; };
}
export const pageTitle = (address: string): string | null => { const id = pageOf(address, window.location.origin); return id ? pages?.title(id) ?? null : null; };
export const findPages = (words: string): { id: string; title: string }[] => pages?.find(words) ?? [];

/** Pages of KNote open here, and everything else in a tab of its own: following a link never closes the notes. */
export function openAddress(address: string, newTab = false): void {
  const page = pageOf(address, window.location.origin);
  if (page && pages && !newTab) pages.open(page);
  // A new tab would stay empty behind the mail or the phone.
  else if (/^(?:mailto|tel):/i.test(address)) window.location.assign(address);
  else window.open(page ? '/#' + encodeURIComponent(page) : address, '_blank', 'noopener,noreferrer');
}
/** For the links inside components and published pages. With a modifier key the browser does what it always does. */
export function followLink(event: MouseEvent): void {
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
  const address = link?.getAttribute('href');
  if (!address || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  // The index of a page leads to its own headings.
  if (address.startsWith('#') && document.getElementById(address.slice(1))) return;
  event.preventDefault();
  openAddress(address);
}
