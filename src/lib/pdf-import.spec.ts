import { describe, expect, it } from 'vitest';
import { accentColor, trimmedArea } from './pdf-import';

function picture(width: number, height: number, ink: (x: number, y: number) => boolean): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (ink(x, y)) pixels.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
  return pixels;
}

describe('PDF pictures and colors', () => {
  it('drops blank margins and debris at the border', () => {
    const area = trimmedArea(picture(200, 200, (x, y) => (y < 3 && x > 80 && x < 90) || (x >= 50 && x < 150 && y >= 40 && y < 160)), 200, 200);
    expect(area).toEqual({ left: 45, top: 35, right: 155, bottom: 165 });
  });

  it('leaves full pictures untouched', () => {
    expect(trimmedArea(picture(100, 80, () => true), 100, 80)).toEqual({ left: 0, top: 0, right: 100, bottom: 80 });
  });

  it('ignores neutral text and makes accents readable on both themes', () => {
    expect(accentColor([20, 20, 24])).toBeUndefined();
    const color = accentColor([47, 93, 87])!;
    const [r, g, b] = [1, 3, 5].map((index) => Number.parseInt(color.slice(index, index + 2), 16));
    expect(g).toBeGreaterThan(r);
    expect(g).toBeGreaterThanOrEqual(b);
    expect(g).toBeGreaterThan(110);
  });
});
