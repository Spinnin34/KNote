import { createTaskCheckbox } from '@/components/block-editor/block-factory';
import { measureTable, sanitizeNodes, TABLE_LIMITS } from '@/components/block-editor/content';
import { ensureLineContent, isCaretAtEnd, isEmptyLine, lineEnd, type CaretPoint } from '@/components/block-editor/editing';

const blockSelector = 'p, h1, h2, h3, h4, ul, ol, dl, blockquote, pre, hr, details, figure, div, table';
const textBlock = 'p, h1, h2, h3, h4';

function isBlock(node: Node): node is HTMLElement {
  return node instanceof HTMLElement && node.matches(blockSelector);
}

function unwrap(element: Element): void {
  element.replaceWith(...Array.from(element.childNodes));
}

/** Cells a document can take in one go and still be comfortable to write in. */
const PASTED_CELLS = 16_000;
const number = new Intl.NumberFormat('es-ES');

export interface PasteNotice { title: string; description: string; refused: boolean }

/** What the person should know about the tables being pasted: that they were shared out, cut, or are too much for a document. */
function tableNotice(body: HTMLElement): PasteNotice | null {
  const tables = Array.from(body.querySelectorAll('table')).filter((table) => !table.parentElement?.closest('table')).map(measureTable);
  const size = ({ rows, columns }: { rows: number; columns: number }) => `${number.format(rows)} filas y ${number.format(columns)} columnas`;
  if (tables.reduce((total, { rows, columns }) => total + rows * columns, 0) > PASTED_CELLS) {
    const biggest = tables.reduce((left, right) => right.rows * right.columns > left.rows * left.columns ? right : left);
    return { refused: true, title: 'La tabla es demasiado grande para un documento', description: `Tiene ${size(biggest)}. No se ha pegado nada: guárdala como CSV e impórtala en una página de tipo Tabla.` };
  }
  const shared = tables.filter(({ rows, columns }) => rows > TABLE_LIMITS.rows || columns > TABLE_LIMITS.columns);
  const longCells = tables.reduce((total, table) => total + table.longCells, 0);
  const cut = longCells ? `${longCells === 1 ? 'Una celda tenía demasiado texto y se ha recortado' : `${number.format(longCells)} celdas tenían demasiado texto y se han recortado`} a ${number.format(TABLE_LIMITS.cell)} caracteres (${TABLE_LIMITS.header} en los encabezados).` : '';
  if (shared.length) {
    return { refused: false, title: 'Tabla repartida en varias', description: [`Tenía ${size(shared[0])}, y cada tabla de un documento admite ${TABLE_LIMITS.rows} y ${TABLE_LIMITS.columns}. Están todas las filas y columnas.`, cut].filter(Boolean).join(' ') };
  }
  return cut ? { refused: false, title: 'Texto recortado en la tabla', description: cut } : null;
}

