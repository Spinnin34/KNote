/** The parts of a drawn element that matter for showing it before it has been saved. */
export interface DraftElement { id: string; type?: string; version: number; versionNonce: number; index?: string | null; points?: readonly unknown[]; pressures?: readonly unknown[] }
/** A stroke in progress only carries the points added after the first `from`. */
export interface DraftUpdate { element: DraftElement; from?: number }
export interface BoardDraft { updates: DraftUpdate[]; gone: string[] }

export const sameVersion = (left: DraftElement, right: DraftElement): boolean => left.version === right.version && left.versionNonce === right.versionNonce;
/** The rule that also decides which of two crossed edits stays. */
export const isNewer = (left: DraftElement, right: DraftElement): boolean => left.version > right.version || (left.version === right.version && left.versionNonce < right.versionNonce);

export function draftUpdate(element: DraftElement, sentPoints: number): DraftUpdate {
  if (!sentPoints || !element.points || element.points.length < sentPoints) return { element };
  return { from: sentPoints, element: { ...element, points: element.points.slice(sentPoints), ...(element.pressures ? { pressures: element.pressures.slice(sentPoints) } : {}) } };
}

/** Null when the beginning of the stroke is missing: the saved version will bring it. */
export function readDraft({ element, from }: DraftUpdate, known: DraftElement | undefined): DraftElement | null {
  if (!from) return element;
  if (!known?.points || known.points.length < from) return null;
  return {
    ...element, points: [...known.points.slice(0, from), ...element.points ?? []],
    ...(element.pressures ? { pressures: [...(known.pressures ?? []).slice(0, from), ...element.pressures] } : {}),
  };
}

export function byIndex<T extends DraftElement>(elements: T[]): T[] {
  if (!elements.every((element) => typeof element.index === 'string')) return elements;
  return elements.sort((left, right) => left.index! < right.index! ? -1 : left.index! > right.index! ? 1 : left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
}
