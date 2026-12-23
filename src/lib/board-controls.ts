/**
 * Excalidraw changes text, arrows, layers and alignment through controls it does not offer in its API.
 * They stay in the page, out of sight, and KNote's own panel uses them: this is the way to each one.
 */
const byTest = (id: string) => (root: ParentNode) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const nth = (selector: string, index: number) => (root: ParentNode) => root.querySelectorAll<HTMLElement>(selector)[index] ?? null;
const labelled = (...labels: string[]) => (root: ParentNode) => root.querySelector<HTMLElement>(labels.map(label => `.ToolIcon_type_button--show[aria-label="${label}"]`).join());
/** The second row of alignments sits in a box of its own, and "distribute" is only there from three elements on. */
const across = (index: number) => nth('fieldset .buttonList:has(> div > .ToolIcon) > .ToolIcon', index);
const down = (index: number) => nth('fieldset .buttonList > div > .ToolIcon', index);

const CONTROLS = {
  'fill-hachure': byTest('fill-hachure'), 'fill-cross': byTest('fill-cross-hatch'), 'fill-solid': byTest('fill-solid'),
  'width-1': byTest('strokeWidth-thin'), 'width-2': byTest('strokeWidth-bold'), 'width-3': byTest('strokeWidth-extraBold'),
  'line-solid': nth('[name="strokeStyle"]', 0), 'line-dashed': nth('[name="strokeStyle"]', 1), 'line-dotted': nth('[name="strokeStyle"]', 2),
  'rough-0': nth('[name="sloppiness"]', 0), 'rough-1': nth('[name="sloppiness"]', 1), 'rough-2': nth('[name="sloppiness"]', 2),
  'edge-sharp': nth('[name="edges"]', 0), 'edge-round': nth('[name="edges"]', 1),
  'arrow-sharp': byTest('sharp-arrow'), 'arrow-round': byTest('round-arrow'), 'arrow-elbow': byTest('elbow-arrow'),
  'font-hand': byTest('font-family-hand-drawn'), 'font-normal': byTest('font-family-normal'), 'font-code': byTest('font-family-code'),
  'size-s': byTest('fontSize-small'), 'size-m': byTest('fontSize-medium'), 'size-l': byTest('fontSize-large'), 'size-xl': byTest('fontSize-veryLarge'),
  'text-left': byTest('align-left'), 'text-center': byTest('align-horizontal-center'), 'text-right': byTest('align-right'),
  'text-top': byTest('align-top'), 'text-middle': byTest('align-middle'), 'text-bottom': byTest('align-bottom'),
  'layer-back': nth('.zIndexButton', 0), 'layer-down': nth('.zIndexButton', 1), 'layer-up': nth('.zIndexButton', 2), 'layer-front': nth('.zIndexButton', 3),
  'align-left': across(0), 'align-center': across(1), 'align-right': across(2), 'spread-across': across(3),
  'align-top': down(0), 'align-middle': down(1), 'align-bottom': down(2), 'spread-down': down(3),
  group: labelled('Agrupar selección'), ungroup: labelled('Desagrupar selección'),
  // These two are not translated in Excalidraw.
  crop: labelled('Crop image', 'Recortar imagen'), points: labelled('Editar línea', 'Edit arrow'),
} as const;
export type BoardControl = keyof typeof CONTROLS;
/** The controls the current selection offers, and whether each one is the option in use. */
export type BoardControls = Partial<Record<BoardControl, boolean>>;

const panel = (host: ParentNode) => host.querySelector('.panelColumn');

export function readBoardControls(host: ParentNode): BoardControls {
  const root = panel(host);
  if (!root) return {};
  return Object.fromEntries(Object.entries(CONTROLS).flatMap(([id, find]) => {
    const control = find(root);
    if (!control) return [];
    return [[id, control instanceof HTMLInputElement ? control.checked : control.classList.contains('active')]];
  }));
}
export function useBoardControl(host: ParentNode, id: BoardControl): boolean {
  const root = panel(host);
  const control = root && CONTROLS[id](root);
  control?.click();
  return Boolean(control);
}
