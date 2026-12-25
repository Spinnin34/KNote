<script setup lang="ts">
import { computed, h, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, type Component, type FunctionalComponent } from 'vue';
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { CaptureUpdateAction, convertToExcalidrawElements, Excalidraw, MainMenu, FONT_FAMILY, getCommonBounds, newElementWith, hashElementsVersion, getNonDeletedElements } from '@excalidraw/excalidraw';
import type { BinaryFileData, Collaborator, ExcalidrawImperativeAPI, ExcalidrawProps, ExcalidrawInitialDataState, SocketId } from '@excalidraw/excalidraw/types';
import type { ExcalidrawElement, ExcalidrawFrameElement } from '@excalidraw/excalidraw/element/types';
import '@excalidraw/excalidraw/index.css';
import BoardPeople, { type BoardBounds } from '@/components/live/BoardPeople.vue';
import { byIndex, draftUpdate, isNewer, readDraft, sameVersion, type BoardDraft } from '@/domain/live/board-drafts';
import { liveContextKey } from '@/domain/live/context';
import { between, createPlayTrack, type PlayTrack } from '@/domain/live/playout';
import { mergeElements } from '@/domain/live/page-patch';
import type { WorkspacePage } from '@/domain/workspace/types';
import { retainBlockImage, saveBlockImage } from '@/lib/block-images';
import { assetReference, BOARD_IMAGE_LIMIT, boardAssetId, boardFiles, optimizeBoardImage, readAsDataUrl, resolveBoardFiles, storeEmbeddedFile, type BoardFile } from '@/lib/whiteboard-files';
import { changedStyleKeys, pickWhiteboardStyle, readWhiteboardSettings, writeWhiteboardSettings } from '@/lib/whiteboard-settings';
import { distanceToShow } from '@/lib/visible-area';

import Button from '@/components/ui/Button.vue';
import { addRecentColor } from '@/lib/whiteboard-colors';
import { NOTE_COLORS, boardTemplate, type BoardTemplateId } from '@/lib/board-templates';
import { readBoardControls, useBoardControl, type BoardControl, type BoardControls } from '@/lib/board-controls';
import BoardInspector, { type Arrowhead, type InspectorAction } from './BoardInspector.vue';
import BoardStart from './BoardStart.vue';
import BoardColors, { type ColorTarget } from './BoardColors.vue';
import {
  Check, Circle, Copy, Diamond, Eraser, Frame, Grip, Hand, Image as ImageIcon, Lock, LockOpen, Maximize2, Minimize2,
  MousePointer2, MoveUpRight, Pencil, Scan, Slash, SlidersHorizontal, Square, StickyNote, Trash2, Type,
} from '@lucide/vue';
import BoardGlyph from './BoardGlyph.vue';

type ToolType = 'selection' | 'hand' | 'rectangle' | 'diamond' | 'ellipse' | 'arrow' | 'line'
  | 'freedraw' | 'text' | 'eraser' | 'frame' | 'laser';
const LaserIcon: FunctionalComponent = () => h(BoardGlyph, { name: 'laser' });
type Tool = readonly [ToolType, string, Component, string];
// Grouped as they read on the dock: navigation, shapes, ink, presentation.
const toolGroups: readonly (readonly Tool[])[] = [
  [['selection', 'Seleccionar', MousePointer2, 'V'], ['hand', 'Mover lienzo', Hand, 'H']],
  [
    ['rectangle', 'Rectángulo', Square, 'R'], ['diamond', 'Rombo', Diamond, 'D'],
    ['ellipse', 'Elipse', Circle, 'O'], ['arrow', 'Flecha', MoveUpRight, 'A'], ['line', 'Línea', Slash, 'L'],
  ],
  [['freedraw', 'Dibujar', Pencil, 'P'], ['text', 'Texto', Type, 'T'], ['eraser', 'Borrar', Eraser, 'E']],
  [['frame', 'Marco', Frame, 'F'], ['laser', 'Puntero láser', LaserIcon, 'K']],
];
const api = shallowRef<ExcalidrawImperativeAPI>();
const active = ref<string>('selection');
// Drawing options belong to the person, not to one board: every board opens with the last ones used.
const settings = readWhiteboardSettings();
const locked = ref(settings.locked);
const popupOpen = ref(false);
const menuOpen = ref(false);
const dock = ref<HTMLElement>();
const indicator = ref<{ x: number; y: number; w: number; h: number } | null>(null);
const indicatorReady = ref(false);
let dockObserver: ResizeObserver | undefined;
let dialogObserver: MutationObserver | undefined;

// Excalidraw focuses the second focusable control of a dialog. In Help that is one of the
// external links KNote hides, which left focus on <body> and Escape stopped closing it.
function focusOpenedDialog(records: MutationRecord[]) {
  for (const record of records) for (const node of record.addedNodes) {
    if (!(node instanceof HTMLElement) || !node.classList.contains('excalidraw-modal-container')) continue;
    setTimeout(() => {
      if (!node.contains(document.activeElement)) node.querySelector<HTMLElement>('.Modal__content')?.focus({ preventScroll: true });
    }, 60);
  }
}

// A single highlight glides between tools instead of each button flipping on its own.
function placeIndicator() {
  const button = dock.value?.querySelector<HTMLElement>(`[data-tool="${active.value}"]`);
  indicator.value = button && button.offsetWidth
    ? { x: button.offsetLeft, y: button.offsetTop, w: button.offsetWidth, h: button.offsetHeight }
    : null;
  // The first placement jumps into position; only later changes glide.
  if (indicator.value && !indicatorReady.value) requestAnimationFrame(() => { indicatorReady.value = true; });
}
watch(active, () => nextTick(placeIndicator));
const dots = ref(settings.dots);
const focused = ref(false);
const inspector = ref(settings.inspector);
watch([dots, inspector, locked], () => {
  Object.assign(settings, { dots: dots.value, inspector: inspector.value, locked: locked.value });
  writeWhiteboardSettings(settings);
});
const selected = ref(false);
const kinds = shallowRef<readonly string[]>([]);
const controls = shallowRef<BoardControls>({});
const opacity = ref(100);
const heads = shallowRef<readonly [string | null, string | null]>();
const titleFont = ref(false);
const handling = ref(false);
const searching = ref(false);
/** Excalidraw's own touch layout, and its sheet of options within it. */
const touch = ref(false);
const sheet = ref(false);
const textOnly = ref(false);
const imageOnly = ref(false);
const hasContent = ref(false);
const ink = ref('#1e1e1e');
const fill = ref('transparent');
const dark = ref(false);
const width = ref(2);
// The same three as Excalidraw's own, which are the ones the panel uses. Boards from before may have a 3.
const STROKES = [['Fino', 1], ['Medio', 2], ['Grueso', 4]] as const;
const strokeName = computed(() => width.value > 2 ? 'Grueso' : width.value === 2 ? 'Medio' : 'Fino');
const palette = [
  // Same order as Excalidraw's own picks, so the style bar and the panel agree.
  ['Grafito', '#1e1e1e'], ['Rojo', '#e03131'], ['Verde', '#2f9e44'],
  ['Azul', '#1971c2'], ['Naranja', '#f08c00'], ['Violeta', '#6741d9'],
] as const;
const fills = [
  ['Sin relleno', 'transparent'], ['Rojo', '#ffc9c9'], ['Verde', '#b2f2bb'], ['Azul', '#a5d8ff'], ['Amarillo', '#ffec99'], ['Violeta', '#d0bfff'],
] as const;
const kindNames: Record<string, string> = {
  rectangle: 'Rectángulo', diamond: 'Rombo', ellipse: 'Elipse', arrow: 'Flecha', line: 'Línea', freedraw: 'Dibujo', text: 'Texto', image: 'Imagen', frame: 'Marco', embeddable: 'Contenido web',
};
const styled = computed(() => selected.value ? kinds.value : [active.value]);
const canStroke = computed(() => styled.value.some(kind => !['image', 'frame', 'embeddable'].includes(kind)));
const canFill = computed(() => styled.value.some(kind => ['rectangle', 'diamond', 'ellipse', 'line', 'freedraw', 'embeddable'].includes(kind)));
const panelTitle = computed(() => !selected.value ? activeLabel.value
  : kinds.value.length > 1 ? `${kinds.value.length} elementos` : kindNames[kinds.value[0]] ?? 'Selección');
const panelOpen = computed(() => canStyle.value && !handling.value && (touch.value ? sheet.value : inspector.value && !searching.value));
function togglePanel(open: boolean) {
  if (touch.value) api.value?.updateScene({ appState: { openMenu: open ? 'shape' : null }, captureUpdate: CaptureUpdateAction.NEVER });
  else inspector.value = open;
}
let controlsFrame: number | undefined;
/** Excalidraw leaves the button of its own menu without a name. */
function nameMenuButton() {
  const button = host.value?.querySelector('.main-menu-trigger');
  if (button && !button.hasAttribute('aria-label')) button.setAttribute('aria-label', 'Menú de la pizarra');
}
function lookAtControls() {
  controlsFrame ??= requestAnimationFrame(() => {
    controlsFrame = undefined;
    controls.value = host.value && panelOpen.value ? readBoardControls(host.value) : {};
  });
}
function useControl(id: BoardControl) {
  if (host.value) useBoardControl(host.value, id);
  lookAtControls();
}
/** The heading font is only in Excalidraw's list of fonts, which opens unseen for as long as it takes to pick it. */
async function useTitleFont() {
  const box = host.value;
  box?.classList.add('is-picking');
  box?.querySelector<HTMLElement>('[data-testid="font-family-show-fonts"]')?.click();
  for (let attempt = 0; attempt < 20; attempt++) {
    await new Promise(requestAnimationFrame);
    const option = [...box?.querySelectorAll<HTMLElement>('.dropdown-menu-item') ?? []].find(item => item.textContent?.includes('Lilita'));
    if (option) { option.click(); break; }
  }
  await new Promise(resolve => setTimeout(resolve, 60));
  box?.classList.remove('is-picking');
  lookAtControls();
}
function setHead(side: 'start' | 'end', head: Arrowhead) {
  applyStyle(side === 'start' ? { startArrowhead: head } : { endArrowhead: head });
}
function runAction(action: InspectorAction) {
  if (action === 'duplicate') press('d', 'KeyD', true);
  else if (action === 'delete') press('Delete', 'Delete');
  else press('k', 'KeyK', true);
}
const canStyle = computed(() => selected.value || !['selection', 'hand', 'eraser', 'laser', 'frame', 'image'].includes(active.value));
const activeLabel = computed(() => toolGroups.flat().find(([type]) => type === active.value)?.[1] ?? 'Herramienta');
// Opening the panel changes nothing on the board, so nobody else would ask for its controls.
watch(panelOpen, (open) => { if (open) lookAtControls(); }, { flush: 'post' });

function focusCanvas() {
  host.value?.querySelector<HTMLElement>('.excalidraw')?.focus({ preventScroll: true });
}

