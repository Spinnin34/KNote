import { describe, expect, it } from 'vitest';
import { STARTERS, buildStarter } from '@/domain/workspace/starters';
import { normalizeDatabaseViewStates, normalizePages, normalizeTodayTasks } from '@/domain/workspace/normalizers';
import { pageIconOptions } from '@/domain/workspace/page-icons';

describe('starter templates', () => {
  it.each(STARTERS)('$label survives saving and loading as it was made', ({ id }) => {
    const content = buildStarter(id);
    const ids = new Set(content.pages.map((page) => page.id));
    const reloaded = normalizePages(JSON.parse(JSON.stringify(content.pages)));
    expect(ids.size).toBe(content.pages.length);
    expect(ids.has(content.mainId)).toBe(true);
    expect(reloaded.map(({ title, type, icon, content: text }) => ({ title, type, icon, text })))
      .toEqual(content.pages.map(({ title, type, icon, content: text }) => ({ title, type, icon, text })));
    for (const page of content.pages) {
      expect(page.parentId === null || ids.has(page.parentId)).toBe(true);
      if (page.icon) expect(pageIconOptions.some((option) => option.id === page.icon)).toBe(true);
      const fields = new Set(page.fields?.map((field) => field.id));
      page.entries.forEach((entry) => Object.keys(entry.fields ?? {}).forEach((field) => expect(fields.has(field)).toBe(true)));
    }
    expect(normalizeTodayTasks(content.todayTasks)).toEqual(content.todayTasks);
    expect(normalizeDatabaseViewStates(content.databaseViewStates)).toEqual(content.databaseViewStates);
  });

  it('counts its dates from the day it is added, across months', () => {
    const agenda = buildStarter('personal', new Date(2026, 11, 29, 23, 30)).pages.find((page) => page.views?.[0].type === 'calendar');
    expect(agenda?.entries.map((entry) => entry.due)).toEqual(['2026-12-30', '2027-01-02', '2027-01-05', '2027-01-09']);
  });

  it('can be added twice without mixing both copies', () => {
    const first = buildStarter('viaje').pages.map((page) => page.id);
    expect(buildStarter('viaje').pages.some((page) => first.includes(page.id))).toBe(false);
  });
});
