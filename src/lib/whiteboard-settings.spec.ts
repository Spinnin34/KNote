// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { changedStyleKeys, pickWhiteboardStyle, readWhiteboardSettings, writeWhiteboardSettings } from './whiteboard-settings';

const KEY = 'knote.whiteboard-settings.v1';

describe('whiteboard settings', () => {
  beforeEach(() => localStorage.clear());

  it('restores what was saved, including arrows without a head', () => {
    const settings = {
      style: { currentItemStrokeColor: '#e03131', currentItemFontFamily: 6, currentItemEndArrowhead: null },
      dots: false, inspector: true, locked: true, colors: ['#12ab34'],
    };
    writeWhiteboardSettings(settings);
    expect(readWhiteboardSettings()).toEqual(settings);
  });

  it('falls back to the defaults when the stored value is damaged', () => {
    for (const value of ['{', 'null', '{"style":{"currentItemFontFamily":"x"}}']) {
      localStorage.setItem(KEY, value);
      expect(readWhiteboardSettings()).toEqual({ style: {}, dots: true, inspector: false, locked: false, colors: [] });
    }
  });

  it('ignores state that is not a drawing option', () => {
    const style = pickWhiteboardStyle({ currentItemOpacity: 40, scrollX: 10 });
    expect(style).toEqual({ currentItemOpacity: 40 });
    expect(changedStyleKeys({}, style)).toEqual(['currentItemOpacity']);
  });
});