/** Turns clipboard HTML into the same flat list of blocks the editor creates itself. */
export function clipboardBlocks(html: string, tell: (notice: PasteNotice) => void = () => undefined): Node[] {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const notice = tableNotice(parsed.body);
  if (notice) tell(notice);
  if (notice?.refused) return [];
  // Browsers copy computed styles: pixel sizes and normal weights are not formatting the user chose.
  parsed.body.querySelectorAll<HTMLElement>('[style]').forEach((element) => {
    if (!/pt$/i.test(element.style.fontSize)) element.style.fontSize = '';
    if (element.matches('b, strong') && /^(?:normal|[1-5]00)$/.test(element.style.fontWeight)) { unwrap(element); return; }
    if (/^(?:normal|[1-5]00)$/.test(element.style.fontWeight)) element.style.fontWeight = '';
    if (element.style.fontStyle === 'normal') element.style.fontStyle = '';
  });
  parsed.body.querySelectorAll('br.Apple-interchange-newline').forEach((lineBreak) => lineBreak.remove());
  const template = document.createElement('template');
  template.innerHTML = sanitizeNodes(Array.from(parsed.body.childNodes));
  const { content } = template;
  content.querySelectorAll('a, span, strong, b, em, i, u, s, del, code, mark').forEach((element) => {
    if (!element.closest('pre') && element.querySelector(blockSelector)) unwrap(element);
  });
  content.querySelectorAll('div:not([class])').forEach((element) => {
    if (element.closest('details') || !element.parentNode) return;
    if (element.querySelector(blockSelector)) { unwrap(element); return; }
    const paragraph = document.createElement('p');
    paragraph.append(...Array.from(element.childNodes));
    element.replaceWith(paragraph);
  });
  content.querySelectorAll('li > p').forEach((paragraph) => {
    if (paragraph.previousSibling?.textContent?.trim()) paragraph.before(document.createElement('br'));
    unwrap(paragraph);
  });
  content.querySelectorAll('ul, ol, dl').forEach((list) => list.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()) node.remove();
  }));

  const result: Node[] = [];
  let paragraph: HTMLElement | null = null;
  const hasBlocks = Array.from(content.childNodes).some(isBlock);
  if (!hasBlocks) return Array.from(content.childNodes);
  for (const node of Array.from(content.childNodes)) {
    if (isBlock(node)) { paragraph = null; result.push(node); continue; }
    if (!paragraph) {
      if (node.nodeName === 'BR' || !node.textContent?.trim()) continue;
      paragraph = document.createElement('p');
      result.push(paragraph);
    }
    paragraph.append(node);
  }
  return result;
}

/** Keeps every line of plain text as its own paragraph, including blank lines and indentation. */
export function plainTextBlocks(text: string): Node[] {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  const visible = (line: string) => line.replace(/\t/g, '    ').replace(/^ +/, (spaces) => ' '.repeat(spaces.length));
  if (lines.length === 1) return [document.createTextNode(lines[0].replace(/\t/g, '    '))];
  return lines.map((line) => {
    const paragraph = document.createElement('p');
    paragraph.append(line ? visible(line) : document.createElement('br'));
    return paragraph;
  });
}

function afterNode(node: Node | undefined, fallback: CaretPoint): CaretPoint {
  if (node instanceof Text) return [node, node.length];
  if (node?.parentNode) return [node.parentNode, Array.from(node.parentNode.childNodes).indexOf(node as ChildNode) + 1];
  return fallback;
}

function dropPlaceholder(line: HTMLElement): void {
  if (!isEmptyLine(line)) return;
  for (const node of Array.from(line.childNodes)) if (node.nodeName === 'BR') node.remove();
}

function insertInline(range: Range, line: HTMLElement, nodes: Node[]): CaretPoint {
  if (isEmptyLine(line)) {
    dropPlaceholder(line);
    const nested = line.querySelector(':scope > :is(ul, ol)');
    for (const node of nodes) line.insertBefore(node, nested);
  } else {
    const fragment = document.createDocumentFragment();
    fragment.append(...nodes);
    range.insertNode(fragment);
  }
  ensureLineContent(line);
  return afterNode(nodes.at(-1), lineEnd(line));
}

/** Reads blocks as text lines separated by soft breaks, for quotes, callouts and definitions. */
function flatten(blocks: Node[]): { inline: Node[]; rest: HTMLElement[] } {
  const inline: Node[] = [];
  const rest: HTMLElement[] = [];
  const add = (nodes: Node[]) => {
    if (inline.length) inline.push(document.createElement('br'));
    inline.push(...nodes.filter((node) => !(node instanceof HTMLInputElement)));
  };
  for (const block of blocks) {
    if (!(block instanceof HTMLElement)) { add([block]); continue; }
    if (block.matches(textBlock)) add(Array.from(block.childNodes).filter((node, index, all) => node.nodeName !== 'BR' || index < all.length - 1));
    else if (block.matches('ul, ol') && !block.querySelector('ul, ol, pre, figure, div')) Array.from(block.children).forEach((item) => add(Array.from(item.childNodes)));
    else rest.push(block);
  }
  return { inline, rest };
}

