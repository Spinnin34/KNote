import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pageToResume, saveLastPage } from './last-page';

const installed = (matches: boolean) => vi.stubGlobal('matchMedia', () => ({ matches }));
beforeEach(() => { localStorage.clear(); window.history.replaceState(null, '', '/'); installed(false); });
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

it('goes back to the last page when the address asks for none', () => {
  expect(pageToResume()).toBeNull();
  saveLastPage('notas');
  expect(pageToResume()).toBe('notas');
});
it('respects a link to a page', () => {
  saveLastPage('notas');
  window.history.replaceState(null, '', '/#otra');
  expect(pageToResume()).toBeNull();
});
it('ignores the address an icon of the home screen was saved with', () => {
  saveLastPage('notas');
  window.history.replaceState(null, '', '/#otra');
  installed(true);
  expect(pageToResume()).toBe('notas');
});
