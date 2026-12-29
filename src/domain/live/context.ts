import { inject, type ComputedRef, type InjectionKey } from 'vue';
import type { LiveVisitor } from '@/composables/useLiveCollaboration';
import type { BoardDraft } from './board-drafts';
import type { LiveCursor, LivePointer } from './protocol';

/** What the editors of a page need to show other people and to be seen by them. */
export interface LiveContext {
  visitors: ComputedRef<LiveVisitor[]>;
  setCursor: (cursor: LiveCursor | null) => void;
  /** Where the others are pointing. It changes with every frame, so it is not reactive. */
  pointers: ReadonlyMap<string, LivePointer>;
  onPointer: (listener: (client: string, pointer: LivePointer | null, time: number) => void) => () => void;
  /** What moment of someone's movements to show on this frame. */
  playTime: (client: string, now: number) => number;
  setPointer: (pointer: LivePointer | null) => void;
  /** Drawings in progress, shown to the others before they are saved. */
  sendDraft: (draft: BoardDraft) => number | null;
  onDraft: (listener: (draft: BoardDraft, client: string, time: number) => void) => () => void;
}
export const liveContextKey: InjectionKey<LiveContext> = Symbol('knote-live');

/** Attributes that mark a row or a card as being used by someone else. */
export function liveEntryAttributes(visitors: readonly LiveVisitor[], entryId: string): Record<string, unknown> {
  const here = visitors.filter(({ cursor }) => cursor?.entry === entryId);
  if (!here.length) return { 'data-entry-id': entryId };
  const names = [...new Set(here.map(({ person }) => person.username || person.name))];
  return { 'data-entry-id': entryId, 'data-live-client': here[0].client, 'data-live-name': names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0], style: { '--knote-person': here[0].color, '--knote-live-name': JSON.stringify(names[0]) } };
}
export function useLiveEntries() {
  const live = inject(liveContextKey, null);
  return {
    entryAttributes: (entryId: string) => liveEntryAttributes(live?.visitors.value ?? [], entryId),
    useEntry: (entryId: string | null) => live?.setCursor(entryId ? { entry: entryId } : null),
  };
}
