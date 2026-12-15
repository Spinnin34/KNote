import { afterEach, describe, expect, it } from 'vitest';
import { deleteAcrossLines, isEmptyLine, linesIn, mergeLines } from './editing';
import { clipboardBlocks, insertBlocks, plainTextBlocks } from './paste';

function editorWith(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.append(root);
  return root;
}
function rangeBetween(start: Node, startOffset: number, end: Node, endOffset: number): Range {
  const range = document.createRange();
  range.setStart(start, startOffset);
  range.setEnd(end, endOffset);
  return range;
}
const textOf = (root: HTMLElement, selector: string) => root.querySelector(selector)?.firstChild as Text;
const htmlOf = (nodes: Node[]) => nodes.map((node) => (node instanceof Element ? node.outerHTML : node.textContent)).join('');

afterEach(() => document.body.replaceChildren());

describe('block joining', () => {
  it('joins two paragraphs without leaving wrappers and keeps the caret at the seam', () => {
    const root = editorWith('<p>Hola</p><p> <strong>mundo</strong></p>');
    const [first, second] = linesIn(root);
    const [node, offset] = mergeLines(first, second);
    expect(root.innerHTML).toBe('<p>Hola <strong>mundo</strong></p>');
    expect([node.textContent, offset]).toEqual(['Hola', 4]);
  });

  it('deletes a selection that spans different blocks', () => {
    const root = editorWith('<h2>Título</h2><p>medio</p><ul><li>uno</li><li>dos</li></ul>');
    deleteAcrossLines(root, rangeBetween(textOf(root, 'h2'), 3, textOf(root, 'li'), 1));
    expect(root.innerHTML).toBe('<h2>Títno</h2><ul><li>dos</li></ul>');
  });

  it('treats a block holding only a line break as empty', () => {
    const root = editorWith('<p><br></p><p>a<br></p>');
    expect(linesIn(root).map(isEmptyLine)).toEqual([true, false]);
  });
});

describe('pasting', () => {
  it('drops the computed styles browsers add to copied text', () => {
    const html = '<p><span style="font-size: 16px; font-weight: 400">Texto</span></p>';
    expect(htmlOf(clipboardBlocks(html))).toBe('<p>Texto</p>');
  });

  it('turns every line of plain text into its own paragraph', () => {
    expect(htmlOf(plainTextBlocks('uno\r\ndos'))).toBe('<p>uno</p><p>dos</p>');
  });

  it('splits the paragraph around several pasted blocks', () => {
    const root = editorWith('<p>antesdespués</p>');
    const text = textOf(root, 'p');
    insertBlocks(rangeBetween(text, 5, text, 5), linesIn(root)[0], plainTextBlocks('A\nB'));
    expect(Array.from(root.children, (child) => child.textContent)).toEqual(['antesA', 'Bdespués']);
  });
});
