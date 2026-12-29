import { walkTasks } from '@/domain/workspace/task-tree';
import type { PageEntry, WorkspacePage } from '@/domain/workspace/types';

/** Shows what an assistant has just changed on the page on screen: what is new comes in, what moved travels and what changed lights up. */
export interface Scene { pageId: string; places: Map<string, DOMRect>; nodes: Map<string, HTMLElement>; entries: Map<string, Record<string, string>>; blocks: Map<Element, Set<string>>; signs: Set<string> }
/** What was touched, in order, and how long after the start each one lights up: the pointer keeps the same beat. */
export interface Tour { stops: { element: Element; at: number }[]; total: number }

const EASE = 'cubic-bezier(.2, .85, .25, 1)';
/** The pointer needs this long to get to the first change. */
const LEAD = 280;
const MOST = 40;
/** Few changes are shown one by one; many, in the same time as ten. */
const beat = (count: number) => Math.min(130, 1_200 / Math.max(1, count));
const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const editors = () => [...document.querySelectorAll('.knote-main .knote-block-editor')];
/** The parts that say how the page is built: tabs, columns and charts. */
const signNodes = () => [...document.querySelectorAll<HTMLElement>('.knote-main .knote-db-tabs [role="tab"], .knote-main .knote-sheet thead [data-column], .knote-main .knote-kanban-column > header, .knote-main .knote-dashboard > .knote-chart')];
const signOf = (node: HTMLElement) => node.className.split(' ')[0] + (node.dataset.column ?? '') + (node.querySelector('h3, strong, h2')?.textContent ?? node.textContent ?? '').trim().replace(/\d+$/, '');
const entryNodes = () => [...document.querySelectorAll<HTMLElement>('.knote-main [data-entry-id]')];

/** Each property as a text, under the name its column has on screen. */
function signature(entry: PageEntry): Record<string, string> {
  return {
    title: entry.title, status: `${entry.status}/${entry.stage ?? ''}`, priority: entry.priority ?? '', due: entry.due ?? '', tags: (entry.tags ?? []).join(','), content: entry.content ?? '', look: `${entry.icon ?? ''}${entry.iconColor ?? ''}`,
    ...Object.fromEntries(Object.entries(entry.fields ?? {}).map(([id, value]) => [id, String(value)])),
  };
}
const readEntries = (page: WorkspacePage) => new Map([...walkTasks(page.entries)].map((entry) => [entry.id, signature(entry)]));

export function readScene(page: WorkspacePage): Scene {
  const nodes = entryNodes();
  return {
    pageId: page.id, places: new Map(nodes.map((node) => [node.dataset.entryId!, node.getBoundingClientRect()])), nodes: new Map(nodes.map((node) => [node.dataset.entryId!, node])), entries: readEntries(page),
    blocks: new Map(editors().map((editor) => [editor, new Set([...editor.children].map((block) => block.outerHTML))])),
    signs: new Set(signNodes().map(signOf)),
  };
}
export interface EntryChanges { added: string[]; changed: Map<string, string[]> }
export function compareEntries(before: ReadonlyMap<string, Record<string, string>>, page: WorkspacePage): EntryChanges {
  const result: EntryChanges = { added: [], changed: new Map() };
  for (const [id, now] of readEntries(page)) {
    const old = before.get(id);
    if (!old) { result.added.push(id); continue; }
    const properties = [...new Set([...Object.keys(old), ...Object.keys(now)])].filter((key) => (old[key] ?? '') !== (now[key] ?? ''));
    if (properties.length) result.changed.set(id, properties);
  }
  return result;
}

const visible = (box: DOMRect) => box.width > 0 && box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth;
/** A fine line around what changed, with barely a tint inside: it comes at once, stays long enough to be read and goes. */
function trace(node: Element, color: string, delay: number, text = false): void {
  const line = (amount: number) => `color-mix(in oklab, ${color} ${amount}%, transparent)`;
  const shadow = (edge: number, fill: number) => text ? `0 0 0 .3rem ${line(fill)}, 0 0 0 calc(.3rem + 1px) ${line(edge)}` : `inset 0 0 0 1px ${line(edge)}, inset 0 0 0 100vmax ${line(fill)}`;
  const frame = (edge: number, fill: number, offset: number) => ({ boxShadow: shadow(edge, fill), ...(text ? { backgroundColor: line(fill), borderRadius: '.2rem' } : {}), offset });
  node.animate([frame(0, 0, 0), frame(85, 11, .09), frame(70, 8, .5), frame(0, 0, 1)], { duration: 1_700, delay, easing: 'ease-out' });
}
function arrive(node: Element, delay: number): void {
  if (still()) { node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, fill: 'backwards' }); return; }
  node.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay, easing: EASE, fill: 'backwards' });
}
/** Uncovers from left to right with a soft edge, as something that is being written. Longer texts take a little longer. */
function write(node: Element, delay: number): void {
  if (still()) { arrive(node, 0); return; }
  const mask = 'linear-gradient(100deg, #000 42%, transparent 58%)';
  const duration = Math.min(1_100, 380 + (node.textContent?.length ?? 0) * 2.5);
  const frame = (place: string) => ({ maskImage: mask, maskSize: '260% 100%', maskRepeat: 'no-repeat', maskPosition: place });
  node.animate([frame('100% 0'), frame('0% 0')], { duration, delay, easing: 'cubic-bezier(.4, 0, .3, 1)', fill: 'backwards' });
}

