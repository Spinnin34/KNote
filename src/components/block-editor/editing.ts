import { blankElement, createTaskCheckbox } from '@/components/block-editor/block-factory';
import { calloutGlyph, codeBlockText, safeFontSize } from '@/components/block-editor/content';

export type CaretPoint = [node: Node, offset: number];

const lineSelector = 'p, h1, h2, h3, h4, li, summary, figcaption, dt, dd, blockquote, pre, .knote-equation';
const atomSelector = 'hr, img, .knote-table-block, .knote-component, .knote-toc';
const plainTextLine = 'pre, .knote-equation';
// Merging into or out of these lines would mix content that belongs to different structures.
const isolatedLine = 'pre, summary, figcaption, .knote-equation';
const listSelector = 'ul, ol';

function isLine(element: Element): element is HTMLElement {
  if (!element.matches(lineSelector) || element.closest('[contenteditable="false"], .knote-table-block, .knote-component, .knote-toc')) return false;
  return !element.matches('li, blockquote') || !element.querySelector(':scope > :is(p, h1, h2, h3, h4)');
}

export function linesIn(root: Element): HTMLElement[] {
  const lines = Array.from(root.querySelectorAll(lineSelector)).filter(isLine);
  return isLine(root) ? [root, ...lines] : lines;
}

export function lineAt(root: HTMLElement, node: Node | null): HTMLElement | null {
  let element = node instanceof Element ? node : node?.parentElement ?? null;
  while (element && element !== root) {
    if (isLine(element)) return element;
    element = element.parentElement;
  }
  return null;
}

function nestedLists(line: HTMLElement): HTMLElement[] {
  return line.tagName === 'LI' ? Array.from(line.children).filter((child): child is HTMLElement => child.matches(listSelector)) : [];
}

function inlineNodes(line: HTMLElement): Node[] {
  const holder = line.tagName === 'PRE' ? line.querySelector(':scope > code') ?? line : line;
  return Array.from(holder.childNodes).filter((node) => !(node instanceof HTMLInputElement)
    && !(node instanceof HTMLElement && node.matches('ul, ol, .knote-callout-icon')));
}

function visibleText(node: Node): string {
  return (node.textContent ?? '').replace(/[\u200b\ufeff]/g, '');
}

function isEmptyFragment(nodes: Node[], allowedBreaks: number): boolean {
  let breaks = 0;
  return nodes.every((node) => {
    if (visibleText(node)) return false;
    if (node instanceof HTMLImageElement || (node instanceof Element && node.querySelector('img'))) return false;
    breaks += node.nodeName === 'BR' ? 1 : node instanceof Element ? node.querySelectorAll('br').length : 0;
    return breaks <= allowedBreaks;
  });
}

export function isEmptyLine(line: HTMLElement): boolean {
  return isEmptyFragment(inlineNodes(line), 1);
}

function contentBeside(line: HTMLElement, [node, offset]: CaretPoint, side: 'before' | 'after'): Node[] {
  const range = document.createRange();
  range.selectNodeContents(line);
  if (side === 'before') range.setEnd(node, offset);
  else {
    range.setStart(node, offset);
    const nested = nestedLists(line)[0];
    if (nested) range.setEndBefore(nested);
    if (range.collapsed && range.startContainer !== node) return [];
  }
  return Array.from(range.cloneContents().childNodes).filter((child) => !(child instanceof HTMLInputElement));
}

export function isCaretAtStart(line: HTMLElement, caret: CaretPoint): boolean {
  return isEmptyFragment(contentBeside(line, caret, 'before'), 0);
}

export function isCaretAtEnd(line: HTMLElement, caret: CaretPoint): boolean {
  return isEmptyFragment(contentBeside(line, caret, 'after'), 1);
}

/** The caret is on a blank line that follows a soft break at the end of the block. */
export function isCaretOnTrailingBlankLine(line: HTMLElement, caret: CaretPoint): boolean {
  if (!isCaretAtEnd(line, caret)) return false;
  let last: Node | undefined = contentBeside(line, caret, 'before').filter((node) => node.nodeName === 'BR' || visibleText(node)).at(-1);
  while (last instanceof Element && last.lastChild) last = last.lastChild;
  return last?.nodeName === 'BR';
}

export function trimTrailingBreaks(line: HTMLElement): void {
  for (const node of inlineNodes(line).reverse()) {
    if (node.nodeName !== 'BR' && visibleText(node)) break;
    if (node.nodeName === 'BR' || !visibleText(node)) node.parentNode?.removeChild(node);
  }
  ensureLineContent(line);
}

