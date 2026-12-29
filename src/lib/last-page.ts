import { isIosHomeScreenApp } from '@/lib/install-app';

const KEY = 'knote.last-page.v1';

export function readLastPage(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}
export function saveLastPage(id: string): void {
  try { localStorage.setItem(KEY, id); } catch { /* Private windows: it will open on the home page. */ }
}
/**
 * The page to go back to, unless the address already asks for one. An icon on the home screen of an iPhone may open
 * the address it was saved with, so there the last page wins. Elsewhere the installed application starts without a
 * page and also opens the links to KNote, which have to be respected.
 */
export function pageToResume(): string | null {
  return window.location.hash.length > 1 && !isIosHomeScreenApp() ? null : readLastPage();
}
