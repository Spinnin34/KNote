import { describe, expect, it } from 'vitest';
import { swipeOf } from './useTouchNavigation';

describe('swipeOf', () => {
  it('reads a quick horizontal movement', () => {
    expect(swipeOf(120, 10, 200)).toBe('right');
    expect(swipeOf(-120, -20, 200)).toBe('left');
  });
  it('leaves scrolling, taps and slow drags alone', () => {
    expect(swipeOf(90, 80, 200)).toBeNull();
    expect(swipeOf(20, 0, 80)).toBeNull();
    expect(swipeOf(200, 0, 900)).toBeNull();
  });
});