export function ensureLineContent(line: HTMLElement): void {
  const nodes = inlineNodes(line);
  if (nodes.some((node) => visibleText(node) || node.nodeName === 'BR' || (node instanceof Element && node.querySelector('br, img')))) return;
  const lineBreak = document.createElement('br');
  const nested = nestedLists(line)[0];
  if (nested) nested.before(lineBreak);
  else (line.matches('pre') ? line.querySelector(':scope > code') ?? line : line).append(lineBreak);
}

export function lineStart(line: HTMLElement): CaretPoint {
  const first = inlineNodes(line)[0];
  if (first instanceof Text) return [first, 0];
  if (first?.parentNode) return [first.parentNode, Array.from(first.parentNode.childNodes).indexOf(first as ChildNode)];
  return [line, line.childNodes.length];
}

export function lineEnd(line: HTMLElement): CaretPoint {
  const last = inlineNodes(line).at(-1);
  if (last instanceof Text) return [last, last.length];
  if (last?.parentNode) {
    const index = Array.from(last.parentNode.childNodes).indexOf(last as ChildNode);
    return [last.parentNode, last.nodeName === 'BR' ? index : index + 1];
  }
  return [line, line.childNodes.length];
}

/** Removes a block and any wrapper that only existed to hold it. */
export function removeBlock(block: HTMLElement): void {
  let parent = block.parentElement;
  block.remove();
  while (parent?.matches('ul, ol, li, blockquote, .knote-callout, dl')) {
    if (linesIn(parent).some((line) => line !== parent) || (parent.matches('li, blockquote') && !isEmptyLine(parent))) return;
    const next: HTMLElement | null = parent.parentElement;
    parent.remove();
    parent = next;
  }
}

export function mergeLines(target: HTMLElement, source: HTMLElement): CaretPoint {
  const trailing = inlineNodes(target).at(-1);
  if (trailing?.nodeName === 'BR') trailing.parentNode?.removeChild(trailing);
  const caret = lineEnd(target);
  const content: Node[] = isEmptyLine(source) ? [] : source.matches(plainTextLine) || target.matches(plainTextLine)
    ? [document.createTextNode(source.matches('pre') ? codeBlockText(source) : source.textContent ?? '')]
    : inlineNodes(source);
  const targetList = nestedLists(target)[0];
  const holder = target.matches('pre') ? target.querySelector(':scope > code') ?? target : target;
  for (const node of content) holder.insertBefore(node, targetList ?? null);

  const sourceLists = nestedLists(source);
  if (sourceLists.length && target.tagName === 'LI' && !target.contains(source)) target.append(...sourceLists);
  else sourceLists.forEach((list) => source.before(...Array.from(list.children)));
  removeBlock(source);
  ensureLineContent(target);
  return caret;
}

/** Deletes a selection that spans several blocks without leaving broken wrappers behind. */
export function deleteAcrossLines(root: HTMLElement, range: Range): CaretPoint | null {
  if (range.collapsed) return null;
  const startLine = lineAt(root, range.startContainer);
  const endLine = lineAt(root, range.endContainer);
  if (startLine && startLine === endLine) return null;

  const outside = (side: 'before' | 'after') => {
    const rest = document.createRange();
    rest.selectNodeContents(root);
    if (side === 'before') rest.setEnd(range.startContainer, range.startOffset);
    else rest.setStart(range.endContainer, range.endOffset);
    const content = rest.cloneContents();
    return Boolean(visibleText(content).trim()) || Boolean(content.querySelector('img, hr, .knote-table-block, .knote-component, .knote-toc'));
  };
  if (!outside('before') && !outside('after')) {
    const paragraph = blankElement('p');
    root.replaceChildren(paragraph);
    return [paragraph, 0];
  }

  const endsAtStart = endLine && isCaretAtStart(endLine, [range.endContainer, range.endOffset]);
  range.deleteContents();
  // Wrappers fully covered by the selection can survive as empty shells.
  for (const line of linesIn(root)) {
    if (line === startLine || line === endLine || !line.matches('li, dt, dd') || line.childNodes.length) continue;
    removeBlock(line);
  }
  const start = startLine?.isConnected ? startLine : null;
  const end = endLine?.isConnected ? endLine : null;
  if (start) {
    // A selection dragged to the very start of the next block only covers the break before it.
    if (end && !end.matches(isolatedLine) && !start.matches(isolatedLine) && !(endsAtStart && isEmptyLine(start) && !start.matches('p, li'))) {
      return mergeLines(start, end);
    }
    if (end) ensureLineContent(end);
    ensureLineContent(start);
    return lineEnd(start);
  }
  if (end) { ensureLineContent(end); return lineStart(end); }
  const paragraph = blankElement('p');
  range.insertNode(paragraph);
  return [paragraph, 0];
}

export function isAtom(element: HTMLElement): boolean {
  return element.matches(atomSelector);
}

