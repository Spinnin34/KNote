import type { DatabaseView, PageEntry, WorkspacePage } from '../workspace/types';
import { taskPath, walkTasks } from '../workspace/task-tree.js';
import { findProperty, pageStages, propertyChoices, setPropertyValue } from './properties.js';
import { matchesView, sortEntries } from './views.js';
import { today } from './formula.js';

/** Puts an entry next to another one of the same list. */
export function placeEntry(page: WorkspacePage, id: string, target: string, after: boolean): boolean {
  if (id === target) return false;
  const path = taskPath(page.entries, id);
  const siblings = path.length > 1 ? path.at(-2)?.subtasks : page.entries;
  const from = siblings?.findIndex((entry) => entry.id === id) ?? -1;
  if (!siblings || from < 0 || !siblings.some((entry) => entry.id === target)) return false;
  const [entry] = siblings.splice(from, 1);
  siblings.splice(siblings.findIndex((item) => item.id === target) + Number(after), 0, entry);
  return true;
}

/** What a view shows. A row stays when one of its subtasks matches, so that the match can be reached. */
export function visibleEntries(page: WorkspacePage, view: DatabaseView, query: string): { entries: PageEntry[]; children: (entry: PageEntry) => PageEntry[] } {
  const now = today();
  const plain = { filters: [], match: 'all' as const };
  const narrowed = view.filters.length > 0 || Boolean(query.trim());
  const shown = new Set<string>();
  const include = (entry: PageEntry): boolean => {
    const below = (entry.subtasks ?? []).map(include).includes(true);
    const match = below || matchesView(page, entry, view, query, now);
    if (match) shown.add(entry.id);
    return match;
  };
  const children = (entry: PageEntry) => sortEntries(page, (entry.subtasks ?? []).filter((item) => !narrowed || shown.has(item.id)), view.sorts);
  if (narrowed && view.type === 'table') {
    page.entries.forEach(include);
    return { entries: sortEntries(page, page.entries.filter((entry) => shown.has(entry.id)), view.sorts), children };
  }
  const found = (entry: PageEntry) => !query.trim() || [...walkTasks([entry])].some((item) => matchesView(page, item, plain, query, now));
  const matching = narrowed ? page.entries.filter((entry) => matchesView(page, entry, view, '', now) && found(entry)) : page.entries;
  return { entries: sortEntries(page, matching, view.sorts), children: (entry) => entry.subtasks ?? [] };
}

/** Gives a new entry what the filters ask for, so that it does not vanish as soon as it is created. */
export function fitFilters(page: WorkspacePage, entry: PageEntry, view: DatabaseView): void {
  if (view.match === 'any' && view.filters.length > 1) return;
  for (const rule of view.filters) {
    const property = findProperty(page, rule.property);
    if (!property || property.type === 'title') continue;
    if (rule.operator === 'today') setPropertyValue(page, entry, property, today());
    if (!rule.value || !['is', 'contains'].includes(rule.operator)) continue;
    if (property.type === 'status') setPropertyValue(page, entry, property, (pageStages(page).find((stage) => stage.id === rule.value) ?? pageStages(page).find((stage) => stage.status === rule.value))?.id ?? '');
    else if (property.kind !== 'choice' && property.kind !== 'choices') setPropertyValue(page, entry, property, rule.value);
    else if (property.type === 'tags' || propertyChoices(page, property).some((choice) => choice.id === rule.value)) setPropertyValue(page, entry, property, property.kind === 'choices' ? [rule.value] : rule.value);
  }
}
