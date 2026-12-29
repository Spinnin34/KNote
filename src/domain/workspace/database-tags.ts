import { walkTasks } from './task-tree';
import type { WorkspacePage } from './types';
import { entryTags } from './normalizers';

export function databaseTags(page: WorkspacePage): string[] {
  return [...new Set([...(page.tagOptions || []), ...Array.from(walkTasks(page.entries)).flatMap(entryTags)])]
    .sort((left, right) => left.localeCompare(right, 'es'));
}

export function updateDatabaseTag(page: WorkspacePage, former: string, next: string): void {
  page.tagOptions = databaseTags(page).map((tag) => tag === former ? next : tag).filter(Boolean);
  const colors = page.database?.tagColors;
  if (former && colors?.some((item) => item.name === former)) page.database = { ...page.database, tagColors: colors.flatMap((item) => item.name !== former ? [item] : next ? [{ ...item, name: next }] : []) };
  if (!former) { page.tagOptions.push(next); return; }
  for (const entry of walkTasks(page.entries)) {
    const tags = entryTags(entry);
    if (!tags.includes(former)) continue;
    entry.tags = tags.map((tag) => tag === former ? next : tag).filter(Boolean);
    entry.tag = entry.tags[0];
  }
}

export function databaseTagSelection(value: string | readonly string[] | undefined): string[] {
  return typeof value === 'string' ? [value] : [...(value || [])].slice(0, 12);
}
