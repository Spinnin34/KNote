import { sequenceEdits } from '../../src/domain/live/text-merge.js';
import type { WorkspacePage } from '../../src/domain/workspace/types.js';
import { describeScene, readScene } from './board.js';
import { describeSetup } from './database.js';
import { describeEntry, ENTRY_PAGES } from './entries.js';
import { contentMarkdown } from './markdown.js';

const SAMPLE_LINES = 6;
const SAMPLE_CHARS = 140;
const CONTEXT = 2;

/** A page as lines of text, in the words the tools use, so that two versions can be compared as in git. */
export function pageLines(page: WorkspacePage): string[] {
  const place = { title: page.title, folder: page.parentId ?? null, icon: page.icon, iconColor: page.iconColor, cover: page.banner && (page.banner.length > 200 ? 'image' : page.banner), favorite: page.favorite || undefined };
  const lines = Object.entries(place).filter(([, value]) => value !== undefined && value !== null && value !== '').map(([key, value]) => `${key}: ${value}`);
  if (page.type === 'code') return [...lines, ...page.content.split('\n')];
  if (page.type === 'whiteboard') {
    try { return [...lines, ...describeScene(readScene(page.content)).map((shape) => JSON.stringify(shape))]; } catch { return [...lines, page.content]; }
  }
  if (ENTRY_PAGES.has(page.type)) {
    // Each setting in a line of its own, so that one new view does not look like a new table.
    const setup = Object.entries(describeSetup(page)).flatMap(([key, value]) => (Array.isArray(value) ? value.map((item) => `${key}: ${JSON.stringify(item)}`) : [`${key}: ${JSON.stringify(value)}`]));
    const tags = page.tagOptions?.length ? [`tags: ${page.tagOptions.join(', ')}`] : [];
    return [...lines, ...setup, ...tags, ...page.entries.map((entry) => JSON.stringify(describeEntry(page, entry, true)))];
  }
  return [...lines, ...contentMarkdown(page.content).split('\n').filter((line) => line.trim())];
}

export interface Difference { added: number; removed: number; text: string }

export function comparePages(before: WorkspacePage, after: WorkspacePage): Difference {
  const [old, now] = [pageLines(before), pageLines(after)];
  const edits = sequenceEdits(old, now);
  const rows: string[] = [];
  let shown = 0;
  let [added, removed] = [0, 0];
  edits.forEach(({ start, end, from, to }, index) => {
    const lead = Math.max(shown, start - CONTEXT);
    if (lead > shown || !rows.length) rows.push(`@@ line ${lead + 1} @@`);
    rows.push(...old.slice(lead, start).map((line) => '  ' + line), ...old.slice(start, end).map((line) => '- ' + line), ...now.slice(from, to).map((line) => '+ ' + line));
    shown = Math.min(end + CONTEXT, edits[index + 1]?.start ?? old.length, old.length);
    rows.push(...old.slice(end, shown).map((line) => '  ' + line));
    added += to - from;
    removed += end - start;
  });
  return { added, removed, text: rows.join('\n') };
}

/** What a change did, in a few lines, to be kept next to it in the history. */
export function summarize(before: WorkspacePage, after: WorkspacePage): { added: number; removed: number; sample: string[] } {
  const { added, removed, text } = comparePages(before, after);
  const sample = text.split('\n').filter((line) => /^[-+] /.test(line)).slice(0, SAMPLE_LINES).map((line) => (line.length > SAMPLE_CHARS ? line.slice(0, SAMPLE_CHARS) + '…' : line));
  return { added, removed, sample };
}
