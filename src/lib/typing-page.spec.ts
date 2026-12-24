import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { holdPage, keepScreenStill, releasePage } from './typing-page';

const held = () => document.documentElement.hasAttribute('data-page-held');
function openPage(kind = 'writing', classes = 'knote-main') {
  document.body.innerHTML = `<div class="${classes}"><main class="knote-canvas knote-canvas--${kind}"><input></main></div><input id="outside">`;
  document.querySelector<HTMLInputElement>('.knote-canvas input')!.focus();
}
beforeEach(() => { vi.stubGlobal('innerWidth', 390); vi.stubGlobal('scrollTo', vi.fn()); vi.stubGlobal('scrollBy', vi.fn()); });
afterEach(() => { document.documentElement.removeAttribute('data-page-held'); vi.unstubAllGlobals(); });

it('holds the page being written in, and lets it go', () => {
  openPage();
  holdPage();
  expect(held()).toBe(true);
  releasePage();
  expect(held()).toBe(false);
});
it('leaves alone the pages that already fit themselves above the keyboard, and what is typed elsewhere', () => {
  openPage('whiteboard'); holdPage(); expect(held()).toBe(false);
  openPage('writing', 'knote-main knote-main--inspector'); holdPage(); expect(held()).toBe(false);
  openPage(); document.querySelector<HTMLInputElement>('#outside')!.focus(); holdPage(); expect(held()).toBe(false);
});
it('stops a finger from sliding the screen, but not what scrolls', () => {
  document.body.innerHTML = '<div id="bar"></div><div id="list" style="overflow-y:auto"><p></p></div>';
  const list = document.querySelector('#list')!;
  Object.defineProperties(list, { scrollHeight: { value: 900 }, clientHeight: { value: 300 } });
  const slide = (target: Element) => {
    const event = { touches: [{}], cancelable: true, target, preventDefault: vi.fn() };
    keepScreenStill(event as unknown as TouchEvent);
    return event.preventDefault.mock.calls.length > 0;
  };
  expect(slide(document.querySelector('#bar')!)).toBe(true);
  expect(slide(list.firstElementChild!)).toBe(false);
});
