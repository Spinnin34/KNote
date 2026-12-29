import { walkTasks } from '@/domain/workspace/task-tree';
import type { PageEntry, WorkspacePage } from '@/domain/workspace/types';

/** Shows what an assistant has just changed on the page on screen: what is new comes in, what moved travels and what changed lights up. */
export interface Scene { pageId: string; places: Map<string, DOMRect>; nodes: Map<string, HTMLElement>; entries: Map<string, Record<string, string>>; blocks: Map<Element, Set<string>> }

const EASE = 'cubic-bezier(.2, .85, .25, 1)';
const STAGGER = 45;
const MOST = 40;
const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const editors = () => [...document.querySelectorAll('.knote-main .knote-block-editor')];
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
function glow(node: Element, color: string, delay: number): void {
  const [strong, soft] = [`color-mix(in oklab, ${color} 34%, transparent)`, `color-mix(in oklab, ${color} 80%, transparent)`];
  node.animate([
    { boxShadow: `inset 0 0 0 1.5px ${soft}, inset 0 0 0 100vmax ${strong}`, offset: 0 }, { boxShadow: `inset 0 0 0 1.5px ${soft}, inset 0 0 0 100vmax color-mix(in oklab, ${color} 12%, transparent)`, offset: .35 },
    { boxShadow: 'inset 0 0 0 1.5px transparent, inset 0 0 0 100vmax transparent', offset: 1 },
  ], { duration: 1_900, delay, easing: 'ease-out', fill: 'backwards' });
}
/** Text has no box of its own: the light surrounds it instead of filling it to the edge. */
function glowText(node: Element, color: string, delay: number): void {
  const [strong, faint] = [34, 12].map((amount) => `color-mix(in oklab, ${color} ${amount}%, transparent)`);
  node.animate([
    { backgroundColor: strong, boxShadow: `0 0 0 .32rem ${strong}`, borderRadius: '.2rem', offset: 0 }, { backgroundColor: faint, boxShadow: `0 0 0 .32rem ${faint}`, borderRadius: '.2rem', offset: .35 },
    { backgroundColor: 'transparent', boxShadow: '0 0 0 .32rem transparent', borderRadius: '.2rem', offset: 1 },
  ], { duration: 1_900, delay, easing: 'ease-out', fill: 'backwards' });
}
function arrive(node: Element, delay: number): void {
  if (still()) { node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, fill: 'backwards' }); return; }
  node.animate([{ opacity: 0, transform: 'translateY(.8rem) scale(.975)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay, easing: EASE, fill: 'backwards' });
}
/** The new value takes the place of the old one from below, as on a departures board. */
function swap(cell: Element, delay: number): void {
  if (still()) return;
  for (const part of cell.children) part.animate([{ opacity: 0, transform: 'translateY(.55rem)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay, easing: EASE, fill: 'backwards' });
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
  const play = ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 1, transform: 'scale(.985)', offset: .3 }, { opacity: 0, transform: 'scale(.94)' }], { duration: 460, easing: 'ease-in', fill: 'forwards' });
  play.onfinish = end;
  play.oncancel = end;
}

/** Plays the difference and returns where it ended, for the mark of the assistant to go there. */
export function playScene(scene: Scene, page: WorkspacePage, color: string): Element | null {
  const { added, changed } = compareEntries(scene.entries, page);
  const fresh = new Set(added);
  const touched: Element[] = [];
  let turn = 0;
  const now = readEntries(page);
  [...scene.nodes].filter(([id]) => scene.entries.has(id) && !now.has(id)).slice(0, MOST).forEach(([id, node]) => leave(node, scene.places.get(id)!, color));
  for (const node of entryNodes()) {
    const id = node.dataset.entryId!;
    const [box, former] = [node.getBoundingClientRect(), scene.places.get(id)];
    if (!visible(box)) continue;
    const delay = Math.min(turn, 14) * STAGGER;
    if (former && !still()) {
      const [x, y] = [former.left - box.left, former.top - box.top];
      // The browser already slides a card within its column; only longer journeys need help.
      if (Math.abs(x) > 2 || Math.abs(y) > 2) node.animate([{ transform: `translate(${x}px, ${y}px)`, zIndex: 5 }, { transform: 'none', zIndex: 5 }], { duration: 520, easing: EASE });
    }
    if (touched.length >= MOST || (!fresh.has(id) && !changed.has(id))) continue;
    turn += 1;
    if (fresh.has(id)) { arrive(node, delay); glow(node, color, delay); touched.push(node); continue; }
    const cells = changed.get(id)!.flatMap((property) => node.querySelector(`[data-column="${CSS.escape(property)}"]`) ?? []);
    for (const target of cells.length ? cells : [node]) { glow(target, color, delay); if (cells.length) swap(target, delay); }
    touched.push(cells[0] ?? node);
  }
  for (const editor of editors()) {
    const known = scene.blocks.get(editor);
    const blocks = [...editor.children].filter((block) => !known?.has(block.outerHTML) && visible(block.getBoundingClientRect())).slice(0, MOST);
    blocks.forEach((block, index) => { const delay = Math.min(index, 14) * STAGGER; arrive(block, delay); glowText(block, color, delay); touched.push(block); });
  }
  return touched.at(-1) ?? null;
}
