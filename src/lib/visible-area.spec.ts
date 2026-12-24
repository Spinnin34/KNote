import { afterEach, describe, expect, it, vi } from 'vitest';
import { caretRect, distanceToShow, isKeyboard, opensKeyboard, visibleArea } from './visible-area';

afterEach(() => { vi.unstubAllGlobals(); });
const seen = (view: object) => vi.stubGlobal('visualViewport', { offsetTop: 0, offsetLeft: 0, width: window.innerWidth, scale: 1, ...view });

describe('visibleArea', () => {
  it('leaves out what the keyboard covers', () => {
    seen({ offsetTop: 40, height: 300 });
    expect(visibleArea()).toMatchObject({ top: 40, height: 300, bottom: 340 });
  });
  it('keeps clear of the bar an iPhone floats over the keyboard', () => {
    seen({ height: window.innerHeight - 300 });
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X)');
    expect(visibleArea().height).toBe(window.innerHeight - 320);
    seen({ height: window.innerHeight });
    expect(visibleArea().height).toBe(window.innerHeight);
    vi.restoreAllMocks();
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

describe('caretRect', () => {
  const box = (top: number, height: number) => ({ top, bottom: top + height, height }) as DOMRect;
  function caretIn(text: string, offset: number, tall: number) {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    document.body.replaceChildren(paragraph);
    paragraph.getBoundingClientRect = () => box(0, tall);
    document.getSelection()!.collapse(paragraph.firstChild, offset);
  }
  // Safari gives no measure for a caret between letters, only for the letters.
  const lettersOnly = (rect: DOMRect | null) => vi.spyOn(Range.prototype, 'getClientRects')
    .mockImplementation(function (this: Range) { return (this.collapsed || !rect ? [] : [rect]) as unknown as DOMRectList; });
  afterEach(() => { vi.restoreAllMocks(); });

  it('takes the line of the letter beside it when the caret has no measure', () => {
    lettersOnly(box(300, 20));
    caretIn('un texto largo', 14, 400);
    expect(caretRect()).toMatchObject({ top: 300, bottom: 320 });
  });
  it('never takes a tall paragraph for the caret, which would make the page jump', () => {
    lettersOnly(null);
    caretIn('un texto largo', 14, 400);
    expect(caretRect()).toBeNull();
  });
});
