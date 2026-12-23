import type { LivePageRef } from './protocol';

const pattern = /^shared-([\da-f]{24})-(.+)$/;

/** Pages of other people live next to one's own under an id that says whose they are. */
export function sharedPageId({ owner, page }: LivePageRef): string { return `shared-${owner}-${page}`; }
export function isSharedPageId(id: string): boolean { return pattern.test(id); }
export function sharedPageRef(id: string): LivePageRef | null {
  const match = pattern.exec(id);
  return match ? { owner: match[1], page: match[2] } : null;
}
export function ownPages<T extends { id: string }>(pages: readonly T[]): T[] { return pages.filter((page) => !isSharedPageId(page.id)); }

// Readable on light and dark backgrounds, and easy to tell apart from one another.
const colors = ['#2f7cf6', '#e8590c', '#0ca678', '#ae3ec9', '#e03173', '#c98a00', '#1098ad', '#7048e8'];

/** Everyone sees the same colour for the same person, and two people on a page do not share one while there are enough. */
export function personColor(id: string, everyone: readonly string[] = []): string {
  const taken = new Set<number>();
  let color = 0;
  for (const person of [...new Set([...everyone, id])].sort()) {
    color = Number.parseInt(person.slice(0, 6), 16) % colors.length || 0;
    for (let step = 0; taken.has(color) && step < colors.length; step += 1) color = (color + 1) % colors.length;
    if (person === id) break;
    taken.add(color);
    if (taken.size === colors.length) taken.clear();
  }
  return colors[color];
}
