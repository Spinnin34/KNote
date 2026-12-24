const KEY = 'knote.last-page.v1';

export function readLastPage(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}
export function saveLastPage(id: string): void {
  try { localStorage.setItem(KEY, id); } catch { /* Private windows: it will open on the home page. */ }
}
/**
 * The page to go back to, unless the address already asks for one. An icon on the phone's home screen always opens
 * the address it was saved with, so there the last page wins.
 */
export function pageToResume(): string | null {
  const installed = window.matchMedia?.('(display-mode: standalone)').matches === true
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return window.location.hash.length > 1 && !installed ? null : readLastPage();
}