type Style = Partial<Pick<ExcalidrawElement, 'strokeColor' | 'backgroundColor' | 'strokeWidth' | 'opacity'>> & { startArrowhead?: Arrowhead; endArrowhead?: Arrowhead };
// How each element was before trying values out on it, with a color or the opacity still in the hand.
const untouched = new Map<string, ExcalidrawElement>();
/** Leaves what was tried as a single step to undo. Excalidraw only records a change that starts from the last thing it recorded. */
function settleTried() {
  const editor = api.value;
  if (!editor || !untouched.size) return;
  const present = editor.getSceneElementsIncludingDeleted();
  editor.updateScene({ elements: present.map(element => untouched.get(element.id) ?? element), captureUpdate: CaptureUpdateAction.EVENTUALLY });
  untouched.clear();
  editor.updateScene({ elements: present, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}
function applyStyle(patch: Style, trying = false) {
  const editor = api.value;
  if (!editor) return;
  if (!trying) settleTried();
  const state = editor.getAppState();
  const { selectedElementIds } = state;
  const heading = 'startArrowhead' in patch || 'endArrowhead' in patch;
  const elements = editor.getSceneElementsIncludingDeleted().map(element => {
    if (element.isDeleted) return element;
    // What is written inside a shape goes with it, except for its fill.
    const inside = element.type === 'text' && element.containerId && selectedElementIds[element.containerId];
    if (!selectedElementIds[element.id] && !inside) return element;
    if (heading ? element.type !== 'arrow' : element.type === 'image' && patch.opacity === undefined) return element;
    if (element.type === 'text' && !patch.strokeColor && patch.opacity === undefined) return element;
    if (trying && !untouched.has(element.id)) untouched.set(element.id, element);
    return newElementWith(element, patch as Style & { index?: never });
  });
  editor.updateScene({
    elements,
    appState: {
      currentItemStrokeColor: patch.strokeColor ?? state.currentItemStrokeColor,
      currentItemBackgroundColor: patch.backgroundColor ?? state.currentItemBackgroundColor,
      currentItemStrokeWidth: patch.strokeWidth ?? state.currentItemStrokeWidth,
      currentItemOpacity: patch.opacity ?? state.currentItemOpacity,
      currentItemStartArrowhead: patch.startArrowhead === undefined ? state.currentItemStartArrowhead : patch.startArrowhead,
      currentItemEndArrowhead: patch.endArrowhead === undefined ? state.currentItemEndArrowhead : patch.endArrowhead,
    },
    // Trying colors out ends up as a single step to undo.
    captureUpdate: !selected.value ? CaptureUpdateAction.NEVER : trying ? CaptureUpdateAction.EVENTUALLY : CaptureUpdateAction.IMMEDIATELY,
  });
}
function updateStroke(patch: Style) {
  applyStyle(patch);
  focusCanvas();
}
const ownColors = ref(settings.colors);
let lastPicked = '';
function pickColor(target: ColorTarget, color: string, trying: boolean) {
  lastPicked = color;
  applyStyle({ [target]: color }, trying);
}
function endColors() {
  settleTried();
  ownColors.value = settings.colors = addRecentColor(ownColors.value, lastPicked);
  writeWhiteboardSettings(settings);
}

function exitFocus(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || !focused.value) return;
  const state = api.value?.getAppState();
  if (state?.openDialog || state?.editingTextElement || state?.openMenu || state?.openSidebar) return;
  focused.value = false;
}

function selectTool(type: ToolType) {
  api.value?.setActiveTool({ type, locked: api.value.getAppState().activeTool.locked });
  focusCanvas();
}

function toggleLock() {
  const editor = api.value;
  if (!editor) return;
  const { activeTool } = editor.getAppState();
  const type = (activeTool.type === 'custom' ? 'selection' : activeTool.type) as ToolType;
  editor.setActiveTool({ type, locked: !activeTool.locked });
  focusCanvas();
}

const props = defineProps<{ page: WorkspacePage }>();
const emit = defineEmits<{ change: [page: WorkspacePage, content: string] }>();
const host = ref<HTMLElement>();
const error = ref('');
let root: Root | undefined;
let observer: MutationObserver | undefined;
let fitFrame: number | undefined;
let viewportObserver: ResizeObserver | undefined;

// Excalidraw anchors resizes at the upper left. Keep the point under the
// center stationary when the navigation rail opens or the phone rotates.
function observeViewport(container: HTMLElement) {
  let previous = container.getBoundingClientRect();
  // What the keyboard took and how far the board moved for it, to put it back when the keyboard leaves.
  let taken = 0;
  let moved = 0;
  viewportObserver = new ResizeObserver(([entry]) => {
    requestAnimationFrame(nameMenuButton);
    const next = entry.contentRect;
    const dx = next.width - previous.width;
    const dy = next.height - previous.height;
    previous = next;
    if (!api.value || !hasContent.value || (!dx && !dy)) return;
    const { scrollX, scrollY, zoom, editingTextElement } = api.value.getAppState();
    if (editingTextElement) {
      taken += dy;
      // The keyboard took part of the board: bring what is being written back into view.
      const text = container.querySelector('.excalidraw-wysiwyg')?.getBoundingClientRect();
      if (!text) return;
      const { top, bottom } = container.getBoundingClientRect();
      const move = distanceToShow(text.top, text.bottom, top + 24, bottom - 32);
      if (move) {
        moved += move / zoom.value;
        api.value.updateScene({ appState: { scrollY: scrollY - move / zoom.value }, captureUpdate: CaptureUpdateAction.NEVER });
      }
      return;
    }
    const back = moved + (dy + taken) / (2 * zoom.value);
    taken = moved = 0;
    api.value.updateScene({
      appState: { scrollX: scrollX + dx / (2 * zoom.value), scrollY: scrollY + back },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  });
  viewportObserver.observe(container);
}
let version = '';
let lastZoom = 0;
let lastX = 0;
let lastY = 0;
let initialData: ExcalidrawInitialDataState;
let initialFiles: Record<string, unknown> | undefined;

// Excalidraw labels unnamed frames with a hard-coded English "Frame". Give each new frame
// a Spanish name once; the change rides along with its creation and is not a separate undo.
function nameNewFrames(elements: readonly ExcalidrawElement[]): boolean {
  const editor = api.value;
  const unnamed = elements.filter(element => element.type === 'frame' && !element.isDeleted && element.name === null && !received.has(element.id));
  if (!editor || !unnamed.length) return false;
  let count = elements.filter(element => element.type === 'frame' && !element.isDeleted && element.name !== null).length;
  const renamed = new Map(unnamed.map(frame => [frame.id, newElementWith(frame as ExcalidrawFrameElement, { name: `Marco ${++count}` })]));
  editor.updateScene({
    elements: editor.getSceneElementsIncludingDeleted().map(element => renamed.get(element.id) ?? element),
    captureUpdate: CaptureUpdateAction.NEVER,
  });
  return true;
}

// "Clear canvas" also resets Excalidraw's drawing options. Any other change touches the
// options one at a time, so a reset is recognisable and the person's options are put back.
function rememberStyle(elements: readonly ExcalidrawElement[], state: Parameters<NonNullable<ExcalidrawProps['onChange']>>[1]): void {
  const style = pickWhiteboardStyle(state);
  const changed = changedStyleKeys(settings.style, style);
  if (!changed.length) return;
  const emptied = !elements.some(element => !element.isDeleted);
  if (emptied && (hasContent.value || changed.length > 1) && api.value && version) {
    api.value.updateScene({ appState: settings.style as typeof state, captureUpdate: CaptureUpdateAction.NEVER });
    return;
  }
  settings.style = style;
  writeWhiteboardSettings(settings);
}

// Ignore selection, cursor and viewport events. While something is being dragged or drawn the whole
// board is not saved at every step: it is when the hand lets go, or when the page is left.
const save: NonNullable<ExcalidrawProps['onChange']> = (elements, state, files) => {
  if (state.isLoading) return;
  nameMenuButton();
  rememberStyle(elements, state);
  if (host.value && (lastZoom !== state.zoom.value || lastX !== state.scrollX || lastY !== state.scrollY)) {
    const scale = state.zoom.value;
    lastZoom = scale;
    lastX = state.scrollX;
    lastY = state.scrollY;
    view.value = { x: state.scrollX, y: state.scrollY, zoom: scale };
    const spacing = 24 * scale * 2 ** -Math.floor(Math.log2(scale));
    host.value.style.setProperty('--dot-gap', spacing + 'px');
    host.value.style.setProperty('--dot-origin', (state.scrollX * scale) + 'px ' + (state.scrollY * scale) + 'px');
  }
  active.value = state.activeTool.type;
  locked.value = state.activeTool.locked;
  // Excalidraw's menus live inside the canvas layer, so the floating bars step aside while one is open.
  popupOpen.value = Boolean(state.contextMenu || state.openPopup || state.openDialog);
  menuOpen.value = Boolean(state.openMenu);
  selected.value = Object.keys(state.selectedElementIds).length > 0;
  const sample = selected.value ? elements.find(el => state.selectedElementIds[el.id] && !el.isDeleted) : undefined;
  textOnly.value = sample ? sample.type === 'text' && !elements.some(el =>
    state.selectedElementIds[el.id] && !el.isDeleted && el.type !== 'text') : active.value === 'text';
  imageOnly.value = sample?.type === 'image' && !elements.some(el =>
    state.selectedElementIds[el.id] && !el.isDeleted && el.type !== 'image');
  ink.value = sample?.strokeColor ?? state.currentItemStrokeColor;
  fill.value = sample?.backgroundColor ?? state.currentItemBackgroundColor;
  width.value = sample?.strokeWidth ?? state.currentItemStrokeWidth;
  opacity.value = sample?.opacity ?? state.currentItemOpacity;
  const chosen = selected.value ? elements.filter(el => state.selectedElementIds[el.id] && !el.isDeleted) : [];
  kinds.value = chosen.filter(el => el.type !== 'text' || !el.containerId || !state.selectedElementIds[el.containerId]).map(el => el.type);
  const arrow = chosen.find(el => el.type === 'arrow');
  heads.value = arrow?.type === 'arrow' ? [arrow.startArrowhead, arrow.endArrowhead]
    : !selected.value && active.value === 'arrow' ? [state.currentItemStartArrowhead, state.currentItemEndArrowhead] : undefined;
  const written = chosen.find(el => el.type === 'text') ?? elements.find(el => el.type === 'text' && !el.isDeleted && el.containerId && state.selectedElementIds[el.containerId]);
  titleFont.value = (written?.type === 'text' ? written.fontFamily : state.currentItemFontFamily) === FONT_FAMILY['Lilita One'];
  touch.value = Boolean(host.value?.querySelector('.excalidraw--mobile'));
  sheet.value = state.openMenu === 'shape';
  searching.value = Boolean(state.openSidebar);
  // The bars get out of the way while the hand is drawing or moving something.
  handling.value = Boolean(state.newElement || state.resizingElement || state.selectedElementsAreBeingDragged || state.selectionElement);
  if (!handling.value) lookAtControls();
  if (!state.newElement && !state.resizingElement && nameNewFrames(elements)) return;
  if (live && (state.selectedElementIds !== lastSelection)) {
    lastSelection = state.selectedElementIds;
    reportSelection();
  }
  if (heldSave !== undefined && state.cursorButton !== 'down') commit();
  const next = hashElementsVersion(elements) + ':' + state.viewBackgroundColor + ':' + Object.keys(files).length;
  if (version === next) return;
  drawing.value += 1;
  const first = !version;
  version = next;
  const shown = getNonDeletedElements(elements);
  hasContent.value = shown.length > 0;
  const visible = withoutDrafts(shown);
  if (first && !elements.length) return;
  if (first && initialData.elements?.length) {
    elements.forEach(element => agreed.set(element.id, { ...element }));
    background = state.viewBackgroundColor;
    fitFrame = requestAnimationFrame(() => api.value?.scrollToContent(undefined, { fitToContent: true }));
    return;
  }
  // Showing someone else's edit, or an image that has just loaded, is not an edit made here.
  if (isAgreed(visible, state.viewBackgroundColor)) return;
  shareEdits(visible, state.newElement?.id);
  // Without a direct connection, what is saved is the only thing the others see.
  if (state.cursorButton === 'down' && (reachesOthers || !live?.visitors.value.length)) heldSave ??= window.setTimeout(commit, HOLD);
  else commit();
};
const HOLD = 2_500;
let heldSave: number | undefined;
function isAgreed(visible: readonly ExcalidrawElement[], color: string): boolean {
  return color === background && visible.length === agreed.size && visible.every(element => {
    const known = agreed.get(element.id);
    return known && sameVersion(known, element);
  });
}
function commit() {
  window.clearTimeout(heldSave);
  heldSave = undefined;
  const editor = api.value;
  if (!editor) return;
  const visible = withoutDrafts(editor.getSceneElements());
  const { viewBackgroundColor } = editor.getAppState();
  if (isAgreed(visible, viewBackgroundColor)) return;
  const used = new Set<string>(visible.flatMap(element => element.type === 'image' && element.fileId ? [element.fileId] : []));
  const content = JSON.stringify({
    elements: visible, appState: { viewBackgroundColor },
    files: storedFiles(used, editor.getFiles() as unknown as Record<string, BoardFile>),
  });
  agree(visible, viewBackgroundColor, content);
  error.value = content.length > 2_000_000 ? 'La pizarra supera el límite de sincronización. Reduce su tamaño o expórtala desde el menú.' : '';
  emit('change', props.page, content);
}
function commitHeld() { if (heldSave !== undefined) commit(); }
window.addEventListener('pagehide', commitHeld, { capture: true });
document.addEventListener('visibilitychange', commitHeld, { capture: true });
onBeforeUnmount(() => {
  commitHeld();
  window.removeEventListener('pagehide', commitHeld, { capture: true });
  document.removeEventListener('visibilitychange', commitHeld, { capture: true });
});

// ---- Images. The board keeps a reference to each one; the picture itself is stored apart.
const references = new Map<string, BoardFile>();
const releases: (() => void)[] = [];
const imageInput = ref<HTMLInputElement>();
const addingImages = ref(false);
const draggingImages = ref(false);
function showFiles(files: readonly BoardFile[]) {
  if (files.length) api.value?.addFiles(files as unknown as BinaryFileData[]);
}
function storedFiles(used: ReadonlySet<string>, files: Record<string, BoardFile>): Record<string, BoardFile> {
  return Object.fromEntries([...used].flatMap(id => {
    const file = files[id];
    if (!references.has(id) && file) {
      const { reference, saved } = storeEmbeddedFile(file);
      references.set(id, reference);
      releases.push(retainBlockImage(boardAssetId(reference)!));
      saved.catch(() => { error.value = 'No se pudo guardar una imagen de la pizarra. Bórrala y vuelve a añadirla.'; });
    }
    const reference = references.get(id);
    return reference ? [[id, reference]] : [];
  }));
}
/** Loads the images the board points to and has not shown yet. */
function loadFiles(files: Record<string, unknown> | undefined) {
  const missing = boardFiles(files).filter(file => boardAssetId(file) && !references.has(file.id));
  if (!missing.length) return;
  for (const file of missing) {
    references.set(file.id, file);
    releases.push(retainBlockImage(boardAssetId(file)!));
  }
  const load = async (pending: BoardFile[], attempt: number): Promise<void> => {
    const loaded = await resolveBoardFiles(Object.fromEntries(pending.map(file => [file.id, file])));
    if (!root) return;
    showFiles(loaded);
    const left = pending.filter(file => !loaded.some(item => item.id === file.id));
    // Someone else's image can still be on its way when the drawing that uses it arrives.
    if (left.length && attempt < 4) window.setTimeout(() => { void load(left, attempt + 1); }, 1_500 * 2 ** attempt);
  };
  void load(missing, 0);
}
async function addImages(files: readonly File[], at?: { x: number; y: number }) {
  const editor = api.value;
  if (!editor || !files.length || addingImages.value) return;
  addingImages.value = true;
  const problems: string[] = [];
  const pictures: { id: string; width: number; height: number }[] = [];
  try {
    for (const file of files) {
      try {
        if (file.type && !file.type.startsWith('image/')) throw new Error('no es una imagen');
        if (file.size > BOARD_IMAGE_LIMIT) throw new Error('supera los 25 MB');
        const { blob, width: imageWidth, height: imageHeight } = await optimizeBoardImage(file);
        const id = crypto.randomUUID().replaceAll('-', '');
        const assetId = await saveBlockImage(blob);
        references.set(id, assetReference(id, blob.type, assetId));
        releases.push(retainBlockImage(assetId));
        showFiles([{ id, mimeType: blob.type, created: Date.now(), dataURL: await readAsDataUrl(blob) }]);
        pictures.push({ id, width: imageWidth, height: imageHeight });
      } catch (cause) { problems.push(`${file.name || 'Imagen'}: ${cause instanceof Error ? cause.message : 'no se pudo abrir'}`); }
    }
    if (api.value === editor && pictures.length) placeImages(pictures, at);
  } finally { addingImages.value = false; }
  notice.value = problems.length ? 'No se añadió ' + problems.join(' · ') : '';
  window.clearTimeout(noticeTimer);
  if (notice.value) noticeTimer = window.setTimeout(() => { notice.value = ''; }, 6_000);
}
const notice = ref('');
let noticeTimer: number | undefined;
/** Puts the images side by side in rows, centred where they were dropped or on what is on screen. */
function placeImages(pictures: readonly { id: string; width: number; height: number }[], at?: { x: number; y: number }) {
  const editor = api.value!;
  const state = editor.getAppState();
  const view = { width: state.width / state.zoom.value, height: state.height / state.zoom.value };
  const center = at ?? { x: view.width / 2 - state.scrollX, y: view.height / 2 - state.scrollY };
  const perRow = Math.ceil(Math.sqrt(pictures.length));
  const limit = { width: view.width * .6 / perRow, height: view.height * .6 / Math.ceil(pictures.length / perRow) };
  const gap = 24;
  const rows: { items: { id: string; width: number; height: number }[]; width: number; height: number }[] = [];
  pictures.forEach((picture, index) => {
    const scale = Math.min(1, limit.width / picture.width, limit.height / picture.height);
    const item = { id: picture.id, width: picture.width * scale, height: picture.height * scale };
    const row = index % perRow ? rows.at(-1)! : (rows.push({ items: [], width: -gap, height: 0 }), rows.at(-1)!);
    row.items.push(item);
    row.width += item.width + gap;
    row.height = Math.max(row.height, item.height);
  });
  let y = center.y - (rows.reduce((total, row) => total + row.height, 0) + gap * (rows.length - 1)) / 2;
  const placed = rows.flatMap(row => {
    let x = center.x - row.width / 2;
    const items = row.items.map(item => {
      const element = { type: 'image' as const, fileId: item.id as BinaryFileData['id'], status: 'saved' as const, x, y: y + (row.height - item.height) / 2, width: item.width, height: item.height };
      x += item.width + gap;
      return element;
    });
    y += row.height + gap;
    return items;
  });
  insert(convertToExcalidrawElements(placed));
}
function insert(elements: readonly ExcalidrawElement[], select = true) {
  const editor = api.value;
  if (!editor) return;
  editor.setActiveTool({ type: 'selection' });
  editor.updateScene({
    elements: [...editor.getSceneElementsIncludingDeleted(), ...elements],
    appState: { selectedElementIds: !select ? {} : Object.fromEntries(elements.map(element => [element.id, true as const])) },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  focusCanvas();
}
function viewCentre() {
  const { width, height, zoom, scrollX, scrollY } = api.value!.getAppState();
  return { x: width / zoom.value / 2 - scrollX, y: height / zoom.value / 2 - scrollY };
}
function startFrom(id: BoardTemplateId) {
  const editor = api.value;
  if (!editor) return;
  const { x, y } = viewCentre();
  const elements = convertToExcalidrawElements(boardTemplate(id).map(element => ({ ...element, x: (element.x ?? 0) + x, y: (element.y ?? 0) + y })));
  insert(elements, false);
  editor.scrollToContent(elements, { fitToViewport: true, viewportZoomFactor: .7, animate: true });
}
/** A note lands in the middle of the screen, ready to be written; the next ones step aside and change colour. */
let notes = 0;
function addNote() {
  if (!api.value) return;
  const { x, y } = viewCentre();
  const step = (notes % 5) * 24;
  insert(convertToExcalidrawElements([{
    type: 'rectangle', x: x - 90 + step, y: y - 80 + step, width: 180, height: 160, roughness: 0, roundness: { type: 3 },
    backgroundColor: NOTE_COLORS[notes++ % NOTE_COLORS.length], fillStyle: 'solid', strokeColor: 'transparent',
  }]));
  requestAnimationFrame(() => press('Enter', 'Enter'));
}
/** Copying and deleting go through Excalidraw's own shortcuts, which know about groups, labels and arrows. */
const COMMAND_KEY = /Mac|iP(hone|ad|od)/.test(navigator.platform) ? 'metaKey' : 'ctrlKey';
function press(key: string, code: string, command = false) {
  focusCanvas();
  host.value?.querySelector('.excalidraw')?.dispatchEvent(new KeyboardEvent('keydown', { key, code, [COMMAND_KEY]: command, bubbles: true, cancelable: true }));
}
function chooseImages(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = '';
  void addImages(files);
}
const imagesIn = (data: DataTransfer | null) => Array.from(data?.files ?? []).filter(file => file.type.startsWith('image/'));
function dragImages(event: DragEvent) {
  draggingImages.value = Array.from(event.dataTransfer?.items ?? []).some(item => item.kind === 'file' && item.type.startsWith('image/'));
}
function endImageDrag(event: DragEvent) {
  if (!(event.relatedTarget instanceof Node) || !host.value?.contains(event.relatedTarget)) draggingImages.value = false;
}
// A dropped or pasted picture takes the same path as the button. Excalidraw's own files (a PNG with its drawing inside) stay with it.
function dropImages(event: DragEvent) {
  draggingImages.value = false;
  const files = imagesIn(event.dataTransfer);
  const editor = api.value;
  if (!editor || !files.length || files.some(file => /\.excalidraw\./i.test(file.name))) return;
  event.preventDefault();
  event.stopPropagation();
  const state = editor.getAppState();
  void addImages(files, { x: (event.clientX - state.offsetLeft) / state.zoom.value - state.scrollX, y: (event.clientY - state.offsetTop) / state.zoom.value - state.scrollY });
}
function pasteImages(event: ClipboardEvent) {
  const files = imagesIn(event.clipboardData);
  const target = event.target;
  if (!files.length || !(target instanceof Node) || event.clipboardData?.getData('text/plain')) return;
  if (target !== document.body && !host.value?.contains(target)) return;
  event.preventDefault();
  event.stopPropagation();
  void addImages(files);
}

// ---- Working together. What was last agreed on with everyone else, to tell their edits from the ones made here.
const live = inject(liveContextKey, null);
const agreed = new Map<string, ExcalidrawElement>();
const received = new Set<string>();
let agreedContent = props.page.content;
let background: string | undefined;
let lastSelection: unknown;
function agree(elements: readonly ExcalidrawElement[], color: string | undefined, content: string) {
  agreed.clear();
  // Excalidraw changes its elements in place, so a copy is what can be compared later.
  elements.forEach(element => agreed.set(element.id, { ...element }));
  background = color;
  agreedContent = content;
}
function receive(content: string) {
  const editor = api.value;
  if (!editor || content === agreedContent) return;
  let scene: { elements: ExcalidrawElement[]; appState?: { viewBackgroundColor?: string }; files?: Record<string, unknown> };
  try {
    scene = content ? JSON.parse(content) : { elements: [] };
    if (!Array.isArray(scene.elements)) return;
  } catch { return; }
  const state = editor.getAppState();
  const present = editor.getSceneElementsIncludingDeleted();
  const mine = new Map(present.map(element => [element.id, element]));
  const busy = inHand(state);
  const merged = mergeElements([...agreed.values()] as never[], withoutDrafts(getNonDeletedElements(present)) as never[], scene.elements as never[]) as unknown as ExcalidrawElement[];
  // A draft stays only while it is ahead of what has been saved.
  const saved = new Map(merged.map(element => [element.id, element]));
  for (const [id, draft] of drafts) {
    const element = saved.get(id);
    if (element ? isNewer(element, draft.element) : agreed.has(id)) drafts.delete(id);
    else if (element && sameVersion(element, draft.element)) {
      draft.saved = true;
      if (draft.placed || !mine.has(id)) drafts.delete(id);
    }
  }
  const next = merged.map(element => {
    const own = mine.get(element.id);
    if (!own) received.add(element.id);
    // What the hand is on right now is not taken away from it.
    if (own && !own.isDeleted && busy.has(element.id)) return own;
    if (own && !own.isDeleted && sameVersion(own, element)) return own;
    // Its movement is still being shown: it gets there on its own.
    const draft = drafts.get(element.id);
    if (!own || own.isDeleted || !draft) return element;
    draft.shown = { id: own.id, version: own.version, versionNonce: own.versionNonce };
    return own;
  });
  const kept = new Set(next.map(element => element.id));
  for (const element of present) {
    if (kept.has(element.id)) continue;
    if (element.isDeleted || busy.has(element.id) || drafts.has(element.id)) next.push(element);
    else next.push(newElementWith(element, { isDeleted: true }));
  }
  byIndex(next);
  const color = scene.appState?.viewBackgroundColor ?? state.viewBackgroundColor;
  agree(scene.elements, color, content);
  loadFiles(scene.files);
  showFiles(boardFiles(scene.files).filter(file => !boardAssetId(file)));
  editor.updateScene({
    elements: next, captureUpdate: CaptureUpdateAction.NEVER,
    ...(color === state.viewBackgroundColor ? {} : { appState: { viewBackgroundColor: color } }),
  });
}
watch(() => props.page.content, receive);

// ---- Drawings in progress. The others see each step at once, and the edit that is saved right after confirms it.
// Someone else's draft is on the board but never counts as part of it here.
interface Draft {
  /** The latest step, and the way to it. */
  element: ExcalidrawElement;
  track: PlayTrack<ExcalidrawElement>;
  client: string;
  /** Which version of it is on the board now. */
  shown?: { id: string; version: number; versionNonce: number };
  placed: boolean;
  saved: boolean;
  at: number;
}
const DRAFT_LIFE = 10_000;
const drafts = new Map<string, Draft>();
let draftFrame: number | undefined;
let draftExpiry: number | undefined;
let drawAgainAt = 0;
let drawCost = 0;

function inHand(state: ReturnType<ExcalidrawImperativeAPI['getAppState']>): Set<string | undefined> {
  const ids = new Set([state.newElement?.id, state.editingTextElement?.id, state.resizingElement?.id, state.selectedLinearElement?.isDragging ? state.selectedLinearElement.elementId : undefined]);
  if (state.selectedElementsAreBeingDragged) Object.keys(state.selectedElementIds).forEach(id => ids.add(id));
  return ids;
}
/** The board as everyone has it saved, plus the edits made here. */
function withoutDrafts<T extends ExcalidrawElement>(elements: readonly T[]): readonly T[] {
  if (!drafts.size) return elements;
  return elements.flatMap(element => {
    const shown = drafts.get(element.id)?.shown;
    if (!shown || !sameVersion(shown, element)) return [element];
    const known = agreed.get(element.id) as T | undefined;
    return known ? [known] : [];
  });
}
/** Someone else's element at this very moment, on its way from one step to the next. */
function pose(draft: Draft, now: number): ExcalidrawElement | null {
  const step = draft.track.read(live?.playTime(draft.client, now) ?? now);
  if (!step) return null;
  const { from, to, part, done } = step;
  draft.placed = done;
  if (done) return { ...to };
  const sized = from.width === to.width && from.height === to.height;
  const { version, versionNonce } = to;
  // The points of a line and the size of a text go together with the rest of their step.
  if (!sized && ('points' in from || from.type === 'text')) return { ...from, version, versionNonce };
  return {
    ...from, version, versionNonce, x: between(from.x, to.x, part), y: between(from.y, to.y, part),
    ...(sized ? {} : { width: between(from.width, to.width, part), height: between(from.height, to.height, part) }),
  };
}
function showDrafts(now: number) {
  draftFrame = undefined;
  const editor = api.value;
  if (!editor || !drafts.size) return;
  if (now < drawAgainAt) { draftFrame = requestAnimationFrame(showDrafts); return; }
  const busy = inHand(editor.getAppState());
  const waiting = new Set(drafts.keys());
  let changed = false;
  let moving = false;
  const show = (id: string, draft: Draft): ExcalidrawElement | null => {
    const element = pose(draft, now);
    if (!element) return null;
    changed = true;
    moving ||= !draft.placed;
    draft.shown = { id, version: element.version, versionNonce: element.versionNonce };
    if (draft.placed && draft.saved) drafts.delete(id);
    return element;
  };
  const next = editor.getSceneElementsIncludingDeleted().map(own => {
    const draft = drafts.get(own.id);
    waiting.delete(own.id);
    if (!draft || busy.has(own.id)) return own;
    if (!draft.shown || !sameVersion(draft.shown, own)) {
      if (!isNewer(draft.element, own)) { drafts.delete(own.id); return own; }
    } else if (draft.placed) return own;
    return show(own.id, draft) ?? own;
  });
  for (const id of waiting) {
    const element = show(id, drafts.get(id)!);
    if (!element) continue;
    received.add(id);
    next.push(element);
  }
  if (moving) draftFrame = requestAnimationFrame(showDrafts);
  if (!changed) return;
  // Painted within this same frame, together with the pointer.
  const started = performance.now();
  flushSync(() => editor.updateScene({ elements: byIndex(next), captureUpdate: CaptureUpdateAction.NEVER }));
  // Where painting the board takes long, it is painted less often and the pointers stay smooth.
  drawCost += (performance.now() - started - drawCost) * .2;
  drawAgainAt = drawCost > 10 ? now + Math.min(100, drawCost * 2.5) : 0;
}
/** Takes away drafts whose edit never came, and goes back to what is saved. */
function dropDrafts(ids: ReadonlySet<string>) {
  const editor = api.value;
  if (!editor || !ids.size) return;
  const next = editor.getSceneElementsIncludingDeleted().map(own => {
    const shown = ids.has(own.id) ? drafts.get(own.id)?.shown : undefined;
    if (!shown || !sameVersion(shown, own)) return own;
    const known = agreed.get(own.id);
    return known ? { ...known } : newElementWith(own, { isDeleted: true });
  });
  ids.forEach(id => drafts.delete(id));
  editor.updateScene({ elements: next, captureUpdate: CaptureUpdateAction.NEVER });
}
function expireDrafts() {
  draftExpiry = undefined;
  const limit = performance.now() - DRAFT_LIFE;
  dropDrafts(new Set([...drafts].filter(([, draft]) => draft.at <= limit).map(([id]) => id)));
  if (drafts.size) draftExpiry = window.setTimeout(expireDrafts, DRAFT_LIFE / 4);
}
function receiveDraft({ updates, gone }: BoardDraft, client: string, time: number) {
  if (!api.value) return;
  for (const update of updates) {
    const { id } = update.element;
    const previous = drafts.get(id);
    const known = agreed.get(id);
    // A picture that has just been added comes with its file when it is saved.
    if (update.element.type === 'image' && !known) continue;
    const element = readDraft(update, previous?.element ?? known) as ExcalidrawElement | null;
    if (!element || (previous && !isNewer(element, previous.element)) || (known && !isNewer(element, known))) continue;
    const track = previous?.client === client ? previous.track : createPlayTrack<ExcalidrawElement>();
    // It leaves from where it is on this screen.
    if (track !== previous?.track && known) track.push(time - 16, { ...known });
    track.push(time, element);
    drafts.set(id, { element, track, client, shown: previous?.shown, placed: false, saved: false, at: performance.now() });
  }
  dropDrafts(new Set(gone.filter(id => drafts.has(id) && !agreed.has(id))));
  if (!drafts.size) return;
  draftFrame ??= requestAnimationFrame(showDrafts);
  draftExpiry ??= window.setTimeout(expireDrafts, DRAFT_LIFE);
}

const FRAME = 15;
// The version of each element that the others have already been sent.
const told = new Map<string, string>();
let reachesOthers = false;
const edits = new Map<string, ExcalidrawElement>();
const removed = new Set<string>();
const shared = new Set<string>();
const sentPoints = new Map<string, number>();
let strokeId: string | undefined;
let shareTimer: number | undefined;
let shareAfter = 0;
function shareEdits(visible: readonly ExcalidrawElement[], drawingId: string | undefined) {
  if (!live?.visitors.value.length) { told.clear(); reachesOthers = false; return; }
  strokeId = drawingId;
  const present = new Set<string>();
  for (const element of visible) {
    present.add(element.id);
    const known = agreed.get(element.id);
    const version = element.version + ':' + element.versionNonce;
    if ((known && sameVersion(known, element)) || told.get(element.id) === version) continue;
    told.set(element.id, version);
    edits.set(element.id, element);
  }
  for (const id of shared) if (!present.has(id)) { shared.delete(id); edits.delete(id); sentPoints.delete(id); removed.add(id); }
  if (shareTimer !== undefined || !(edits.size || removed.size)) return;
  const wait = shareAfter - performance.now();
  if (wait <= 0) flushEdits();
  else shareTimer = window.setTimeout(flushEdits, wait);
}
function flushEdits() {
  shareTimer = undefined;
  const elements = [...edits.values()];
  const size = live?.sendDraft({
    updates: elements.map(element => draftUpdate(element, element.type === 'freedraw' && element.id === strokeId ? sentPoints.get(element.id) ?? 0 : 0)),
    gone: [...removed],
  });
  if (size === undefined) return;
  if (size === null) { shareTimer = window.setTimeout(flushEdits, FRAME * 2); return; }
  reachesOthers = size > 0;
  // Large drawings go at the pace the connection can take.
  shareAfter = performance.now() + Math.max(FRAME, size / 1_000);
  if (!size) sentPoints.clear();
  else for (const element of elements) {
    shared.add(element.id);
    if (element.type === 'freedraw') sentPoints.set(element.id, element.points.length);
  }
  edits.clear();
  removed.clear();
}
const stopDrafts = live?.onDraft(receiveDraft);
onBeforeUnmount(() => {
  stopDrafts?.();
  if (draftFrame !== undefined) cancelAnimationFrame(draftFrame);
  window.clearTimeout(draftExpiry);
  window.clearTimeout(shareTimer);
});

function reportSelection() {
  const editor = api.value;
  if (!live || !editor) return;
  const selection = Object.keys(editor.getAppState().selectedElementIds).slice(0, 50);
  live.setCursor(selection.length ? { selected: selection } : null);
}
function forgetPointer() { live?.setPointer(null); }
const view = ref({ x: 0, y: 0, zoom: 1 });
// Moving the drawing moves the frames other people have around what they selected.
const drawing = ref(0);
function boundsOf(ids: readonly string[]): BoardBounds[] {
  void drawing.value;
  const elements = (api.value?.getSceneElements() ?? []).filter(element => ids.includes(element.id));
  if (!elements.length) return [];
  const [left, top, right, bottom] = getCommonBounds(elements);
  return [{ x: left, y: top, width: right - left, height: bottom - top }];
}
/** Pointers and selections are drawn over the board in each person's colour; only the laser trail is Excalidraw's. */
function showLasers() {
  const lasers = (live?.visitors.value ?? []).filter(({ client }) => live?.pointers.get(client)?.laser);
  if (!lasers.length && !api.value?.getAppState().collaborators.size) return;
  api.value?.updateScene({
    collaborators: new Map(lasers.map(({ client, person, color }) => {
      const { x, y, down } = live!.pointers.get(client)!;
      return [client as SocketId, {
        id: person.id, socketId: client as SocketId, username: person.username || person.name,
        color: { background: color, stroke: color }, button: down ? 'down' : 'up', pointer: { x, y, tool: 'laser' },
      } satisfies Collaborator];
    })),
    captureUpdate: CaptureUpdateAction.NEVER,
  });
}
const stopLasers = live?.onPointer(showLasers);
onBeforeUnmount(() => { stopLasers?.(); live?.setPointer(null); });

function render() {
  if (!host.value || !root) return;
  dark.value = getComputedStyle(host.value).colorScheme === 'dark';
  const options: ExcalidrawProps = {
    excalidrawAPI: instance => {
      api.value = instance;
      loadFiles(initialFiles);
      showLasers();
    },
    onPointerUpdate: ({ pointer, button }) => {
      live?.setPointer({ x: pointer.x, y: pointer.y, ...(button === 'down' ? { down: true } : {}), ...(pointer.tool === 'laser' ? { laser: true } : {}) });
    },
    initialData, name: props.page.title, langCode: 'es-ES',
    theme: dark.value ? 'dark' : 'light',
    onChange: save, handleKeyboardGlobally: false,
    UIOptions: { tools: { image: true } },
  };
  // Only the actions that make sense inside KNote: no social links or theme switch.
  const { DefaultItems } = MainMenu;
  const menu = createElement(MainMenu, null,
    createElement(MainMenu.Group, { title: 'Archivo', children: [
      createElement(DefaultItems.SaveAsImage, { key: 'image' }),
      createElement(DefaultItems.Export, { key: 'export' }),
      createElement(DefaultItems.LoadScene, { key: 'load' }),
    ] }),
    createElement(MainMenu.Separator),
    createElement(MainMenu.Group, { title: 'Pizarra', children: [
      createElement(DefaultItems.SearchMenu, { key: 'search' }),
      createElement(DefaultItems.Help, { key: 'help' }),
      createElement(DefaultItems.ClearCanvas, { key: 'clear' }),
    ] }),
    createElement(MainMenu.Separator),
    createElement(DefaultItems.ChangeCanvasBackground),
  );
  root.render(createElement(Excalidraw, options, menu));
}
watch(() => props.page.title, render);
onMounted(() => {
  if (!host.value) return;
  Object.assign(window, { EXCALIDRAW_ASSET_PATH: '/whiteboard/' });
  try {
    const scene = props.page.content ? JSON.parse(props.page.content) : { elements: [] };
    if (!Array.isArray(scene.elements)) throw new Error();
    initialFiles = scene.files;
    initialData = {
      ...scene, scrollToContent: true, files: Object.fromEntries(boardFiles(scene.files).filter(file => !boardAssetId(file)).map(file => [file.id, file])),
      appState: {
        currentItemRoughness: 0, currentItemFontFamily: FONT_FAMILY.Excalifont, ...scene.appState, ...settings.style,
        activeTool: { type: 'selection', customType: null, lastActiveTool: null, fromSelection: false, locked: settings.locked },
      },
    };
  } catch {
    error.value = 'No se pudo leer la pizarra. Se conserva el contenido original.';
    return;
  }
  window.addEventListener('keydown', exitFocus);
  window.addEventListener('paste', pasteImages, { capture: true });
  dialogObserver = new MutationObserver(focusOpenedDialog);
  dialogObserver.observe(document.body, { childList: true });
  if (dock.value) {
    dockObserver = new ResizeObserver(placeIndicator);
    dockObserver.observe(dock.value);
  }
  observeViewport(host.value);
  root = createRoot(host.value);
  render();
  observer = new MutationObserver(render);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-palette'], subtree: true });
});
onBeforeUnmount(() => {
  if (fitFrame !== undefined) cancelAnimationFrame(fitFrame);
  window.removeEventListener('keydown', exitFocus);
  window.removeEventListener('paste', pasteImages, { capture: true });
  window.clearTimeout(noticeTimer);
  releases.forEach(release => release());
  viewportObserver?.disconnect();
  dockObserver?.disconnect();
  if (controlsFrame !== undefined) cancelAnimationFrame(controlsFrame);
  dialogObserver?.disconnect();
  observer?.disconnect();
  root?.unmount();
  root = undefined;
});
</script>

<template>
  <Teleport to="#whiteboard-actions">
    <div class="board-actions" :class="{ 'is-focused': focused }">
      <Button variant="soft" color="neutral" size="sm" :aria-pressed="focused"
        :aria-label="focused ? 'Salir del modo concentración' : 'Modo concentración'"
        :title="focused ? 'Salir del modo concentración (Esc)' : 'Modo concentración'" @click="focused = !focused">
        <component :is="focused ? Minimize2 : Maximize2" aria-hidden="true" />
      </Button>
    </div>
  </Teleport>

  <div class="board-stage" :class="{ 'has-popup': popupOpen, 'has-menu': menuOpen, 'has-sidebar': searching, 'has-panel': panelOpen, 'is-handling': handling }">
    <nav ref="dock" class="board-dock" :class="{ 'is-ready': indicatorReady }" aria-label="Herramientas de dibujo">
      <span class="board-dock-indicator" aria-hidden="true" :class="{ 'is-hidden': !indicator }"
        :style="indicator ? { transform: `translate(${indicator.x}px, ${indicator.y}px)`, width: indicator.w + 'px', height: indicator.h + 'px' } : undefined" />
      <template v-for="(group, index) in toolGroups" :key="index">
        <span v-if="index" class="board-divider" aria-hidden="true" />
        <div class="board-dock-group" role="group">
          <Button
            v-for="[type, label, icon, key] in group" :key="type"
            :aria-label="label" :aria-keyshortcuts="key" :data-tip="label" :data-key="key"
            :aria-pressed="active === type" :disabled="!api" :data-tool="type"
            variant="soft" color="neutral" size="sm"
            @click="selectTool(type)"
          >
            <component :is="icon" aria-hidden="true" />
          </Button>
        </div>
      </template>
      <Button variant="soft" color="neutral" size="sm" :disabled="!api" aria-label="Añadir nota" data-tip="Nota" @click="addNote">
        <StickyNote aria-hidden="true" />
      </Button>
      <Button variant="soft" color="neutral" size="sm" class="board-image" :disabled="!api" :loading="addingImages"
        aria-label="Añadir imagen" data-tip="Imagen" @click="imageInput?.click()">
        <ImageIcon aria-hidden="true" />
      </Button>
      <input ref="imageInput" type="file" accept="image/*" multiple hidden aria-label="Imágenes para la pizarra" @change="chooseImages">
      <span class="board-divider" aria-hidden="true" />
      <Button variant="soft" color="neutral" size="sm" class="board-lock" :disabled="!api" :aria-pressed="locked"
        :aria-label="locked ? 'Desbloquear herramienta' : 'Mantener herramienta activa'"
        data-tip="Mantener herramienta" data-key="Q" @click="toggleLock">
        <component :is="locked ? Lock : LockOpen" aria-hidden="true" />
      </Button>
    </nav>

    <Transition name="board-pop">
      <div v-if="canStyle && api && !panelOpen" class="board-style" role="group" aria-label="Color y grosor del trazo">
        <span class="board-style-label">{{ panelTitle }}</span>
        <div v-if="!imageOnly" class="board-swatches">
          <Button v-for="[name, color] in palette" :key="color" variant="soft" color="neutral" size="sm"
            :aria-label="name" :title="name" :aria-pressed="ink === color" @click="updateStroke({ strokeColor: color })">
            <span class="ink-sample" :style="{ '--ink': color }">
              <Check v-if="ink === color" aria-hidden="true" />
            </span>
          </Button>
        </div>
        <BoardColors v-if="!imageOnly" :stroke="ink" :fill="fill" :fillable="!textOnly" :dark="dark" :recent="ownColors"
          :common="palette.map(([, color]) => color)" @pick="pickColor" @close="endColors" />
        <template v-if="!textOnly && !imageOnly">
          <span class="board-divider" aria-hidden="true" />
          <div class="board-widths">
            <Button v-for="([label, size], index) in STROKES" :key="label" variant="soft" color="neutral" size="sm"
              :aria-label="'Trazo ' + label.toLowerCase()" :title="label" :aria-pressed="strokeName === label"
              class="stroke-width" @click="updateStroke({ strokeWidth: size })">
              <span :style="{ height: (index * 2 + 1.5) + 'px' }" />
            </Button>
          </div>
        </template>
        <span v-if="!imageOnly" class="board-divider" aria-hidden="true" />
        <Button variant="soft" color="neutral" size="sm" data-tip="Propiedades"
          aria-label="Más opciones de estilo" @click="togglePanel(true)">
          <SlidersHorizontal />
        </Button>
        <template v-if="selected">
          <span class="board-divider" aria-hidden="true" />
          <Button variant="soft" color="neutral" size="sm" aria-label="Duplicar selección" data-tip="Duplicar" data-key="Ctrl D" @click="press('d', 'KeyD', true)"><Copy aria-hidden="true" /></Button>
          <Button variant="soft" color="neutral" size="sm" class="board-delete" aria-label="Eliminar selección" data-tip="Eliminar" data-key="Supr" @click="press('Delete', 'Delete')"><Trash2 aria-hidden="true" /></Button>
        </template>
      </div>
    </Transition>

    <Transition name="board-inspector">
      <BoardInspector v-if="api && panelOpen" :title="panelTitle" :controls="controls" :selected="selected" :single="kinds.length === 1"
        :stroke="ink" :fill="fill" :opacity="opacity" :can-stroke="canStroke" :can-fill="canFill" :heads="heads" :title-font="titleFont" :dark="dark" :recent="ownColors"
        :strokes="palette" :fills="fills" @use="useControl" @pick="pickColor" @colors-closed="endColors" @opacity="(value, trying) => applyStyle({ opacity: value }, trying)"
        @head="setHead" @title-font="useTitleFont" @action="runAction" @close="togglePanel(false)" />
    </Transition>

    <div class="board-view" role="group" aria-label="Vista del lienzo">
      <Button variant="soft" color="neutral" size="sm" :aria-pressed="dots"
        :aria-label="dots ? 'Ocultar cuadrícula de puntos' : 'Mostrar cuadrícula de puntos'" data-tip="Cuadrícula" @click="dots = !dots">
        <Grip aria-hidden="true" />
      </Button>
      <Button aria-label="Ajustar al contenido" data-tip="Ver todo"
        variant="soft" color="neutral" size="sm" :disabled="!hasContent"
        @click="api?.scrollToContent(undefined, { fitToContent: true, animate: true })">
        <Scan aria-hidden="true" />
      </Button>
    </div>

    <Transition name="board-fade">
      <BoardStart v-if="api && !error && !hasContent && active === 'selection' && !focused" @pick="startFrom" />
    </Transition>

    <BoardPeople v-if="live && live.visitors.value.length" :visitors="live.visitors.value" :view="view" :bounds-of="boundsOf" />
    <p v-if="error || notice" class="board-error" role="alert">{{ error || notice }}</p>
    <Transition name="board-fade"><div v-if="draggingImages" class="board-drop" aria-hidden="true"><ImageIcon /><span>Suelta para añadir a la pizarra</span></div></Transition>
    <section ref="host" class="knote-whiteboard" :class="{ 'with-dots': dots }" aria-label="Pizarra de dibujo y diagramas"
      @dragover.capture="dragImages" @dragleave="endImageDrag" @drop.capture="dropImages" @pointerleave="forgetPointer" />
  </div>
</template>

<style>
/* The page reserves room for a scrollbar the full-screen board never shows. */
html:has(.knote-canvas--whiteboard) { scrollbar-gutter: auto; }
.knote-main:has(> .knote-canvas--whiteboard) {
  container: board / inline-size;
  scrollbar-gutter: auto;
  display: flex;
  flex-direction: column;
  height: 100dvh;
  overflow: hidden;
}
.knote-main:has(> .knote-canvas--whiteboard) .knote-topbar-left { flex: 1; }
.knote-whiteboard-title {
  display: flex;
  align-items: center;
  min-width: 0;
  flex: 1;
  gap: .35rem;
}
.knote-whiteboard-title .knote-page-glyph { min-height: 0; }
.knote-whiteboard-title [id^="page-icon-"][id$="-trigger"] {
  width: 2rem !important;
  height: 2rem !important;
  min-height: 0 !important;
  padding: 0 !important;
}
.knote-whiteboard-title .knote-icon-trigger { width: 1.15rem !important; height: 1.15rem !important; }
.knote-whiteboard-title [data-balsa="input"] { flex: 1; min-width: 0; max-width: 28rem; margin: 0; }
.knote-whiteboard-title label { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; }
.knote-whiteboard-title input.knote-title-field {
  margin: 0;
  font-size: .95rem !important;
  font-weight: 600 !important;
  text-overflow: ellipsis;
}
.knote-main > .knote-canvas.knote-canvas--whiteboard {
  display: flex;
  width: 100%;
  max-width: none;
  min-height: 0;
  flex: 1;
  padding: 0;
  margin: 0;
}

/* Floating chrome shared by the dock, the style bar and the view controls. */
.board-stage {
  --board-island-bg: color-mix(in oklab, var(--balsa-role-foreground) 8%, var(--balsa-role-background));
  --board-island-border: color-mix(in oklab, var(--balsa-role-foreground) 13%, transparent);
  --board-island-shadow: 0 16px 38px -14px rgb(0 0 0 / .8);
  --board-gap: .75rem;
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  background: var(--balsa-role-background);
}
.knote-whiteboard { flex: 1; min-width: 0; min-height: 0; isolation: isolate; overflow: hidden; }
:is(.board-dock, .board-style, .board-view) {
  position: absolute;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: .15rem;
  padding: .3rem;
  border: 1px solid var(--board-island-border);
  border-radius: .8rem;
  background: var(--board-island-bg);
  box-shadow: var(--board-island-shadow);
  transition: opacity 120ms ease;
}
.board-dock {
  top: var(--board-gap);
  left: 50%;
  translate: -50% 0;
  max-width: calc(100% - 2 * var(--board-gap));
  overflow-x: auto;
  scrollbar-width: none;
}
.board-dock-group { display: flex; gap: .15rem; }
.board-dock [data-balsa="button"] { width: 2.1rem; height: 2.1rem; }
.board-divider {
  flex: none;
  width: 1px;
  height: 1.1rem;
  margin-inline: .15rem;
  background: var(--balsa-role-border);
}
.board-stage [data-balsa="button"] {
  position: relative;
  flex: none;
  width: 2.1rem;
  height: 2.1rem;
  padding: 0 !important;
  border-radius: .55rem;
  transition: background-color 120ms, color 120ms, transform 120ms;
}
.board-stage button[data-variant="soft"] {
  background: transparent;
  box-shadow: none;
  color: color-mix(in oklab, var(--balsa-role-foreground) 72%, transparent);
}
.board-stage button[data-variant="soft"]:not(:disabled):hover {
  background: color-mix(in oklab, var(--balsa-role-foreground) 8%, transparent);
  color: var(--balsa-role-foreground);
}
.board-stage button[data-variant="soft"][aria-pressed="true"] {
  background: color-mix(in oklab, var(--balsa-role-foreground) 13%, transparent);
  color: var(--balsa-role-foreground);
}
.board-stage button svg { width: 1.06rem !important; height: 1.06rem !important; flex: none; stroke-width: 1.8; }
.board-stage button:not(:disabled):active { transform: scale(.94); }
.board-stage button:focus-visible { outline: 2px solid color-mix(in oklab, var(--balsa-role-foreground) 55%, transparent); outline-offset: 1px; }
.board-lock[aria-pressed="true"] { color: var(--balsa-role-foreground) !important; }

.board-style {
  top: calc(var(--board-gap) + 3.1rem);
  left: 50%;
  translate: -50% 0;
  padding-inline-start: .8rem;
  white-space: nowrap;
}
.board-style-label {
  margin-inline-end: .45rem;
  font-size: .72rem;
  font-weight: 600;
  letter-spacing: .02em;
  color: var(--balsa-role-secondary);
}
.board-swatches, .board-widths { display: flex; gap: .05rem; }
.board-style [data-balsa="button"] { width: 1.75rem; height: 1.75rem; }
.ink-sample {
  display: grid;
  place-items: center;
  width: 1rem;
  height: 1rem;
  border-radius: 50%;
  background: var(--ink);
  color: white;
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / .12);
  transition: outline-color 120ms;
  outline: 1.5px solid transparent;
  outline-offset: 2px;
}
.ink-sample svg { width: .7rem !important; height: .7rem !important; }
.ink-sample { position: relative; isolation: isolate; background: none !important; }
.ink-sample::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--ink);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / .12);
}
/* The dark canvas is drawn through Excalidraw's invert filter: show swatches as they will look. */
.board-stage:has(.excalidraw.theme--dark) .board-swatches button:not(:first-child) .ink-sample::before { filter: invert(93%) hue-rotate(180deg); }
.board-swatches button:not(:first-child) .ink-sample { color: #fff; }
.board-stage:has(.excalidraw.theme--dark) .board-swatches button:not(:first-child) .ink-sample { color: #111; }
.board-swatches button:first-child .ink-sample::before { background: var(--balsa-role-foreground); }
.board-swatches button:first-child .ink-sample { color: var(--balsa-role-background); }
.board-swatches button[data-variant="soft"]:is(:hover, [aria-pressed="true"]) { background: transparent; }
.board-swatches button:is(:hover, [aria-pressed="true"]) .ink-sample { outline-color: color-mix(in oklab, var(--balsa-role-foreground) 75%, transparent); }
.stroke-width span { width: 1.05rem; background: currentColor; border-radius: 1rem; }

.board-view {
  right: var(--board-gap);
  bottom: var(--board-gap);
}

/* Empty state: centered, quiet, never intercepts the canvas. */
.board-empty {
  position: absolute;
  z-index: 2;
  inset: 50% auto auto 50%;
  translate: -50% -50%;
  display: grid;
  justify-items: center;
  gap: .35rem;
  width: min(42rem, calc(100% - 1.5rem));
  text-align: center;
  pointer-events: none;
  user-select: none;
  color: var(--balsa-role-secondary);
}
.board-empty strong { font-size: 1.45rem; font-weight: 660; letter-spacing: -.02em; color: var(--balsa-role-foreground); }
.board-empty p { margin: 0; font-size: .88rem; }
.board-starters { display: grid; grid-template-columns: repeat(4, 9.5rem); gap: .7rem; margin-top: 1.3rem; pointer-events: auto; }
.board-starters button {
  display: grid; align-content: start; gap: .1rem; padding: .4rem .4rem .75rem; border: 1px solid var(--board-island-border); border-radius: 1.05rem;
  background: var(--board-island-bg); color: var(--balsa-role-foreground); font: inherit; text-align: start; cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease;
}
.board-starters button:hover { border-color: color-mix(in oklab, var(--balsa-role-foreground) 32%, transparent); background: color-mix(in oklab, var(--balsa-role-foreground) 11%, var(--balsa-role-background)); }
.board-stage .board-starters button svg { width: 100% !important; height: auto !important; margin-bottom: .55rem; border-radius: .7rem; background: color-mix(in oklab, var(--balsa-role-background) 80%, black); stroke-width: 1.4; }
.board-starters svg .line { stroke: color-mix(in oklab, var(--balsa-role-foreground) 34%, transparent); }
.board-starters svg .soft { fill: color-mix(in oklab, var(--balsa-role-foreground) 24%, transparent); }
.board-starters svg .ink { fill: var(--knote-red); }
.board-starters :is(b, small) { padding-inline: .45rem; }
.board-starters b { font-size: .84rem; font-weight: 570; letter-spacing: -.01em; }
.board-starters small { color: var(--balsa-role-secondary); font-size: .72rem; }

/* The name of a tool and its key, without the wait of the browser's own tooltip. */
@media (hover: hover) {
  .board-stage:not(:has(.excalidraw--mobile)) .board-dock { overflow: visible; }
  .board-stage [data-tip]::after {
    content: attr(data-tip) "  " attr(data-key); position: absolute; z-index: 5; top: calc(100% + .75rem); left: 50%; translate: -50% 0;
    padding: .32rem .55rem; border-radius: .5rem; background: var(--balsa-role-foreground); color: var(--balsa-role-background);
    font-size: .72rem; font-weight: 560; white-space: pre; opacity: 0; pointer-events: none; transition: opacity 90ms ease;
  }
  .board-view [data-tip]::after { top: auto; bottom: calc(100% + .75rem); }
  .board-view [data-tip]:last-child::after { left: auto; right: 0; translate: 0 0; }
  .board-stage [data-tip]:is(:hover, :focus-visible)::after { opacity: 1; transition-delay: 220ms; }
}
.board-stage .board-delete:not(:disabled):hover { background: color-mix(in oklab, var(--knote-red) 16%, transparent); color: var(--knote-red); }
@container board (max-width: 720px) { .board-starters { grid-template-columns: repeat(2, minmax(0, 9.5rem)); } }
.board-error {
  position: absolute;
  z-index: 4;
  left: 50%;
  bottom: 4.25rem;
  translate: -50% 0;
  width: min(32rem, calc(100% - 2rem));
  margin: 0;
  padding: .7rem .9rem;
  border: 1px solid color-mix(in oklab, var(--balsa-role-destructive) 45%, transparent);
  border-radius: .8rem;
  background: var(--balsa-role-surface);
  color: var(--balsa-role-foreground);
  font-size: .85rem;
}

.board-drop {
  position: absolute;
  inset: var(--board-gap);
  z-index: 5;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: .6rem;
  border: 2px dashed color-mix(in oklab, var(--balsa-role-foreground) 45%, transparent);
  border-radius: 1.1rem;
  background: color-mix(in oklab, var(--balsa-role-background) 72%, transparent);
  color: var(--balsa-role-foreground);
  font-size: .95rem;
  font-weight: 600;
  pointer-events: none;
}
.board-drop svg { width: 2.4rem; height: 2.4rem; }
.board-fade-enter-from, .board-fade-leave-to { opacity: 0; }

/* Dot grid follows the camera; spacing comes from the scene zoom. */
.knote-whiteboard.with-dots .excalidraw__canvas-wrapper::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 1;
  background-image: radial-gradient(circle at 50% 50%, color-mix(in srgb, var(--balsa-role-foreground) 21%, #000) 1px, transparent 1.3px);
  background-size: var(--dot-gap, 24px) var(--dot-gap, 24px);
  background-position: var(--dot-origin, 0 0);
  /* Only where the canvas is darker: the dots stay behind what is drawn. */
  mix-blend-mode: lighten;
}

/* Excalidraw: match KNote surfaces and keep only what the dock does not cover. */
/* Excalidraw theme tokens. Dialogs mount in a separate container under <body>,
   so it receives the same tokens as the editor. */
:is(.knote-whiteboard .excalidraw, .excalidraw.excalidraw-modal-container) {
  --board-island-bg: color-mix(in oklab, var(--balsa-role-foreground) 8%, var(--balsa-role-background));
  --board-island-border: color-mix(in oklab, var(--balsa-role-foreground) 13%, transparent);
  --board-island-shadow: 0 16px 38px -14px rgb(0 0 0 / .8);
  --island-bg-color: var(--board-island-bg);
  --color-surface-low: var(--balsa-role-background);
  --color-surface-mid: var(--balsa-role-surface);
  --color-on-surface: var(--balsa-role-foreground);
  --color-border-outline: var(--board-island-border);
  --default-border-color: var(--board-island-border);
  --ui-font: var(--balsa-font-body, system-ui, sans-serif);
  --font-family: var(--ui-font);
  --button-hover-bg: color-mix(in oklab, var(--balsa-role-foreground) 8%, transparent);
  --color-surface-primary-container: color-mix(in oklab, var(--balsa-role-foreground) 16%, var(--balsa-role-surface));
  --shadow-island: var(--board-island-shadow);
  --border-radius-lg: .95rem;
  --editor-container-padding: var(--board-gap);
}
.knote-whiteboard .excalidraw :is(.App-menu_top .shapes-section, .layer-ui__wrapper__top-right, .HintViewer, .help-icon, .mobile-misc-tools-container, .App-toolbar--mobile) {
  display: none !important;
}
.knote-whiteboard .excalidraw .App-menu_top .main-menu-trigger,
.knote-whiteboard .excalidraw :is(.zoom-actions, .undo-redo-buttons) {
  border: 1px solid var(--board-island-border) !important;
  border-radius: .95rem;
  background: var(--board-island-bg);
  box-shadow: var(--board-island-shadow);
}
.knote-whiteboard .excalidraw .App-menu_top .main-menu-trigger { width: 2.6rem; height: 2.6rem; }
.knote-whiteboard .excalidraw :is(.zoom-actions, .undo-redo-buttons) { overflow: hidden; padding: .15rem; }
.knote-whiteboard .excalidraw :is(.zoom-actions, .undo-redo-buttons) button {
  background: transparent;
  border-radius: .6rem;
  font-variant-numeric: tabular-nums;
}
.knote-whiteboard .excalidraw :is(.zoom-actions, .undo-redo-buttons) button:enabled:hover {
  background: color-mix(in oklab, var(--balsa-role-foreground) 8%, transparent);
}
/* One flat surface: Excalidraw nests a darker box inside each group. */
.knote-whiteboard .excalidraw :is(.zoom-actions, .undo-redo-buttons) { box-sizing: border-box; height: 2.9rem; align-items: center; padding: .3rem; }
.knote-whiteboard .excalidraw :is(.zoom-actions, .undo-redo-buttons) :not(button:enabled:hover) { border: 0 !important; background: transparent !important; box-shadow: none !important; }
.knote-whiteboard .excalidraw :is(.zoom-actions, .undo-redo-buttons) button { height: 2.1rem; min-width: 2.1rem; border-radius: .55rem !important; }
.knote-whiteboard .excalidraw .App-bottom-bar .Island {
  border: 1px solid var(--board-island-border);
  border-radius: .95rem;
  box-shadow: var(--board-island-shadow);
}
/* Pop-up menus, pickers and the style panel use KNote's elevated menu surface. */
:is(.knote-whiteboard .excalidraw, .excalidraw.excalidraw-modal-container) {
  --board-menu-bg: color-mix(in oklab, var(--balsa-role-foreground) 9%, var(--balsa-role-background));
  --board-menu-border: color-mix(in oklab, var(--balsa-role-foreground) 15%, transparent);
  --board-menu-shadow: 0 18px 55px -8px rgb(0 0 0 / .55), 0 2px 6px rgb(0 0 0 / .18);
  --board-hover: color-mix(in oklab, var(--balsa-role-foreground) 8%, transparent);
  --board-pressed: color-mix(in oklab, var(--balsa-role-foreground) 14%, transparent);
  --popup-bg-color: var(--board-menu-bg);
  --popup-secondary-bg-color: var(--board-menu-bg);
  --popup-text-color: var(--balsa-role-foreground);
  --popup-text-inverted-color: var(--balsa-role-background);
  --text-primary-color: var(--balsa-role-foreground);
  --color-primary: var(--balsa-role-foreground);
  --color-primary-darker: color-mix(in oklab, var(--balsa-role-foreground) 85%, var(--balsa-role-background));
  --color-primary-darkest: color-mix(in oklab, var(--balsa-role-foreground) 70%, var(--balsa-role-background));
  --color-primary-light: color-mix(in oklab, var(--balsa-role-foreground) 14%, transparent);
  --color-primary-hover: color-mix(in oklab, var(--balsa-role-foreground) 85%, var(--balsa-role-background));
  --color-slider-track: var(--balsa-role-foreground);
  --color-slider-thumb: var(--balsa-role-foreground);
  --button-bg: color-mix(in oklab, var(--balsa-role-foreground) 14%, transparent);
  --slider-thumb-size: 14px;
  --button-gray-1: var(--board-hover);
  --button-gray-2: var(--board-pressed);
  --button-gray-3: var(--board-menu-border);
  --input-bg-color: color-mix(in oklab, var(--balsa-role-foreground) 5%, transparent);
  --input-border-color: var(--board-menu-border);
  --input-hover-bg-color: var(--board-hover);
  --input-label-color: var(--balsa-role-secondary);
  --overlay-bg-color: rgb(0 0 0 / .45);
  --border-radius-md: .5rem;
  --color-brand-hover: color-mix(in oklab, var(--balsa-role-foreground) 85%, var(--balsa-role-background));
  --color-brand-active: color-mix(in oklab, var(--balsa-role-foreground) 72%, var(--balsa-role-background));
  --color-surface-lowest: var(--balsa-role-background);
  --color-surface-high: color-mix(in oklab, var(--balsa-role-foreground) 10%, var(--balsa-role-surface));
  --color-gray-20: var(--board-menu-border);
  --color-border-outline-variant: color-mix(in oklab, var(--balsa-role-foreground) 30%, transparent);
  --color-danger: var(--balsa-role-destructive);
  --color-gray-100: #fff;
  --dialog-border-color: var(--balsa-role-border);
  --modal-shadow: var(--board-menu-shadow);
  --sidebar-bg-color: var(--balsa-role-surface);
  --sidebar-border-color: var(--balsa-role-border);
  --sidebar-shadow: none;
}
.knote-whiteboard { position: relative; z-index: 1; }
.board-stage.has-popup :is(.board-dock, .board-style, .board-view, .board-empty),
.board-stage.has-menu :is(.board-style, .board-empty),
.board-stage.has-menu:has(.excalidraw--mobile) :is(.board-dock, .board-view) {
  z-index: 0;
  opacity: 0;
  pointer-events: none;
}
.knote-whiteboard .excalidraw :is(.context-menu, .dropdown-menu .dropdown-menu-container, .popover, .picker, .color-picker-content) {
  border: 1px solid var(--board-menu-border) !important;
  border-radius: .75rem !important;
  background: var(--board-menu-bg) !important;
  box-shadow: var(--board-menu-shadow) !important;
  color: var(--balsa-role-foreground);
  backdrop-filter: none;
}

/* Context menu */
.knote-whiteboard .excalidraw .context-menu {
  min-width: 15rem;
  max-width: min(22rem, calc(100vw - 1rem));
  padding: .25rem !important;
  font-size: .875rem;
}
.knote-whiteboard .excalidraw .context-menu-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.5rem;
  min-width: 0;
  min-height: 1.95rem;
  padding: .3rem .6rem .3rem .7rem;
  border-radius: .5rem;
  color: var(--balsa-role-foreground);
  font-size: .875rem;
  line-height: 1.25;
}
.knote-whiteboard .excalidraw .context-menu-item:is(:hover, :focus-visible) {
  background: var(--board-hover);
  color: var(--balsa-role-foreground);
}
.knote-whiteboard .excalidraw .context-menu-item__label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.knote-whiteboard .excalidraw .context-menu-item__shortcut {
  flex: none;
  padding: 0;
  border: 0;
  background: none;
  color: var(--balsa-role-secondary);
  font-size: .72rem;
  font-variant-numeric: tabular-nums;
  letter-spacing: .01em;
  opacity: 1;
}
.knote-whiteboard .excalidraw .context-menu-item__shortcut:empty { display: none; }
.knote-whiteboard .excalidraw .context-menu-item.dangerous,
.knote-whiteboard .excalidraw .context-menu-item.dangerous .context-menu-item__label { color: var(--balsa-role-destructive); }
.knote-whiteboard .excalidraw .context-menu-item.dangerous:hover {
  background: color-mix(in oklab, var(--balsa-role-destructive) 14%, transparent);
  color: var(--balsa-role-destructive);
}
.knote-whiteboard .excalidraw .context-menu-item-separator {
  height: 1px;
  margin: .25rem .4rem;
  border: 0;
  background: var(--balsa-role-border);
}

/* Main menu */
.knote-whiteboard .excalidraw .dropdown-menu { margin-top: .4rem; }
.knote-whiteboard .excalidraw .dropdown-menu .dropdown-menu-container {
  width: 18.5rem;
  padding: .25rem !important;
}
.knote-whiteboard .excalidraw :is(.dropdown-menu-item, .dropdown-menu-item-base) {
  height: 2.1rem;
  min-height: 2.1rem;
  padding: 0 .6rem;
  border-radius: .5rem;
  color: var(--balsa-role-foreground);
  font-size: .875rem;
  column-gap: .6rem;
}
.knote-whiteboard .excalidraw .dropdown-menu-item:is(:hover, .dropdown-menu-item--hovered, :focus-visible) { background: var(--board-hover); }
.knote-whiteboard .excalidraw .dropdown-menu-item--selected { background: var(--board-pressed); }
.knote-whiteboard .excalidraw .dropdown-menu-item__icon { width: 1rem; height: 1rem; color: color-mix(in oklab, var(--balsa-role-foreground) 72%, transparent); }
.knote-whiteboard .excalidraw .dropdown-menu-item__shortcut {
  color: var(--balsa-role-secondary);
  font-size: .72rem;
  opacity: 1;
}
.knote-whiteboard .excalidraw .dropdown-menu-container hr,
.knote-whiteboard .excalidraw .dropdown-menu-container [role="separator"] {
  height: 1px;
  margin: .25rem .4rem;
  border: 0;
  background: var(--balsa-role-border);
}
.knote-whiteboard .excalidraw :is(.dropdown-menu-item-bare, .dropdown-menu-item-custom) { padding: .4rem .6rem .5rem; }
.knote-whiteboard .excalidraw .dropdown-menu-item { height: auto; padding-block: .45rem; }
.knote-whiteboard .excalidraw .dropdown-menu-item__text { white-space: normal; line-height: 1.25; text-align: start; }
.knote-whiteboard .excalidraw .dropdown-menu-container > div:not([class]):has(> div:not([class])) { padding: .35rem .6rem .45rem; }
.knote-whiteboard .excalidraw .color-picker__top-picks { gap: .2rem; }
.knote-whiteboard .excalidraw .dropdown-menu-item-bare > div { font-size: .72rem; font-weight: 600; color: var(--balsa-role-secondary); }
.knote-whiteboard .excalidraw .dropdown-menu-group-title {
  margin: .4rem .6rem .25rem;
  font-size: .72rem;
  font-weight: 600;
  color: var(--balsa-role-secondary);
}

.knote-whiteboard .excalidraw :is(.color-picker__button, .color-picker-swatch, .picker-swatch) { border-radius: .45rem; }
/* Color picker popover */
.knote-whiteboard .excalidraw :is(.picker, .color-picker-content) { padding: .6rem !important; }
.knote-whiteboard .excalidraw :is(.color-picker-triangle, .color-picker-triangle-shadow) { display: none; }
.knote-whiteboard .excalidraw .color-picker__heading,
.knote-whiteboard .excalidraw .picker-content > :is(div, span):not([class]) { font-size: .72rem; color: var(--balsa-role-secondary); }
.knote-whiteboard .excalidraw :is(.color-picker-input, .color-input-container) {
  border-radius: .5rem;
  border-color: var(--board-menu-border);
  background: color-mix(in oklab, var(--balsa-role-foreground) 5%, transparent);
  color: var(--balsa-role-foreground);
}
.knote-whiteboard .excalidraw :is(.color-picker-keybinding, .picker-keybinding) { color: var(--balsa-role-secondary); }

/* Dialogs (help, export, clear canvas): they live in body > .excalidraw-modal-container. */
.excalidraw-modal-container { font-family: var(--ui-font); }
.excalidraw-modal-container .Modal__background { background: rgb(0 0 0 / .55); }
.excalidraw-modal-container .Modal__content {
  border: 1px solid var(--board-menu-border);
  border-radius: 1rem;
  background: var(--board-menu-bg);
  box-shadow: var(--board-menu-shadow);
  color: var(--balsa-role-foreground);
}
.excalidraw-modal-container :is(.Dialog__title, .Modal__content h2) {
  font-size: 1.05rem;
  font-weight: 650;
  letter-spacing: -.01em;
}
.excalidraw-modal-container .Dialog__title { padding-bottom: .9rem; margin-bottom: 1.1rem; border-color: var(--balsa-role-border); }
.excalidraw-modal-container .Modal__close { border-radius: .5rem; color: var(--balsa-role-secondary); }
.excalidraw-modal-container .Modal__close:hover { background: var(--board-hover); color: var(--balsa-role-foreground); }
.excalidraw-modal-container :is(button, input, select, textarea) { font-family: inherit; }

/* Shared buttons: white primary, quiet secondary, solid red for destructive. */
.excalidraw-modal-container .Dialog__action-button {
  height: 2.5rem;
  padding: 0 1.1rem;
  border-radius: .6rem;
  border-color: var(--board-menu-border);
  font-size: .85rem;
  font-weight: 600;
  letter-spacing: 0;
  transition: background-color 120ms ease, transform 160ms cubic-bezier(.34, 1.36, .5, 1);
}
.excalidraw-modal-container .Dialog__action-button:hover { background-color: var(--board-hover); }
.excalidraw-modal-container .Dialog__action-button:active { transform: scale(.96); }
.excalidraw-modal-container .Dialog__action-button--danger {
  background: color-mix(in oklab, var(--balsa-role-destructive) 16%, transparent);
  border-color: color-mix(in oklab, var(--balsa-role-destructive) 40%, transparent);
  color: var(--balsa-role-destructive);
}
.excalidraw-modal-container .Dialog__action-button--danger:hover {
  background: color-mix(in oklab, var(--balsa-role-destructive) 26%, transparent);
}
.excalidraw-modal-container .Dialog__action-button--primary {
  background: var(--balsa-role-foreground);
  border-color: var(--balsa-role-foreground);
  color: var(--balsa-role-background);
}
.excalidraw-modal-container .confirm-dialog .Dialog__content { padding: 0; }
.excalidraw-modal-container .confirm-dialog p { margin: 0 0 1.25rem; color: var(--balsa-role-secondary); font-size: .9rem; line-height: 1.5; }
.excalidraw-modal-container .confirm-dialog-buttons { margin-top: .25rem; gap: .5rem; }
.excalidraw-modal-container .ExcButton {
  height: 2.5rem;
  border-radius: .6rem;
  font-size: .82rem;
  font-weight: 600;
  transition: background-color 120ms ease, transform 160ms cubic-bezier(.34, 1.36, .5, 1);
}
.excalidraw-modal-container .ExcButton:active { transform: scale(.96); }

/* Export dialog */
.excalidraw-modal-container .ImageExportModal__preview__canvas {
  border-radius: .75rem;
  border: 1px solid var(--board-menu-border);
}
.excalidraw-modal-container .ImageExportModal__settings h3 { font-size: 1.05rem; font-weight: 650; }
.excalidraw-modal-container .ImageExportModal__settings__setting__label { font-size: .9rem; }
.excalidraw-modal-container .Switch { border-radius: 99px; }
.excalidraw-modal-container .Switch.toggled input:checked + * ,
.excalidraw-modal-container .Switch.toggled::after { background: var(--balsa-role-background); }
.excalidraw-modal-container .RadioGroup { border-radius: .6rem; padding: .15rem; }
.excalidraw-modal-container .RadioGroup__choice { border-radius: .45rem; font-weight: 600; }

/* Help: no external Excalidraw links, neutral key caps. */
.excalidraw-modal-container .HelpDialog__header { display: none; }
.excalidraw-modal-container .HelpDialog h3 { margin: 1.25rem 0 .9rem; font-size: .95rem; font-weight: 650; }
.excalidraw-modal-container .HelpDialog h3:first-of-type { margin-top: 0; }
.excalidraw-modal-container .HelpDialog__islands-container { margin-top: 0; }
.excalidraw-modal-container .HelpDialog__island { border: 0; }
.excalidraw-modal-container .HelpDialog__island-content {
  border: 1px solid var(--board-menu-border);
  border-radius: .75rem;
  overflow: hidden;
}
.excalidraw-modal-container .HelpDialog__island h4,
.excalidraw-modal-container .HelpDialog__island-title { font-size: .8rem; font-weight: 650; color: var(--balsa-role-secondary); }
.excalidraw-modal-container .HelpDialog__shortcut {
  border-color: var(--balsa-role-border);
  font-size: .84rem;
}
.excalidraw-modal-container .HelpDialog__key {
  min-width: 1.4rem;
  justify-content: center;
  padding: .35rem .45rem;
  border: 1px solid var(--board-menu-border);
  border-bottom-width: 2px;
  border-radius: .35rem;
  background: color-mix(in oklab, var(--balsa-role-foreground) 7%, transparent);
  color: var(--balsa-role-foreground);
  font-size: .68rem;
  font-weight: 600;
}

/* ---------- Menus: one family ----------
   Same surface, same rows and the same way of opening: out of the corner of their button. */
.knote-whiteboard .excalidraw :is(.context-menu, .dropdown-menu .dropdown-menu-container, .popover, .picker, .color-picker-content) {
  border: 1px solid var(--board-menu-border) !important;
  border-radius: 1rem !important;
  background: var(--board-menu-bg) !important;
  box-shadow: 0 24px 60px -18px rgb(0 0 0 / .85) !important;
  scrollbar-width: none;
}
.knote-whiteboard .excalidraw .dropdown-menu .dropdown-menu-container { width: 19rem; padding: .45rem !important; }
.knote-whiteboard .excalidraw .dropdown-menu-group-title { margin: .4rem .55rem .35rem; font-size: .72rem; font-weight: 560; }
.knote-whiteboard .excalidraw .dropdown-menu-item { height: 2.6rem; min-height: 2.6rem; padding: 0 .65rem 0 .4rem; border-radius: .7rem; column-gap: .7rem; font-weight: 500; }
.knote-whiteboard .excalidraw .dropdown-menu-item__icon {
  display: grid; width: 1.85rem; height: 1.85rem; flex: none; place-items: center; border-radius: .55rem;
  background: color-mix(in oklab, var(--balsa-role-foreground) 8%, transparent); color: var(--balsa-role-foreground);
}
.knote-whiteboard .excalidraw .dropdown-menu-item__icon svg { width: 1.05rem; height: 1.05rem; }
.knote-whiteboard .excalidraw .dropdown-menu-item__text { white-space: nowrap; }
.knote-whiteboard .excalidraw :is(.dropdown-menu-item__shortcut, .context-menu-item__shortcut):not(:empty) {
  padding: .16rem .38rem; border-radius: .38rem; background: color-mix(in oklab, var(--balsa-role-foreground) 7%, transparent); font-size: .66rem; font-weight: 520;
}
.knote-whiteboard .excalidraw .dropdown-menu-container [data-testid="clear-canvas-button"] { color: var(--knote-red); }
.knote-whiteboard .excalidraw [data-testid="clear-canvas-button"] .dropdown-menu-item__icon { background: color-mix(in oklab, var(--knote-red) 15%, transparent); color: var(--knote-red); }
/* Excalidraw's own wording takes two lines. */
.knote-whiteboard .excalidraw [data-testid="clear-canvas-button"] .dropdown-menu-item__text { gap: 0; font-size: 0; }
.knote-whiteboard .excalidraw [data-testid="clear-canvas-button"] .dropdown-menu-item__text::after { content: "Vaciar la pizarra"; font-size: .875rem; font-weight: 500; }
.knote-whiteboard .excalidraw .dropdown-menu-container :is(hr, [role="separator"]),
.knote-whiteboard .excalidraw .dropdown-menu-container > div[style*="height: 1px"] { margin: .45rem .55rem !important; }
.knote-whiteboard .excalidraw .dropdown-menu .color-picker__button { width: 1.6rem; height: 1.6rem; border-radius: 50%; box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--balsa-role-foreground) 28%, transparent); }
.knote-whiteboard .excalidraw .dropdown-menu .color-picker__button-outline { border-radius: 50%; }

/* Right-click menu: its wrapper is a popover too, and one frame is enough. */
.knote-whiteboard .excalidraw .popover:has(> .context-menu) { padding: 0 0 .6rem; border: 0 !important; background: none !important; box-shadow: none !important; }
.knote-whiteboard .excalidraw .context-menu { padding: .4rem !important; }
.knote-whiteboard .excalidraw .context-menu-item { min-height: 2.15rem; padding: .3rem .5rem .3rem .7rem; border-radius: .65rem; font-weight: 480; }
.knote-whiteboard .excalidraw .context-menu-item-separator { margin: .35rem .55rem; }

/* Search sidebar */
.knote-whiteboard .excalidraw .sidebar { border-right: 1px solid var(--balsa-role-border); animation: board-panel-in 220ms cubic-bezier(.2, .8, .2, 1); }
.knote-whiteboard .excalidraw .sidebar__header { padding: .7rem .75rem; }
.knote-whiteboard .excalidraw :is(.sidebar-tab-trigger, .sidebar__header__buttons button) { border-radius: .55rem; }
.knote-whiteboard .excalidraw .layer-ui__search-header { padding: .75rem; }
.knote-whiteboard .excalidraw .layer-ui__search-header .ExcTextField__input {
  height: 2.5rem;
  border-radius: .6rem;
  background: color-mix(in oklab, var(--balsa-role-foreground) 5%, transparent);
  border-color: var(--board-menu-border);
}
.knote-whiteboard .excalidraw .layer-ui__search-header .ExcTextField__input:focus-within { border-color: color-mix(in oklab, var(--balsa-role-foreground) 45%, transparent); }
.knote-whiteboard .excalidraw .layer-ui__search-header .ExcTextField__input input {
  border: 0 !important;
  outline: 0 !important;
  box-shadow: none !important;
  background: transparent;
  color: var(--balsa-role-foreground);
  font-size: .88rem;
}
.knote-whiteboard .excalidraw .layer-ui__search-count { font-size: .78rem; color: var(--balsa-role-secondary); }
.knote-whiteboard .excalidraw .layer-ui__result-item { border-radius: .5rem; font-size: .85rem; }
.knote-whiteboard .excalidraw .layer-ui__result-item:hover { background: var(--board-hover); }

/* Focus mode hides the workspace navigation, leaving only the board. */
.knote-shell:has(.board-actions.is-focused) :is(.knote-sidebar, .knote-edge-trigger, .knote-sidebar-show, .knote-mobile-nav) {
  display: none !important;
}
.knote-shell[data-sidebar] .knote-main:has(.board-actions.is-focused) { margin-left: 0; }
.board-actions { display: flex; align-items: center; }
.knote-topbar:has(.board-actions) { gap: .35rem; }
.board-actions [data-balsa="button"] {
  width: 2rem;
  height: 2rem;
  padding: 0 !important;
  background: transparent;
  box-shadow: none;
  color: var(--balsa-role-foreground);
}
.board-actions svg { width: 1.05rem; height: 1.05rem; }
.board-actions [data-balsa="button"]:is(:hover, [aria-pressed="true"]) {
  background: color-mix(in oklab, var(--balsa-role-foreground) 10%, transparent);
}

@container board (max-width: 900px) {
  .board-dock-group:nth-of-type(4), .board-divider:has(+ .board-dock-group:nth-of-type(4)) { display: none; }
}
/* Phones: what is used while drawing is by the thumb, in one row; the menu, undo and the view are out of the way above.
   Excalidraw switches to its touch layout on phones in both orientations; follow its decision instead of the width. */
.board-stage:has(.excalidraw--mobile) { --board-gap: .5rem; --board-edge: calc(var(--board-gap) + env(safe-area-inset-bottom)); --board-dock-height: 3.2rem; }
.board-stage:has(.excalidraw--mobile) .board-dock {
  box-sizing: border-box; top: auto; bottom: var(--board-edge); width: calc(100% - 2 * var(--board-gap)); max-width: 32rem; height: var(--board-dock-height); gap: 0; padding: .25rem; border-radius: 1rem;
}
.board-stage:has(.excalidraw--mobile) .board-dock-group { display: contents; }
.board-stage:has(.excalidraw--mobile) .board-dock [data-balsa="button"] { flex: 1 1 0; width: auto; min-width: 0; height: 100%; border-radius: .75rem; }
.board-stage:has(.excalidraw--mobile) .board-dock button svg { width: 1.2rem !important; height: 1.2rem !important; }
.board-stage:has(.excalidraw--mobile) .board-dock :is(.board-divider, .board-lock, .board-dock-group:nth-of-type(4), [aria-keyshortcuts="H"], [aria-keyshortcuts="D"], [aria-keyshortcuts="L"], [aria-keyshortcuts="F"], [aria-keyshortcuts="K"]) { display: none; }
.board-stage:has(.excalidraw--mobile) .board-style {
  box-sizing: border-box; top: auto; bottom: calc(var(--board-edge) + var(--board-dock-height) + .4rem); max-width: calc(100% - 2 * var(--board-gap)); padding: .2rem .3rem; border-radius: 1rem;
}
.board-stage:has(.excalidraw--mobile) .board-style :is(.board-style-label, .board-widths, .board-divider:has(+ .board-widths)) { display: none; }
.board-stage:has(.excalidraw--mobile) .board-style :is([data-balsa="button"], #board-colors-trigger) { width: 2.4rem; height: 2.6rem; }
/* With something chosen, copying and deleting need the place; the other colours are in the wheel beside them. */
.board-stage:has(.excalidraw--mobile) .board-style:has(.board-delete) .board-swatches > :nth-child(n + 5) { display: none; }
.board-stage:has(.excalidraw--mobile) .board-empty { inset-block-start: 46%; }

.board-stage:has(.excalidraw--mobile) .board-view { box-sizing: border-box; top: var(--board-gap); bottom: auto; height: 2.9rem; padding: .2rem; }
.board-stage:has(.excalidraw--mobile) .board-view [data-balsa="button"] { width: 2.5rem; height: 2.4rem; }
.knote-whiteboard .excalidraw--mobile .App-bottom-bar { inset: var(--board-gap) auto auto var(--board-gap) !important; width: auto; margin: 0 !important; padding: 0 !important; }
.knote-whiteboard .excalidraw--mobile .App-bottom-bar .Island { box-sizing: border-box; width: auto !important; height: 2.9rem; padding: 0 !important; border-radius: .8rem; background: var(--board-island-bg); }
.knote-whiteboard .excalidraw--mobile .App-bottom-bar :is(.App-toolbar, .App-toolbar-content) { width: auto; height: 100%; padding: 0; }
.knote-whiteboard .excalidraw--mobile .App-bottom-bar .App-toolbar-content { position: relative; display: flex; align-items: center; gap: .1rem; padding: 0 .2rem; }
/* Changing, copying and deleting are in the bar of what is selected. */
.knote-whiteboard .excalidraw--mobile .App-toolbar-content > .ToolIcon_type_button { display: none; }
.knote-whiteboard .excalidraw--mobile .App-toolbar-content > div:not(.dropdown-menu) { display: flex; gap: .1rem; }
.knote-whiteboard .excalidraw--mobile .App-toolbar-content :is(.main-menu-trigger, .ToolIcon_type_button, .ToolIcon__icon) { width: 2.5rem; height: 2.4rem; border: 0 !important; border-radius: .6rem; background: transparent; box-shadow: none; }
.knote-whiteboard .excalidraw--mobile .App-toolbar-content .dropdown-menu--mobile { top: calc(100% + .4rem); right: auto; bottom: auto; left: 0; width: 17rem; }
.knote-whiteboard .excalidraw--mobile .App-toolbar-content .dropdown-menu--mobile .dropdown-menu-container { width: 100%; max-height: calc(100dvh - 9rem); overflow-y: auto; }
/* The pages are already behind three lines right above; the board's own menu needs another mark. */
.knote-whiteboard .excalidraw--mobile .App-toolbar-content .main-menu-trigger { display: grid; place-items: center; }
.knote-whiteboard .excalidraw--mobile .App-toolbar-content .main-menu-trigger svg { display: none; }
.knote-whiteboard .excalidraw--mobile .App-toolbar-content .main-menu-trigger::before { width: .24rem; height: .24rem; border-radius: 50%; background: currentColor; box-shadow: 0 -.38rem currentColor, 0 .38rem currentColor; content: ""; }
.knote-whiteboard .excalidraw--mobile .scroll-back-to-content { top: 3.6rem; bottom: auto; }
@container board (max-width: 480px) {
  .knote-whiteboard-title { gap: 0; }
  .board-actions:not(.is-focused) { display: none; }
  .knote-whiteboard-title input.knote-title-field { font-size: .88rem !important; }
}
@media (pointer: coarse) {
  .board-dock { scrollbar-width: none; }
}

/* Selection frame and handles on the canvas: neutral instead of Excalidraw violet.
   Plain colors because the canvas reads this value directly. The dark theme inverts
   the canvas with a filter, so a near-black value is drawn as white there. */
.knote-whiteboard .excalidraw { --color-selection: #27272a; }
.knote-whiteboard .excalidraw.theme--dark { --color-selection: #0a0a0b; }

/* Excalidraw's own options panel does the work, but KNote's is the one to look at. */
.knote-whiteboard .excalidraw :is(.App-menu__left, .App-mobile-menu:has(.panelColumn)) { display: none !important; }
.knote-whiteboard.is-picking .excalidraw .popover, .knote-whiteboard.is-picking .excalidraw [data-radix-popper-content-wrapper] { visibility: hidden; }

/* One height for everything that floats at the same level. */
.board-stage:not(:has(.excalidraw--mobile)) :is(.board-dock, .board-view) { box-sizing: border-box; height: 2.7rem; }
.knote-whiteboard .excalidraw:not(.excalidraw--mobile) .App-menu_top .main-menu-trigger { width: 2.7rem; height: 2.7rem; }
.knote-whiteboard .excalidraw:not(.excalidraw--mobile) :is(.zoom-actions, .undo-redo-buttons) { height: 2.7rem; }
.board-stage .main-menu-trigger svg { width: 1.15rem; height: 1.15rem; }

/* Nothing in the way of the hand while it draws or drags. */
.board-stage.is-handling .board-style { opacity: 0; pointer-events: none; }
.board-stage.is-handling :is(.board-dock, .board-view, .App-menu, .layer-ui__wrapper__footer) { pointer-events: none; }

/* The search panel takes its place on the right and the bars centre on what is left. */
.board-stage.has-sidebar:not(:has(.excalidraw--mobile)) :is(.board-dock, .board-style, .board-empty) { left: calc(50% - 9.5rem); }
.board-stage.has-sidebar:not(:has(.excalidraw--mobile)) .board-view { right: calc(19rem + var(--board-gap)); }
.knote-whiteboard .excalidraw .sidebar { box-shadow: none; background: var(--balsa-role-background); }
.knote-whiteboard .excalidraw .sidebar .sidebar-triggers, .knote-whiteboard .excalidraw .sidebar .sidebar-tab-triggers-container { visibility: hidden; }

/* The dock makes room for the options, or they go under it where there is no room to make. */
@container board (min-width: 900px) and (max-width: 1220px) { .board-stage.has-panel .board-dock { left: calc(50% - 7.9rem); } }
@container board (max-width: 899px) {
  .board-stage:not(:has(.excalidraw--mobile)) .board-inspector { top: calc(var(--board-gap) + 3.1rem); max-height: calc(100% - 2 * var(--board-gap) - 6.4rem); }
}

.knote-whiteboard .excalidraw .sidebar__header { position: relative; }
.knote-whiteboard .excalidraw .sidebar__header::before { content: "Buscar en la pizarra"; position: absolute; left: 1rem; font-size: .84rem; font-weight: 600; }

/* The menus follow the same measures. */
.knote-whiteboard .excalidraw .dropdown-menu .dropdown-menu-container { width: 16.5rem; padding: .35rem !important; }
.knote-whiteboard .excalidraw .dropdown-menu-item { height: 2.15rem; min-height: 2.15rem; padding: 0 .5rem; border-radius: .55rem; column-gap: .6rem; font-size: .82rem; }
.knote-whiteboard .excalidraw .dropdown-menu-item__icon, .knote-whiteboard .excalidraw [data-testid="clear-canvas-button"] .dropdown-menu-item__icon { width: 1.15rem; height: 1.15rem; background: none; }
.knote-whiteboard .excalidraw [data-testid="clear-canvas-button"] .dropdown-menu-item__text::after { font-size: .82rem; }
.knote-whiteboard .excalidraw .dropdown-menu .color-picker__button { width: 1.3rem; height: 1.3rem; }

/* Way back when the drawing is out of sight. */
.knote-whiteboard .excalidraw .scroll-back-to-content {
  bottom: var(--board-gap); height: 2.7rem; padding: 0 1.1rem; border: 1px solid var(--board-island-border); border-radius: .95rem; background: var(--board-island-bg);
  box-shadow: var(--board-island-shadow); color: var(--balsa-role-foreground); font-size: .84rem; font-weight: 560; cursor: pointer;
}
.knote-whiteboard .excalidraw .scroll-back-to-content:hover { border-color: color-mix(in oklab, var(--balsa-role-foreground) 32%, transparent); background: color-mix(in oklab, var(--balsa-role-foreground) 13%, var(--balsa-role-background)); }

/* Right-click menu: always whole on screen, with names that fit. */
.knote-main:has(> .knote-canvas--whiteboard), .knote-canvas--whiteboard, .knote-whiteboard, .knote-whiteboard > .excalidraw { overflow: clip !important; }
.knote-whiteboard .excalidraw .context-menu { width: 15rem; min-width: 0; max-height: calc(100dvh - var(--knote-topbar-height, 3rem) - 1.5rem); overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: thin; }
.knote-whiteboard .excalidraw .context-menu-item { min-height: 1.75rem; padding-block: .1rem; border-radius: .5rem; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu-item-separator { margin-block: .28rem; }
/* Excalidraw's names are long, and some say the opposite of what the panel says. */
.knote-whiteboard .excalidraw .context-menu li:is([data-testid="wrapSelectionInFrame"], [data-testid="copyAsPng"], [data-testid="copyAsSvg"], [data-testid="copyText"], [data-testid="group"], [data-testid="ungroup"], [data-testid="unbindText"], [data-testid="sendBackward"], [data-testid="bringForward"], [data-testid="sendToBack"], [data-testid="bringToFront"], [data-testid="flipHorizontal"], [data-testid="flipVertical"], [data-testid="deleteSelectedElements"], [data-testid="gridMode"], [data-testid="zenMode"], [data-testid="objectsSnapMode"], [data-testid="stats"], [data-testid="selectAll"]) .context-menu-item__label { font-size: 0; }
.knote-whiteboard .excalidraw .context-menu [data-testid="wrapSelectionInFrame"] .context-menu-item__label::after { content: "Meter en un marco"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="copyAsPng"] .context-menu-item__label::after { content: "Copiar como PNG"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="copyAsSvg"] .context-menu-item__label::after { content: "Copiar como SVG"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="copyText"] .context-menu-item__label::after { content: "Copiar como texto"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="group"] .context-menu-item__label::after { content: "Agrupar"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="ungroup"] .context-menu-item__label::after { content: "Separar"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="unbindText"] .context-menu-item__label::after { content: "Soltar el texto"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="sendBackward"] .context-menu-item__label::after { content: "Bajar una capa"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="bringForward"] .context-menu-item__label::after { content: "Subir una capa"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="sendToBack"] .context-menu-item__label::after { content: "Enviar al fondo"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="bringToFront"] .context-menu-item__label::after { content: "Traer al frente"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="flipHorizontal"] .context-menu-item__label::after { content: "Voltear en horizontal"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="flipVertical"] .context-menu-item__label::after { content: "Voltear en vertical"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="deleteSelectedElements"] .context-menu-item__label::after { content: "Eliminar"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="gridMode"] .context-menu-item__label::after { content: "Cuadrícula con ajuste"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="zenMode"] .context-menu-item__label::after { content: "Modo sin distracciones"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="objectsSnapMode"] .context-menu-item__label::after { content: "Alinear con otros objetos"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="stats"] .context-menu-item__label::after { content: "Medidas y detalles"; font-size: .8rem; }
.knote-whiteboard .excalidraw .context-menu [data-testid="selectAll"] .context-menu-item__label::after { content: "Seleccionar todo"; font-size: .8rem; }

.excalidraw.excalidraw-modal-container .ExportDialog--json .ExportDialog-cards .ProjectName { display: grid; grid-template-columns: minmax(0, 1fr); width: 100%; gap: .35rem; margin: 1rem 0; text-align: start; }
.excalidraw.excalidraw-modal-container .ExportDialog--json .ExportDialog-cards .ProjectName .TextInput { box-sizing: border-box; justify-self: stretch; width: 100%; max-width: none; margin: 0; text-align: start; }
/* Save and export windows in black and white, without Excalidraw's lime. */
.excalidraw-modal-container .ExportDialog-cards { display: block; }
.excalidraw.excalidraw-modal-container .Card { --card-color: var(--balsa-role-foreground) !important; --card-color-darker: var(--color-primary-darker) !important; --card-color-darkest: var(--color-primary-darkest) !important; max-width: none; margin: 0; padding: 0; }
.excalidraw-modal-container:has(.ExportDialog--json) .Modal__content { max-width: 25rem; margin-inline: auto; }
.excalidraw.excalidraw-modal-container .Card .Card-icon { display: grid; place-items: center; margin-inline: auto; width: 3rem; height: 3rem; padding: 0; border-radius: 1rem; background: color-mix(in oklab, var(--balsa-role-foreground) 9%, transparent) !important; color: var(--balsa-role-foreground); }
.excalidraw.excalidraw-modal-container .Card .Card-icon svg { width: 1.35rem; height: 1.35rem; margin: 0; }
.excalidraw.excalidraw-modal-container .Card h2 { margin: .9rem 0 .3rem; font-size: 1rem; }
.excalidraw.excalidraw-modal-container .Card .Card-details { min-height: 0; padding: 0; color: var(--balsa-role-secondary); font-size: .85rem; line-height: 1.5; }
.excalidraw.excalidraw-modal-container .Card .Card-button.ToolIcon_type_button { display: flex; justify-content: center; width: 100%; height: 2.6rem; border-radius: .7rem; background: var(--balsa-role-foreground) !important; }
.excalidraw.excalidraw-modal-container .Card .Card-button.ToolIcon_type_button .ToolIcon__label { width: auto; padding: 0; text-align: center; color: var(--balsa-role-background); font-size: .85rem; font-weight: 600; }
.excalidraw-modal-container :is(.ProjectName .TextInput, .ImageExportModal__preview__filename input, .TextInput) { height: 2.5rem; border: 1px solid var(--board-menu-border); border-radius: .65rem; background: var(--input-bg-color); color: var(--balsa-role-foreground); }
.excalidraw-modal-container .Modal__content { border-radius: 1.2rem; }
.excalidraw-modal-container .Island { background: transparent; box-shadow: none; }
.excalidraw-modal-container .ImageExportModal__settings__buttons { display: grid; grid-template-columns: 1fr 1fr; gap: .5rem; }
.excalidraw-modal-container .ImageExportModal__settings__buttons > :last-child { grid-column: 1 / -1; }
.excalidraw-modal-container .ImageExportModal__settings__buttons > :not(:first-child) { --back-color: color-mix(in oklab, var(--balsa-role-foreground) 9%, transparent); --text-color: var(--balsa-role-foreground); --border-color: transparent; }
.excalidraw-modal-container :is(button, input):focus-visible { outline: 2px solid color-mix(in oklab, var(--balsa-role-foreground) 55%, transparent) !important; outline-offset: 2px; box-shadow: none !important; }
.excalidraw-modal-container .confirm-dialog .Dialog__action-button--danger { border-color: transparent; background: var(--knote-red-fill); color: #fff; }
.excalidraw-modal-container .confirm-dialog p { font-size: 0; }
.excalidraw-modal-container .confirm-dialog p::after { content: "Se quitará todo lo que hay dibujado. ¿Quieres continuar?"; font-size: .9rem; }

/* What is selected reads as selected, not as one more white line of the drawing. */
.knote-whiteboard .excalidraw { --color-selection: #ff2d3f !important; }
.knote-whiteboard .excalidraw.theme--dark .excalidraw__canvas.interactive { filter: none; }

/* ---------- Motion ---------- */
.board-stage {
  --ease-out: cubic-bezier(.2, .8, .2, 1);
  --ease-spring: cubic-bezier(.34, 1.36, .5, 1);
}
@keyframes board-drop-in { from { opacity: 0; transform: translateY(-10px) scale(.97); } }
@keyframes board-rise-in { from { opacity: 0; transform: translateY(10px) scale(.97); } }
@keyframes board-fade-up { from { opacity: 0; transform: translateY(8px); } }
/* No change of size: Excalidraw measures its menus as they open to keep them on screen. */
@keyframes board-menu-in { from { opacity: 0; transform: translateY(-6px); } }
@keyframes board-panel-in { from { opacity: 0; transform: translateX(-10px); } }
@keyframes board-icon-pop { 0% { transform: scale(.78); } 60% { transform: scale(1.12); } 100% { transform: scale(1); } }
@keyframes board-check-in { from { opacity: 0; transform: scale(.4) rotate(-25deg); } }
@keyframes board-fade { from { opacity: 0; } }

/* Floating chrome arrives once, from the edge it is anchored to. */
.board-dock { animation: board-drop-in 420ms var(--ease-out) backwards; }
.board-view { animation: board-rise-in 420ms 90ms var(--ease-out) backwards; }
.knote-whiteboard .excalidraw .App-menu_top .main-menu-trigger { animation: board-drop-in 420ms 60ms var(--ease-out) backwards; }
.knote-whiteboard .excalidraw :is(.zoom-actions, .undo-redo-buttons) { animation: board-rise-in 420ms 140ms var(--ease-out) backwards; }
.knote-whiteboard .excalidraw .excalidraw__canvas-wrapper { animation: board-fade 500ms ease backwards; }

/* The active tool highlight glides between buttons with a little spring. */
.board-dock { isolation: isolate; }
.board-dock-indicator {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 0;
  border-radius: .65rem;
  background: var(--knote-red-fill);
  box-shadow: 0 6px 18px -6px color-mix(in oklab, var(--knote-red) 60%, transparent);
  pointer-events: none;
  transition: opacity 160ms ease;
}
.board-dock.is-ready .board-dock-indicator {
  transition: transform 340ms var(--ease-spring), width 340ms var(--ease-spring), height 340ms var(--ease-spring), opacity 160ms ease;
}
.board-dock-indicator.is-hidden { opacity: 0; }
.board-dock [data-tool] { z-index: 1; }
.board-dock button[data-tool][aria-pressed="true"],
.board-dock button[data-tool][aria-pressed="true"]:not(:disabled):hover {
  background: transparent !important;
  color: #fff !important;
}
.board-dock button[aria-pressed="true"] svg { animation: board-icon-pop 360ms var(--ease-spring); }
.board-stage button svg { transition: transform 160ms var(--ease-spring); }
.board-lock[aria-pressed="true"] svg { animation: board-icon-pop 360ms var(--ease-spring); }

/* Style bar: swatches respond like physical chips. */
.board-pop-enter-active { transition: opacity 180ms ease, transform 260ms var(--ease-spring); }
.board-pop-leave-active { transition: opacity 120ms ease, transform 140ms ease-in; }
.board-pop-enter-from, .board-pop-leave-to { opacity: 0; transform: translateY(-6px) scale(.97); }
.ink-sample { transition: outline-color 140ms ease, transform 200ms var(--ease-spring); }
.board-swatches button:not([aria-pressed="true"]):hover .ink-sample { transform: scale(1.14); }
.board-swatches button:active .ink-sample { transform: scale(.9); }
.ink-sample svg { animation: board-check-in 260ms var(--ease-spring); }
.stroke-width span { transition: width 200ms var(--ease-spring); }
.stroke-width:hover span { width: 1.25rem; }

/* Empty state: staggered entrance and a slow, calm float on the icon. */
.board-empty > * { animation: board-fade-up 520ms var(--ease-out) backwards; }
.board-empty > :nth-child(2) { animation-delay: 60ms; }
.board-empty > :nth-child(3) { animation-delay: 110ms; }
.board-empty > :nth-child(4) { animation-delay: 160ms; }
.board-empty > :nth-child(5) { animation-delay: 210ms; }
.board-fade-enter-active, .board-fade-leave-active { transition: opacity 220ms ease; }

/* Excalidraw pop-ups open from their anchor instead of appearing abruptly. */
.knote-whiteboard .excalidraw .context-menu { transform-origin: top left; animation: board-menu-in 260ms var(--ease-out); }
.knote-whiteboard .excalidraw .dropdown-menu .dropdown-menu-container { transform-origin: top left; animation: board-menu-in 260ms var(--ease-out); }
.knote-whiteboard .excalidraw :is(.popover, .picker, .color-picker-content) { animation: board-menu-in 260ms var(--ease-out); }
/* Excalidraw starts dialogs at opacity 0, so these keyframes must end visible. */
@keyframes board-dialog-in { from { opacity: 0; transform: translateY(-6px) scale(.97); } to { opacity: 1; transform: none; } }
@keyframes board-backdrop-in { from { opacity: 0; } to { opacity: 1; } }
.excalidraw-modal-container .Modal__background { animation: board-backdrop-in 200ms ease forwards; }
.excalidraw-modal-container .Modal__content { animation: board-dialog-in 260ms cubic-bezier(.34, 1.36, .5, 1) forwards; }
.knote-whiteboard .excalidraw :is(.context-menu-item, .dropdown-menu-item) { transition: background-color 110ms ease, color 110ms ease; }
.knote-whiteboard .excalidraw :is(.color-picker__button, .color-picker-swatch, .picker-swatch) { transition: transform 180ms var(--ease-spring), box-shadow 140ms ease; }
.knote-whiteboard .excalidraw :is(.color-picker__button, .color-picker-swatch, .picker-swatch):hover { transform: scale(1.12); }
.knote-whiteboard .excalidraw :is(.zoom-actions, .undo-redo-buttons) button { transition: background-color 120ms ease, transform 160ms var(--ease-spring); }
.knote-whiteboard .excalidraw :is(.zoom-actions, .undo-redo-buttons) button:enabled:active { transform: scale(.9); }

/* Floating bars step aside smoothly while a menu is open. */
:is(.board-dock, .board-style, .board-view) { transition: opacity 160ms ease, translate 200ms var(--ease-out), left 260ms var(--ease-out); }
.board-stage.has-popup .board-dock { translate: -50% -6px; }

@media (prefers-reduced-motion: reduce) {
  .board-stage *, .board-stage *::before, .board-stage *::after {
    animation: none !important;
    transition-duration: 1ms !important;
  }
}
</style>
