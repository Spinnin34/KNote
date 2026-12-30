import type { DatabaseView, PageType } from './types.js';

/** What can be chosen when creating a page: a calendar is a table that opens as one. */
export type NewPageKind = PageType | 'calendar';

export function calendarViews(): DatabaseView[] {
  const base = { filters: [], match: 'all' as const, sorts: [], hidden: ['content', 'priority'] };
  return [
    { ...base, id: 'view-calendar', name: 'Calendario', type: 'calendar', dateBy: 'due', colorBy: 'tags' },
    { ...base, id: 'view-table', name: 'Tabla', type: 'table', sorts: [{ property: 'due', direction: 'asc' }] },
  ];
}

/**
 * Calendars used to be a type of page of their own. They are read as the table they are now, with the same
 * entries. Always the same result, so that two people who open an old one agree on its views.
 */
export function withoutCalendarType<T extends object>(page: T): T {
  const old = page as { type?: unknown; icon?: unknown; views?: unknown };
  if (old.type !== 'calendar') return page;
  return { ...page, type: 'database', icon: old.icon ?? 'calendar', views: Array.isArray(old.views) && old.views.length ? old.views : calendarViews() };
}
