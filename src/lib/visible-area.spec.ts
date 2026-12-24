import { afterEach, describe, expect, it, vi } from 'vitest';
import { distanceToShow, isKeyboard, opensKeyboard, visibleArea } from './visible-area';

afterEach(() => { vi.unstubAllGlobals(); });
const seen = (view: object) => vi.stubGlobal('visualViewport', { offsetTop: 0, offsetLeft: 0, width: window.innerWidth, scale: 1, ...view });

describe('visibleArea', () => {
  it('leaves out what the keyboard covers', () => {
    seen({ offsetTop: 40, height: 300 });
    expect(visibleArea()).toMatchObject({ top: 40, height: 300, bottom: 340 });
  });
  it('ignores pinching in', () => {
    seen({ scale: 2, height: 300 });
    expect(visibleArea()).toMatchObject({ top: 0, height: window.innerHeight });
  });
});

it('tells a keyboard from the browser bars', () => {
  expect(isKeyboard(812, 430)).toBe(true);
  expect(isKeyboard(812, 730)).toBe(false);
});

it('moves only as much as needed, and never hides the start of what it shows', () => {
  expect(distanceToShow(100, 120, 60, 400)).toBe(0);
  expect(distanceToShow(420, 440, 60, 400)).toBe(40);
  expect(distanceToShow(20, 40, 60, 400)).toBe(-40);
  expect(distanceToShow(80, 900, 60, 400)).toBe(20);
});

it('knows which fields bring the keyboard up', () => {
  const field = (type: string) => Object.assign(document.createElement('input'), { type });
  expect(opensKeyboard(field('text'))).toBe(true);
  expect(opensKeyboard(field('checkbox'))).toBe(false);
  expect(opensKeyboard(Object.assign(field('text'), { readOnly: true }))).toBe(false);
  expect(opensKeyboard(document.createElement('button'))).toBe(false);
});