function isGenerated(element: HTMLElement): boolean {
  const { style } = element;
  const properties = Array.from(style);
  return properties.some((property) => !['font-size', 'font-weight', 'font-style'].includes(property))
    || Boolean(style.fontSize && !/pt$/.test(style.fontSize))
    || style.fontWeight === 'inherit' || style.fontStyle === 'inherit';
}

/**
 * Chrome copies computed styles into inline elements when it joins blocks. They look like
 * formatting the user never chose, so only the styles the editor can produce are kept.
 */
export function cleanGeneratedStyles(root: HTMLElement): void {
  const generated = Array.from(root.querySelectorAll<HTMLElement>(
    ':is(span:not([data-knote-text-color]), a:not([data-knote-text-color]), strong, b, em, i, u, s, del, strike, code, mark:not([data-knote-color]))[style]',
  )).filter((element) => !element.closest('[contenteditable="false"], .knote-table-block, .knote-component') && isGenerated(element));
  if (!generated.length) return;
  const selection = window.getSelection();
  const points = selection?.anchorNode && selection.focusNode && root.contains(selection.anchorNode) && root.contains(selection.focusNode)
    ? [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset] as const : null;
  for (const element of generated) {
    const size = /pt$/.test(element.style.fontSize) ? safeFontSize(element.style.fontSize) : undefined;
    element.removeAttribute('style');
    if (size) element.style.fontSize = `${size}pt`;
    else if (element.tagName === 'SPAN' && points?.[0] !== element && points?.[2] !== element) element.replaceWith(...Array.from(element.childNodes));
  }
  if (points && points[0].isConnected && points[2].isConnected) selection?.setBaseAndExtent(...points);
}

/** Restores the pieces that native editing commands can drop from lists and callouts. */
export function repairStructure(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('ul, ol').forEach((list) => {
    if (list.closest('.knote-toc')) return;
    for (const child of Array.from(list.childNodes)) {
      if (child.nodeName === 'LI' || child.nodeType === Node.COMMENT_NODE) continue;
      if (child instanceof HTMLElement && child.classList.contains('knote-block-drop-placeholder')) continue;
      if (child.nodeType === Node.TEXT_NODE && !child.textContent?.trim()) continue;
      const previous = child.previousSibling instanceof HTMLLIElement ? child.previousSibling : null;
      if (child instanceof HTMLElement && child.matches(listSelector) && previous) { previous.append(child); continue; }
      const item = document.createElement('li');
      if (list.querySelector(':scope > li[data-task]')) item.dataset.task = 'false';
      child.replaceWith(item);
      item.append(...(child instanceof HTMLElement && child.matches('p, div') ? Array.from(child.childNodes) : [child]));
    }
  });
  root.querySelectorAll<HTMLElement>('li').forEach((item) => {
    const checkbox = item.querySelector<HTMLInputElement>(':scope > input[type="checkbox"]');
    if (item.hasAttribute('data-task') && !checkbox) item.prepend(createTaskCheckbox(item.dataset.task === 'true'));
    else if (!item.hasAttribute('data-task') && checkbox) item.dataset.task = String(checkbox.checked);
  });
  root.querySelectorAll<HTMLElement>('.knote-callout[data-knote-callout="icon"]').forEach((callout) => {
    if (callout.querySelector(':scope > .knote-callout-icon')) return;
    const icon = document.createElement('span');
    icon.className = 'knote-callout-icon';
    icon.dataset.knoteIcon = callout.dataset.knoteIcon;
    icon.contentEditable = 'false';
    icon.innerHTML = calloutGlyph(callout.dataset.knoteIcon);
    callout.prepend(icon);
  });
}

/** Joins two lists that became neighbours after removing the block between them. */
export function joinLists(left: Element | null, right: Element | null): void {
  if (!left || !right || left.tagName !== right.tagName || !left.matches(listSelector)) return;
  if (left.firstElementChild?.hasAttribute('data-task') !== right.firstElementChild?.hasAttribute('data-task')) return;
  left.append(...Array.from(right.children));
  right.remove();
}

/** Lifts one node out of a formatting element while keeping the format on its neighbours. */
export function liftOut(node: Node, ancestor: HTMLElement): void {
  for (const side of ['before', 'after'] as const) {
    const range = document.createRange();
    range.selectNodeContents(ancestor);
    if (side === 'before') range.setEndBefore(node); else range.setStartAfter(node);
    if (!range.toString() && !range.cloneContents().querySelector('br, img')) { range.deleteContents(); continue; }
    const part = ancestor.cloneNode(false) as HTMLElement;
    part.append(range.extractContents());
    ancestor[side](part);
  }
  ancestor.replaceWith(...Array.from(ancestor.childNodes));
}
