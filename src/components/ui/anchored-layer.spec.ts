import { describe, expect, it } from 'vitest';
import { getAnchoredLayerPosition } from './anchored-layer';

const box = (left: number, top: number, width: number, height: number) => {
  const element = document.createElement('div');
  element.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) });
  Object.defineProperties(element, { offsetWidth: { value: width }, offsetHeight: { value: height } });
  return element;
};
const place = (anchor: HTMLElement, layer: HTMLElement) => getAnchoredLayerPosition(anchor, layer, { side: 'bottom', align: 'end', sideOffset: 8, alignOffset: 0 });

describe('anchored layer', () => {
  it('never covers the button that opens it, however tall it is', () => {
    const anchor = box(400, 120, 100, 32);
    const position = place(anchor, box(0, 0, 320, 5_000));
    expect(position.side).toBe('bottom');
    expect(position.top).toBe(160);
    expect(position.top + position.maxHeight).toBeLessThanOrEqual(window.innerHeight - 8);
  });

  it('goes above when there is more room there, and stops before the button', () => {
    const top = window.innerHeight - 60;
    const position = place(box(400, top, 100, 32), box(0, 0, 320, 300));
    expect(position.side).toBe('top');
    expect(position.top + 300).toBe(top - 8);
  });
});
