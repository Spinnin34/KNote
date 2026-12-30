import { mapOffset, sequenceEdits, textHunks } from '@/domain/live/text-merge';

/** Blocks whose content is data: they are told what changed instead of being patched. */
const isTable = (node: Element): boolean => node.classList.contains('knote-table-block') || node.classList.contains('knote-component');

function parse(html: string): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = html;
  template.content.querySelectorAll('img[data-asset-id]').forEach((image) => image.removeAttribute('src'));
  return template.content;
}

function patchAttributes(live: Element, before: Element, after: Element): void {
  for (const { name, value } of Array.from(after.attributes)) if (before.getAttribute(name) !== value) live.setAttribute(name, value);
  for (const { name } of Array.from(before.attributes)) if (!after.hasAttribute(name)) live.removeAttribute(name);
  if (live instanceof HTMLInputElement) live.checked = after.hasAttribute('checked');
}

/** Changes a piece of the page where it stands, so the caret inside it does not move. False when it has to be replaced. */
function patchNode(live: Node, before: Node, after: Node, updateTable: (block: HTMLElement, next: HTMLElement) => void): boolean {
  if (before.isEqualNode(after)) return true;
  if (live.nodeName !== before.nodeName || before.nodeName !== after.nodeName) return false;
  if (live instanceof Text) {
    if (live.data !== before.textContent) return false;
    // The browser keeps every selection in place around a partial replacement.
    for (const hunk of textHunks(live.data, after.textContent ?? '', false).reverse()) live.replaceData(hunk.start, hunk.end - hunk.start, hunk.text);
    return true;
  }
  if (!(live instanceof HTMLElement) || !(before instanceof HTMLElement) || !(after instanceof HTMLElement)) return false;
  if (isTable(live) || isTable(before) || isTable(after)) {
    if (!isTable(live) || !isTable(before) || !isTable(after)) return false;
    patchAttributes(live, before, after);
    updateTable(live, after);
    return true;
  }
  const [current, old, next] = [Array.from(live.childNodes), Array.from(before.childNodes), Array.from(after.childNodes)];
  if (current.length !== old.length || current.some((node, index) => node.nodeName !== old[index].nodeName)) return false;
  patchAttributes(live, before, after);
  patchChildren(live, current, old, next, updateTable);
  return true;
}

const nodeKey = (node: Node) => node instanceof Element ? node.outerHTML : '#' + node.textContent;

function likeness(before: Node, after: Node): number {
  if (before.nodeName !== after.nodeName) return 0;
  const [left, right] = [before.textContent ?? '', after.textContent ?? ''];
  const shortest = Math.min(left.length, right.length);
  let start = 0;
  while (start < shortest && left[start] === right[start]) start += 1;
  let end = 0;
  while (end < shortest - start && left[left.length - 1 - end] === right[right.length - 1 - end]) end += 1;
  return .1 + (start + end) / Math.max(1, left.length, right.length);
}

/** Tells which changed pieces are the same one before and after, so an inserted block does not displace the rest. */
function pairUp(old: readonly Node[], next: readonly Node[]): [number, number][] {
  if (old.length === next.length || old.length * next.length > 4_000) return Array.from({ length: Math.min(old.length, next.length) }, (_, index) => [index, index]);
  const best = Array.from({ length: old.length + 1 }, () => new Float64Array(next.length + 1));
  const score = old.map((node) => next.map((other) => likeness(node, other)));
  for (let row = old.length - 1; row >= 0; row -= 1) for (let column = next.length - 1; column >= 0; column -= 1) {
    best[row][column] = Math.max(best[row + 1][column], best[row][column + 1], score[row][column] + best[row + 1][column + 1]);
  }
  const pairs: [number, number][] = [];
  for (let row = 0, column = 0; row < old.length && column < next.length;) {
    if (score[row][column] && best[row][column] === score[row][column] + best[row + 1][column + 1]) pairs.push([row++, column++]);
    else if (best[row][column] === best[row + 1][column]) row += 1;
    else column += 1;
  }
  return pairs;
}

