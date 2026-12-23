import type { AppState } from '@excalidraw/excalidraw/types';
import { isHex, MAX_RECENT } from './whiteboard-colors';

const STORAGE_KEY = 'knote.whiteboard-settings.v1';

// null marks the arrowheads, the only styles that may hold "none".
const styleTypes = {
  currentItemStrokeColor: 'string', currentItemBackgroundColor: 'string', currentItemFillStyle: 'string',
  currentItemStrokeWidth: 'number', currentItemStrokeStyle: 'string', currentItemRoughness: 'number',
  currentItemOpacity: 'number', currentItemFontFamily: 'number', currentItemFontSize: 'number',
  currentItemTextAlign: 'string', currentItemStartArrowhead: null, currentItemEndArrowhead: null,
  currentItemRoundness: 'string', currentItemArrowType: 'string',
  gridModeEnabled: 'boolean', objectsSnapModeEnabled: 'boolean',
} as const;

type StyleKey = keyof typeof styleTypes;
export type WhiteboardStyle = Partial<Pick<AppState, StyleKey>>;
export interface WhiteboardSettings { style: WhiteboardStyle; dots: boolean; inspector: boolean; locked: boolean; colors: string[] }

/** Keep only the drawing options, dropping anything missing or malformed. */
export function pickWhiteboardStyle(source: unknown): WhiteboardStyle {
  if (!source || typeof source !== 'object') return {};
  const values = source as Record<string, unknown>;
  return Object.fromEntries(Object.entries(styleTypes).flatMap(([key, type]) => {
    const value = values[key];
    const valid = type === null ? value === null || typeof value === 'string' : typeof value === type;
    return valid ? [[key, value]] : [];
  }));
}

export function changedStyleKeys(before: WhiteboardStyle, after: WhiteboardStyle): StyleKey[] {
  return (Object.keys(styleTypes) as StyleKey[]).filter((key) => before[key] !== after[key]);
}

export function readWhiteboardSettings(): WhiteboardSettings {
  let stored: Partial<Record<keyof WhiteboardSettings, unknown>> = {};
  try { stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {}; } catch { /* Fall back to the defaults. */ }
  return {
    style: pickWhiteboardStyle(stored.style),
    dots: stored.dots !== false,
    inspector: stored.inspector === true,
    locked: stored.locked === true,
    colors: Array.isArray(stored.colors) ? stored.colors.filter(isHex).slice(0, MAX_RECENT) : [],
  };
}

export function writeWhiteboardSettings(settings: WhiteboardSettings): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* They still apply for this visit. */ }
}
