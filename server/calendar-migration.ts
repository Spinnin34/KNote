import { randomUUID } from 'node:crypto';
import type { Db } from 'mongodb';
import { withoutCalendarType } from '../src/domain/workspace/calendar-pages.js';
import { HISTORY_DAYS, historyOf, pagesOf } from './mcp/store.js';

/** Turns the calendars that were stored as a type of page into tables. Each one is kept in the history as it was. */
export async function convertCalendars(db: Db): Promise<number> {
  let converted = 0;
  for (const stored of await pagesOf(db).find({ 'page.type': 'calendar' }).toArray()) {
    const { owner, pageId, revision, page } = stored;
    const now = Date.now();
    // Whoever has it open may be writing: a page that changed meanwhile waits for the next start, and is read as a table until then.
    const { matchedCount } = await pagesOf(db).updateOne({ owner, pageId, revision }, { $set: { page: withoutCalendarType(page), revision: revision + 1 } });
    if (!matchedCount) continue;
    await historyOf(db).insertOne({
      _id: randomUUID(), owner, pageId, by: owner, action: 'calendar_to_table', deleted: false, title: String(page.title ?? ''),
      page, revision, createdAt: now, expiresAt: new Date(now + HISTORY_DAYS * 86_400_000),
    });
    converted += 1;
  }
  return converted;
}
