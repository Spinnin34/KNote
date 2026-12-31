import { LINK, linkAddress, readAddress } from '@/domain/links';
import { liftOut, lineAt } from './editing';

export const TEXT_COLORS: readonly { id: string; label: string; color: string | null }[] = [
  { id: 'default', label: 'Predeterminado', color: null },
  { id: 'gray', label: 'Gris', color: '#9b9b9b' },
  { id: 'brown', label: 'Marrón', color: '#ba856f' },
  { id: 'orange', label: 'Naranja', color: '#c77d48' },
  { id: 'yellow', label: 'Amarillo', color: '#ca9849' },
  { id: 'green', label: 'Verde', color: '#529e72' },
  { id: 'blue', label: 'Azul', color: '#5e87c9' },
  { id: 'purple', label: 'Morado', color: '#9d68d3' },
  { id: 'pink', label: 'Rosa', color: '#d15796' },
  { id: 'red', label: 'Rojo', color: '#df5452' },
];
/** Red is how links are, so it is the one that asks for nothing. */
export const LINK_COLORS = [{ id: 'default', label: 'Rojo de KNote', color: null }, ...TEXT_COLORS.filter((option) => option.color && option.id !== 'red')];

/** The link somebody can edit at a place of the document. The index and the components have their own. */
export function linkAt(root: HTMLElement, node: Node | null): HTMLAnchorElement | null {
  const link = (node instanceof Element ? node : node?.parentElement)?.closest('a');
  return link instanceof HTMLAnchorElement && root.contains(link) && !link.closest('.knote-toc, .knote-table-block, .knote-component') ? link : null;
}
export const linkColor = (link: HTMLElement): string | null => link.dataset.knoteTextColor ?? null;
export function setLinkColor(link: HTMLElement, color: string | null): void {
  if (color) { link.dataset.knoteTextColor = color; link.style.color = color; return; }
  delete link.dataset.knoteTextColor;
  link.removeAttribute('style');
}
export function createLink(address: string, text: string, color: string | null = null): HTMLAnchorElement {
  const link = document.createElement('a');
  link.setAttribute('href', address);
  link.textContent = text;
  setLinkColor(link, color);
  return link;
}
export function unlink(root: HTMLElement, nodes: readonly Text[]): void {
  for (const node of nodes) for (let link = linkAt(root, node); link; link = linkAt(root, node)) liftOut(node, link);
}

const isHollow = (node: Node | null): node is Node => node instanceof Text ? !node.data : node instanceof HTMLElement && node.matches('strong, b, em, i, u, s, del, mark, code, span, a') && !node.textContent && !node.querySelector('br, img');
/** One link for each line, whatever the words had in bold or in colour, instead of one for each piece. */
export function linkNodes(root: HTMLElement, nodes: readonly Text[], address: string, color: string | null): HTMLAnchorElement[] {
  unlink(root, nodes);
  const lines: Text[][] = [];
  for (const node of nodes) {
    const last = lines.at(-1);
    if (last && lineAt(root, last[0]) === lineAt(root, node)) last.push(node); else lines.push([node]);
  }
  return lines.filter((line) => line.some((node) => node.data.trim())).map((line) => {
    const range = document.createRange();
    range.setStartBefore(line[0]);
    range.setEndAfter(line.at(-1)!);
    const link = createLink(address, '', color);
    link.append(range.extractContents());
    range.insertNode(link);
    for (const side of ['previousSibling', 'nextSibling'] as const) while (isHollow(link[side])) link[side]!.remove();
    return link;
  });
}

const TYPED_LINK = new RegExp(`(!?)${LINK.source}$`, 'i');
/** What has just been typed, when it is a link: `[text](address)`, or an address followed by a space. */
export function typedLink(before: string): { start: number; end: number; address: string; text: string } | null {
  const written = TYPED_LINK.exec(before);
  if (written) {
    const address = written[1] ? null : linkAddress(written[3]);
    return address ? { start: written.index, end: before.length, address, text: written[2] } : null;
  }
  const bare = /(?:^|[\s(])((?:https?:\/\/|www\.)[^\s<>"]*[^\s<>".,;:!?)'])[\s]$/i.exec(before);
  const address = bare && readAddress(bare[1]);
  return address ? { start: before.length - 1 - bare![1].length, end: before.length - 1, address, text: bare![1] } : null;
}
