import { expect, it } from 'vitest';
import { addRecentColor, BOARD_COLORS, colorForDark, isHex, MAX_RECENT, seenOnDark } from './whiteboard-colors';

const channels = (hex: string) => [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));

it('offers valid colors without repeating any', () => {
  expect(BOARD_COLORS.every(({ color }) => isHex(color))).toBe(true);
  expect(new Set(BOARD_COLORS.map(({ color }) => color)).size).toBe(60);
});

it('shows on the dark canvas the color that was picked', () => {
  for (const wanted of ['#d08050', '#50a070', '#8080c0', '#e0e0e0']) {
    const seen = channels(seenOnDark(colorForDark(wanted)));
    channels(wanted).forEach((channel, index) => expect(Math.abs(channel - seen[index])).toBeLessThan(14));
  }
});

it('keeps the hue of the colors that the dark canvas is not able to show', () => {
  const [red, green, blue] = channels(seenOnDark(colorForDark('#0000ff')));
  expect(blue).toBeGreaterThan(150);
  expect(blue).toBeGreaterThan(Math.max(red, green) + 60);
  const yellow = channels(seenOnDark(colorForDark('#ffff00')));
  expect(Math.abs(yellow[0] - yellow[1])).toBeLessThan(20);
  expect(yellow[1]).toBeGreaterThan(yellow[2] + 60);
  const reds = channels(seenOnDark(colorForDark('#ff0000')));
  expect(reds[0]).toBeGreaterThan(Math.max(reds[1], reds[2]) + 80);
});

it('remembers the latest own colors, once each', () => {
  expect(addRecentColor(['#111111', '#222222'], '#222222')).toEqual(['#222222', '#111111']);
  expect(addRecentColor([], 'transparent')).toEqual([]);
  expect(addRecentColor([], BOARD_COLORS[5].color)).toEqual([]);
  const many = Array.from({ length: 20 }, (_, index) => '#0000' + String(index + 10)).reduce(addRecentColor, [] as string[]);
  expect(many).toHaveLength(MAX_RECENT);
});
