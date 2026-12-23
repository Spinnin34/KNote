import { mergeText } from '@/domain/live/text-merge';

interface CaretPoint { path: number[]; offset: number }
export interface DocumentSelection { anchor: CaretPoint; focus: CaretPoint }
interface DocumentVersion { value: string; selection: DocumentSelection | null }

function capturePoint(root: HTMLElement, node: Node, offset: number): CaretPoint {
  const element = node instanceof HTMLElement ? node : node.parentElement ?? root;
  const path: number[] = [];
  for (let current = element; current !== root && current.parentElement; current = current.parentElement) {
    path.unshift(Array.from(current.parentElement.children).indexOf(current));
  }
  const range = document.createRange();
  range.selectNodeContents(element);
  range.setEnd(node, offset);
  return { path, offset: range.toString().length };
}

export function captureDocumentSelection(root: HTMLElement): DocumentSelection | null {
  const selection = window.getSelection();
  if (!selection?.anchorNode || !selection.focusNode || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return null;
  return {
    anchor: capturePoint(root, selection.anchorNode, selection.anchorOffset),
    focus: capturePoint(root, selection.focusNode, selection.focusOffset),
  };
}

function resolvePoint(root: HTMLElement, point: CaretPoint): [Node, number] {
  let element = root;
  for (const index of point.path) {
    const child = element.children[index];
    if (!(child instanceof HTMLElement)) break;
    element = child;
  }
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let remaining = point.offset;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (remaining <= node.length) return [node, remaining];
    remaining -= node.length;
  }
  return [element, 0];
}

export function restoreDocumentSelection(root: HTMLElement, value: DocumentSelection): void {
  const anchor = resolvePoint(root, value.anchor);
  const focus = resolvePoint(root, value.focus);
  const cell = anchor[0].parentElement?.closest<HTMLElement>('[contenteditable="plaintext-only"]');
  (cell ?? root).focus({ preventScroll: true });
  window.getSelection()?.setBaseAndExtent(...anchor, ...focus);
}

const historyLimit = 60;
const historyCharacterBudget = 8 * 1024 * 1024;
const typingInterval = 700;

interface DocumentEdit { before: DocumentVersion; after: DocumentVersion }

/**
 * Each step remembers one of this person's edits, not the whole page: undoing it later
 * leaves in place whatever other people have written in the meantime.
 */
export function createDocumentHistory(initial: string) {
  let current: DocumentVersion = { value: initial, selection: null };
  const undo: DocumentEdit[] = [];
  const redo: DocumentEdit[] = [];
  let undoCharacters = 0;
  let lastEdit: { group: string; time: number } | null = null;

  function remember(selection: DocumentSelection | null): void {
    if (!selection) return;
    if (JSON.stringify(current.selection) !== JSON.stringify(selection)) lastEdit = null;
    current.selection = selection;
  }

  function record(value: string, selection: DocumentSelection | null, group = ''): void {
    if (value === current.value) return;
    const time = Date.now();
    const after = { value, selection };
    if (!group || lastEdit?.group !== group || time - lastEdit.time > typingInterval) {
      undo.push({ before: current, after });
      undoCharacters += current.value.length;
      while (undo.length > 1 && (undo.length > historyLimit || undoCharacters > historyCharacterBudget)) {
        undoCharacters -= undo.shift()!.before.value.length;
      }
    } else undo[undo.length - 1].after = after;
    current = after;
    lastEdit = group ? { group, time } : null;
    redo.length = 0;
  }

  /** Someone else changed the page. It is not a step of this history. */
  function follow(value: string, selection: DocumentSelection | null): void {
    current = { value, selection };
    lastEdit = null;
  }

  function step(direction: 'undo' | 'redo'): DocumentVersion | undefined {
    const edit = (direction === 'undo' ? undo : redo).pop();
    if (!edit) return;
    undoCharacters += direction === 'undo' ? -edit.before.value.length : edit.before.value.length;
    (direction === 'undo' ? redo : undo).push(edit);
    const [from, to] = direction === 'undo' ? [edit.after, edit.before] : [edit.before, edit.after];
    current = current.value === from.value ? { ...to } : { value: mergeText(from.value, to.value, current.value), selection: to.selection };
    lastEdit = null;
    return current;
  }

  return { remember, record, follow, step, canUndo: () => undo.length > 0, canRedo: () => redo.length > 0 };
}