/** Inserts clipboard content at a collapsed caret inside `line` and returns the new caret. */
export function insertBlocks(range: Range, line: HTMLElement, blocks: Node[]): CaretPoint {
  const only = blocks.length === 1 ? blocks[0] : null;
  if (only instanceof HTMLElement && only.matches(textBlock) && (only.tagName === 'P' || !isEmptyLine(line))) return insertInline(range, line, Array.from(only.childNodes));
  if (!blocks.some(isBlock)) return insertInline(range, line, blocks);

  const wrapper = line.closest<HTMLElement>('blockquote, .knote-callout, dl');
  if (wrapper) {
    const { inline, rest } = flatten(blocks);
    const caret = inline.length ? insertInline(range, line, inline) : lineEnd(line);
    wrapper.after(...rest);
    return caret;
  }

  const isItem = line.tagName === 'LI';
  const atEnd = isCaretAtEnd(line, [range.startContainer, range.startOffset]);
  let tail: Node[] = [];
  if (!atEnd) {
    const rest = document.createRange();
    rest.selectNodeContents(line);
    rest.setStart(range.startContainer, range.startOffset);
    const nested = line.querySelector(':scope > :is(ul, ol)');
    if (isItem && nested) rest.setEndBefore(nested);
    tail = Array.from(rest.extractContents().childNodes);
  }
  ensureLineContent(line);

  let inserted: HTMLElement[];
  if (isItem && blocks.every((block) => block instanceof HTMLElement && block.matches(`${textBlock}, ul, ol`))) {
    const task = line.hasAttribute('data-task');
    inserted = (blocks as HTMLElement[]).flatMap((block) => {
      if (block.matches('ul, ol')) return Array.from(block.children) as HTMLElement[];
      const item = document.createElement('li');
      item.append(...Array.from(block.childNodes));
      return [item];
    });
    for (const item of inserted) {
      const checkbox = item.querySelector<HTMLInputElement>(':scope > input[type="checkbox"]');
      if (task && !checkbox) { item.dataset.task = 'false'; item.prepend(createTaskCheckbox()); }
      else if (!task) { checkbox?.remove(); item.removeAttribute('data-task'); }
    }
  } else inserted = blocks as HTMLElement[];

  const anchor = isItem && inserted[0]?.tagName !== 'LI' ? outerList(line) : line;
  const first = inserted[0];
  if (isEmptyLine(line) && !line.querySelector(':scope > :is(ul, ol)') && (anchor === line || anchor.children.length === 1)) anchor.replaceWith(...inserted);
  else if (first.tagName === 'P') {
    dropPlaceholder(line);
    line.append(...Array.from(first.childNodes));
    ensureLineContent(line);
    inserted.shift();
    anchor.after(...inserted);
  } else anchor.after(...inserted);

  const last = inserted.at(-1) ?? line;
  const lastLine = last.matches('ul, ol') ? last.lastElementChild as HTMLElement : last;
  if (lastLine.matches(`${textBlock}, li`)) {
    ensureLineContent(lastLine);
    if (tail.length) dropPlaceholder(lastLine);
    const caret = lineEnd(lastLine);
    const nested = lastLine.querySelector(':scope > :is(ul, ol)');
    tail.forEach((node) => lastLine.insertBefore(node, nested));
    ensureLineContent(lastLine);
    return caret;
  }
  const next = last.nextElementSibling;
  if (!tail.length && next instanceof HTMLElement && next.tagName === 'P' && isEmptyLine(next)) return [next, 0];
  const paragraph = document.createElement('p');
  paragraph.append(...tail);
  ensureLineContent(paragraph);
  last.after(paragraph);
  return [paragraph, 0];
}

function outerList(item: HTMLElement): HTMLElement {
  let list = item.parentElement as HTMLElement;
  while (list.parentElement?.tagName === 'LI' && list.parentElement.parentElement) list = list.parentElement.parentElement;
  return list;
}