/** What was deleted fades where it was, so that it does not simply vanish. */
function leave(node: HTMLElement, box: DOMRect, color: string): void {
  if (still() || !visible(box)) return;
  const ghost = document.createElement('div');
  ghost.className = 'knote-agent-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  ghost.style.setProperty('--agent', color);
  // A row cannot live outside its table: a bar of light stands for it.
  if (!(node instanceof HTMLTableRowElement)) {
    const copy = node.cloneNode(true) as HTMLElement;
    copy.removeAttribute('data-entry-id');
    // The list that let it go has already told it to hide.
    copy.classList.remove(...[...copy.classList].filter((name) => /-(leave|enter)-/.test(name)));
    for (const item of copy.querySelectorAll('[id]')) item.removeAttribute('id');
    ghost.append(copy);
  }
  (document.querySelector('.knote-shell') ?? document.body).append(ghost);
  const end = () => ghost.remove();
  const play = ghost.animate([{ opacity: 1, filter: 'none' }, { opacity: 0, filter: 'blur(3px)' }], { duration: 300, easing: 'ease-out', fill: 'forwards' });
  play.onfinish = end;
  play.oncancel = end;
}

/** Plays the difference and returns the way through it, for the mark of the assistant to follow. */
export function playScene(scene: Scene, page: WorkspacePage, color: string): Tour {
  const { added, changed } = compareEntries(scene.entries, page);
  const fresh = new Set(added);
  const now = readEntries(page);
  const acts: { element: Element; play: (delay: number) => void }[] = [];
  [...scene.nodes].filter(([id]) => scene.entries.has(id) && !now.has(id)).slice(0, MOST).forEach(([id, node]) => leave(node, scene.places.get(id)!, color));
  // First how the page is built, then what is in it.
  for (const node of signNodes()) if (!scene.signs.has(signOf(node)) && visible(node.getBoundingClientRect())) acts.push({ element: node, play: (delay) => { arrive(node, delay); trace(node, color, delay); } });
  for (const node of entryNodes()) {
    const id = node.dataset.entryId!;
    const [box, former] = [node.getBoundingClientRect(), scene.places.get(id)];
    if (!visible(box)) continue;
    if (former && !still()) {
      const [x, y] = [former.left - box.left, former.top - box.top];
      // The browser already slides a card within its column; only longer journeys need help.
      if (Math.abs(x) > 2 || Math.abs(y) > 2) node.animate([{ transform: `translate(${x}px, ${y}px)`, zIndex: 5 }, { transform: 'none', zIndex: 5 }], { duration: Math.min(720, 380 + Math.hypot(x, y) * .3), easing: EASE });
    }
    if (acts.length >= MOST || (!fresh.has(id) && !changed.has(id))) continue;
    if (fresh.has(id)) { acts.push({ element: node, play: (delay) => { arrive(node, delay); trace(node, color, delay); } }); continue; }
    const cells = changed.get(id)!.flatMap((property) => node.querySelector(`[data-column="${CSS.escape(property)}"]`) ?? []);
    acts.push({ element: cells[0] ?? node, play: (delay) => { for (const target of cells.length ? cells : [node]) { trace(target, color, delay); if (cells.length) for (const part of target.children) write(part, delay); } } });
  }
  for (const editor of editors()) {
    const known = scene.blocks.get(editor);
    const blocks = [...editor.children].filter((block) => !known?.has(block.outerHTML) && visible(block.getBoundingClientRect())).slice(0, MOST);
    for (const block of blocks) acts.push({ element: block, play: (delay) => { write(block, delay); trace(block, color, delay, true); } });
  }
  const step = beat(acts.length);
  const stops = acts.map(({ element, play }, index) => { const at = still() ? 0 : LEAD + index * step; play(at); return { element, at }; });
  return { stops, total: acts.length };
}
