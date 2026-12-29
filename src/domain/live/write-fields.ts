import { nextTick } from 'vue';
import { clone, sameValue } from './page-patch';
import { mapOffset, textHunks } from './text-merge';

/**
 * Writes only what is different and keeps the objects of tasks and fields, so that
 * the rest of the screen, and whoever is in the middle of using it, stay as they are.
 */
export function writeFields(target: object, source: object): void {
  const [current, next] = [target as Record<string, unknown>, source as Record<string, unknown>];
  for (const key of new Set([...Object.keys(current), ...Object.keys(next)])) {
    if (sameValue(current[key], next[key])) continue;
    if (next[key] === undefined) delete current[key];
    else current[key] = keepItems(current[key], next[key]);
  }
}
function keepItems(current: unknown, next: unknown): unknown {
  const hasId = (item: unknown): item is { id: string } => typeof (item as { id?: unknown } | null)?.id === 'string';
  if (!Array.isArray(current) || !Array.isArray(next) || !next.length || !next.every(hasId) || !current.every(hasId)) return clone(next);
  const known = new Map(current.map((item) => [item.id, item]));
  return next.map((item) => {
    const existing = known.get(item.id);
    if (!existing) return clone(item);
    writeFields(existing, item);
    return existing;
  });
}

/** A title someone else changes while it is being written here must not send the caret to its end. */
export function keepFieldCaret(): void {
  const field = document.activeElement;
  if (!(field instanceof HTMLTextAreaElement || (field instanceof HTMLInputElement && field.selectionStart !== null))) return;
  const { value, selectionStart, selectionEnd, selectionDirection } = field;
  void nextTick(() => {
    if (field.value === value || document.activeElement !== field) return;
    const hunks = textHunks(value, field.value, false);
    field.setSelectionRange(mapOffset(selectionStart ?? 0, hunks), mapOffset(selectionEnd ?? 0, hunks), selectionDirection ?? undefined);
  });
}
