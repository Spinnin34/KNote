import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { announce, applyAccessibility, readAccessibility, wantsLessMotion, watchAccessibility } from './accessibility';

beforeEach(() => localStorage.clear());
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('remembers the settings and marks the page with them', () => {
  applyAccessibility({ contrast: 'more', motion: 'less', reading: 'easy' });
  expect(readAccessibility()).toEqual({ contrast: 'more', motion: 'less', reading: 'easy' });
  expect(document.documentElement.dataset).toMatchObject({ contrast: 'more', motion: 'less', reading: 'easy' });
  expect(wantsLessMotion()).toBe(true);
});
it('falls back to the usual look when what is stored makes no sense', () => {
  localStorage.setItem('knote.accessibility.v1', '{"contrast":3');
  expect(readAccessibility()).toEqual({ contrast: 'normal', motion: 'normal', reading: 'normal' });
});
it('follows the device even when nothing was chosen here', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('contrast'), addEventListener() {} }));
  watchAccessibility();
  expect(document.documentElement.dataset.contrast).toBe('more');
  expect(document.documentElement.dataset.motion).toBe('normal');
});
it('says the same thing twice when it happens twice', () => {
  vi.useFakeTimers();
  announce('Movida a Hecho');
  vi.runAllTimers();
  const region = document.querySelector('[role="status"].sr-only')!;
  expect(region.textContent).toBe('Movida a Hecho');
  announce('Movida a Hecho');
  expect(region.textContent).toBe('');
  vi.runAllTimers();
  expect(region.textContent).toBe('Movida a Hecho');
});
