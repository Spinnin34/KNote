import { walkTasks } from '@/domain/workspace/task-tree';
import type { WorkspacePage } from '@/domain/workspace/types';

const reference = /(?:knote-asset:|data-asset-id=["'])([\da-f-]{20,64})/gi;

/** Every stored image a page uses: cover, documents, tasks and whiteboards. */
export function pageAssetIds(page: Partial<WorkspacePage>): string[] {
  const ids = new Set<string>();
  const collect = (value: unknown) => {
    if (typeof value === 'string') for (const match of value.matchAll(reference)) ids.add(match[1]);
  };
  collect(page.banner);
  collect(page.content);
  for (const entry of walkTasks(page.entries)) {
    collect(entry.content);
    Object.values(entry.fields ?? {}).forEach(collect);
  }
  return [...ids];
}
