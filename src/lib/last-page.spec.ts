import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pageToResume, saveLastPage } from './last-page';

beforeEach(() => { localStorage.clear(); window.history.replaceState(null, '', '/'); });
afterEach(() => { vi.unstubAllGlobals(); Reflect.deleteProperty(navigator, 'standalone'); window.history.replaceState(null, '', '/'); });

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
it('respects a link opened by the installed application', () => {
  saveLastPage('notas');
  window.history.replaceState(null, '', '/#otra');
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  expect(pageToResume()).toBeNull();
});
it('ignores the address an icon of the home screen was saved with', () => {
  saveLastPage('notas');
  window.history.replaceState(null, '', '/#otra');
  Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
  expect(pageToResume()).toBe('notas');
});