function patchChildren(parent: Node, current: Node[], old: Node[], next: Node[], updateTable: (block: HTMLElement, next: HTMLElement) => void): void {
  for (const edit of sequenceEdits(old.map(nodeKey), next.map(nodeKey)).reverse()) {
    const pairs = pairUp(old.slice(edit.start, edit.end), next.slice(edit.from, edit.to));
    let following: Node | null = current[edit.end] ?? null;
    let row = edit.end;
    let column = edit.to;
    for (const [before, after] of [...pairs.map(([left, right]) => [edit.start + left, edit.from + right]).reverse(), [edit.start - 1, edit.from - 1]]) {
      while (--column > after) following = parent.insertBefore(next[column].cloneNode(true), following);
      while (--row > before) current[row].parentNode?.removeChild(current[row]);
      if (before < edit.start) break;
      let node: Node = current[before];
      if (!patchNode(node, old[before], next[after], updateTable)) {
        node = next[after].cloneNode(true);
        replaceKeepingCaret(current[before], node);
      }
      following = node;
    }
  }
}

function textOffset(root: Node, node: Node, offset: number): number {
  const range = document.createRange();
  range.selectNodeContents(root);
  range.setEnd(node, offset);
  return range.toString().length;
}
function pointAt(root: Node, offset: number): [Node, number] {
  if (root instanceof Text) return [root, Math.min(offset, root.length)];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let remaining = offset;
  let last: Text | null = null;
  while (walker.nextNode()) {
    last = walker.currentNode as Text;
    if (remaining <= last.length) return [last, remaining];
    remaining -= last.length;
  }
  return last ? [last, last.length] : [root, 0];
}

function replaceKeepingCaret(live: Node, replacement: Node): void {
  const selection = window.getSelection();
  const points = selection?.anchorNode && selection.focusNode
    ? [[selection.anchorNode, selection.anchorOffset], [selection.focusNode, selection.focusOffset]] as const : null;
  const inside = points?.map(([node, offset]) => live.contains(node) ? textOffset(live, node, offset) : null);
  const text = live.textContent ?? '';
  live.parentNode?.replaceChild(replacement, live);
  if (!selection || !points || !inside?.some((offset) => offset !== null)) return;
  const hunks = textHunks(text, replacement.textContent ?? '', false);
  const [anchor, focus] = inside.map((offset, index) => offset === null ? points[index] : pointAt(replacement, mapOffset(offset, hunks)));
  selection.setBaseAndExtent(anchor[0], anchor[1], focus[0], focus[1]);
}

/** Turns the page on screen from one version into another, touching only what changed. False when it has to be drawn again. */
export function patchDocument(root: HTMLElement, blocks: readonly Node[], before: string, after: string, updateTable: (block: HTMLElement, next: HTMLElement) => void): boolean {
  const old = Array.from(parse(before).childNodes);
  const next = Array.from(parse(after).childNodes);
  if (!old.length || !next.length || old.length !== blocks.length || blocks.some((block, index) => block.nodeName !== old[index].nodeName)) return false;
  patchChildren(root, [...blocks], old, next, updateTable);
  return true;
}

/** Updates a table cell that may hold the caret. */
export function patchCell(cell: HTMLElement, html: string): void {
  if (cell.innerHTML === html) return;
  const [before, after] = [cell.cloneNode(true) as HTMLElement, cell.cloneNode(false) as HTMLElement];
  after.innerHTML = html;
  const current = Array.from(cell.childNodes);
  patchChildren(cell, current, Array.from(before.childNodes), Array.from(after.childNodes), () => undefined);
}

const skipped = '.knote-table-component-tools, .knote-table-add, .knote-component, .knote-toc, .knote-callout-icon';
function* writtenText(root: HTMLElement): Generator<Text> {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, (node) => node.parentElement?.closest(skipped) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
  while (walker.nextNode()) yield walker.currentNode as Text;
}

/** The position of a point counted in written characters, which is the same on every screen. */
export function writtenOffset(root: HTMLElement, node: Node, offset: number): number {
  const limit = document.createRange();
  limit.setStart(node, offset);
  let total = 0;
  for (const text of writtenText(root)) {
    if (text === node) return total + offset;
    if (limit.comparePoint(text, 0) >= 0) return total;
    total += text.length;
  }
  return total;
}
export function writtenRange(root: HTMLElement, from: number, to: number): Range | null {
  const range = document.createRange();
  let total = 0;
  let started = false;
  let last: Text | null = null;
  for (const text of writtenText(root)) {
    // A selection starts at the beginning of its line, not at the end of the previous one.
    if (!started && (from < total + text.length || (from === to && from === total + text.length))) { range.setStart(text, Math.max(0, from - total)); started = true; }
    if (started && to <= total + text.length) { range.setEnd(text, Math.max(0, to - total)); return range; }
    total += text.length;
    last = text;
  }
  if (!last) return null;
  if (!started) range.setStart(last, last.length);
  range.setEnd(last, last.length);
  return range;
}
