<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { CaptureUpdateAction, Excalidraw, FONT_FAMILY, newElementWith, hashElementsVersion, getNonDeletedElements } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI, ExcalidrawProps, ExcalidrawInitialDataState } from '@excalidraw/excalidraw/types';
import '@excalidraw/excalidraw/index.css';
import type { WorkspacePage } from '@/domain/workspace/types';

import Button from '@/components/ui/Button.vue';
import {
  PhCursor, PhHandPalm, PhSquare, PhDiamond, PhCircle, PhArrowUpRight,
  PhArrowsOutSimple, PhArrowsInSimple, PhSlidersHorizontal, PhCheck,
  PhMinus, PhPencilSimple, PhTextT, PhEraser, PhCornersOut, PhDotsNine,
} from '@phosphor-icons/vue';

const tools = [
  ['selection', 'Seleccionar', PhCursor, 'V'],
  ['hand', 'Mover lienzo', PhHandPalm, 'H'],
  ['rectangle', 'Rectángulo', PhSquare, 'R'],
  ['diamond', 'Rombo', PhDiamond, 'D'],
  ['ellipse', 'Elipse', PhCircle, 'O'],
  ['arrow', 'Flecha', PhArrowUpRight, 'A'],
  ['line', 'Línea', PhMinus, 'L'],
  ['freedraw', 'Dibujar', PhPencilSimple, 'P'],
  ['text', 'Texto', PhTextT, 'T'],
  ['eraser', 'Borrar', PhEraser, 'E'],
] as const;
const api = shallowRef<ExcalidrawImperativeAPI>();
const active = ref<string>('selection');
const dots = ref(true);
const focused = ref(false);
const inspector = ref(false);
const selected = ref(false);
const textOnly = ref(false);
const hasContent = ref(false);
const ink = ref('#1e1e1e');
const width = ref(2);
const palette = [
  ['Grafito', '#1e1e1e'], ['Azul', '#1971c2'], ['Verde', '#2f9e44'],
  ['Naranja', '#f08c00'], ['Rojo', '#e03131'], ['Violeta', '#6741d9'],
] as const;
const canStyle = computed(() => selected.value || !['selection', 'hand', 'eraser', 'laser'].includes(active.value));

function focusCanvas() {
  host.value?.querySelector<HTMLElement>('.excalidraw')?.focus({ preventScroll: true });
}

function updateStroke(patch: { strokeColor: string } | { strokeWidth: number }) {
  const editor = api.value;
  if (!editor) return;
  const { selectedElementIds, currentItemStrokeColor, currentItemStrokeWidth } = editor.getAppState();
  const color = 'strokeColor' in patch;
  const elements = editor.getSceneElementsIncludingDeleted().map(element => {
    if (!selectedElementIds[element.id] || element.isDeleted || element.type === 'image') return element;
    if (!color && element.type === 'text') return element;
    return newElementWith(element, patch);
  });
  editor.updateScene({
    elements,
    appState: {
      currentItemStrokeColor: color ? patch.strokeColor : currentItemStrokeColor,
      currentItemStrokeWidth: color ? currentItemStrokeWidth : patch.strokeWidth,
    },
    captureUpdate: selected.value ? CaptureUpdateAction.IMMEDIATELY : CaptureUpdateAction.NEVER,
  });
  focusCanvas();
}

function exitFocus(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || !focused.value) return;
  const state = api.value?.getAppState();
  if (state?.openDialog || state?.editingTextElement || state?.openMenu || state?.openSidebar) return;
  focused.value = false;
}

function selectTool(type: typeof tools[number][0]) {
  api.value?.setActiveTool({ type, locked: api.value.getAppState().activeTool.locked });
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
  viewportObserver = new ResizeObserver(([entry]) => {
    const next = entry.contentRect;
    const dx = next.width - previous.width;
    const dy = next.height - previous.height;
    previous = next;
    if (!api.value || !hasContent.value || (!dx && !dy)) return;
    const { scrollX, scrollY, zoom, editingTextElement } = api.value.getAppState();
    if (editingTextElement) return;
    api.value.updateScene({
      appState: { scrollX: scrollX + dx / (2 * zoom.value), scrollY: scrollY + dy / (2 * zoom.value) },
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

// Ignore selection, cursor and viewport events. Save edits synchronously so
// switching pages or hiding the window can flush the latest stroke.
const save: NonNullable<ExcalidrawProps['onChange']> = (elements, state, files) => {
  if (state.isLoading) return;
  if (host.value && (lastZoom !== state.zoom.value || lastX !== state.scrollX || lastY !== state.scrollY)) {
    const scale = state.zoom.value;
    lastZoom = scale;
    lastX = state.scrollX;
    lastY = state.scrollY;
    const spacing = 24 * scale * 2 ** -Math.floor(Math.log2(scale));
    host.value.style.setProperty('--dot-gap', spacing + 'px');
    host.value.style.setProperty('--dot-origin', (state.scrollX * scale) + 'px ' + (state.scrollY * scale) + 'px');
  }
  active.value = state.activeTool.type;
  selected.value = Object.keys(state.selectedElementIds).length > 0;
  const sample = selected.value ? elements.find(el => state.selectedElementIds[el.id] && !el.isDeleted) : undefined;
  textOnly.value = sample ? sample.type === 'text' && !elements.some(el =>
    state.selectedElementIds[el.id] && !el.isDeleted && el.type !== 'text') : active.value === 'text';
  ink.value = sample?.strokeColor ?? state.currentItemStrokeColor;
  width.value = sample?.strokeWidth ?? state.currentItemStrokeWidth;
  const next = hashElementsVersion(elements) + ':' + state.viewBackgroundColor + ':' + Object.keys(files).length;
  if (version === next) return;
  const first = !version;
  version = next;
  const visible = getNonDeletedElements(elements);
  hasContent.value = visible.length > 0;
  if (first && !elements.length) return;
  if (first && initialData.elements?.length) {
    fitFrame = requestAnimationFrame(() => api.value?.scrollToContent(undefined, { fitToContent: true }));
    return;
  }
  const used = new Set<string>(visible.flatMap(element => element.type === 'image' && element.fileId ? [element.fileId] : []));
  const content = JSON.stringify({
    elements: visible,
    appState: { viewBackgroundColor: state.viewBackgroundColor },
    files: Object.fromEntries(Object.entries(files).filter(([id]) => used.has(id))),
  });
  error.value = content.length > 2_000_000 ? 'La pizarra supera el límite de sincronización. Reduce su tamaño o expórtala desde el menú.' : '';
  emit('change', props.page, content);
};

function render() {
  if (!host.value || !root) return;
  const options: ExcalidrawProps = {
    excalidrawAPI: instance => { api.value = instance; },
    initialData, name: props.page.title, langCode: 'es-ES',
    theme: getComputedStyle(host.value).colorScheme === 'dark' ? 'dark' : 'light',
    onChange: save, handleKeyboardGlobally: false,
    UIOptions: { tools: { image: false } },
  };
  root.render(createElement(Excalidraw, options));
}
watch(() => props.page.title, render);
onMounted(() => {
  if (!host.value) return;
  Object.assign(window, { EXCALIDRAW_ASSET_PATH: '/whiteboard/' });
  try {
    const scene = props.page.content ? JSON.parse(props.page.content) : { elements: [] };
    if (!Array.isArray(scene.elements)) throw new Error();
    initialData = {
      ...scene, scrollToContent: true,
      appState: { currentItemRoughness: 0, currentItemFontFamily: FONT_FAMILY.Nunito, ...scene.appState },
    };
  } catch {
    error.value = 'No se pudo leer la pizarra. Se conserva el contenido original.';
    return;
  }
  window.addEventListener('keydown', exitFocus);
  observeViewport(host.value);
  root = createRoot(host.value);
  render();
  observer = new MutationObserver(render);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-palette'], subtree: true });
});
onBeforeUnmount(() => {
  if (fitFrame !== undefined) cancelAnimationFrame(fitFrame);
  window.removeEventListener('keydown', exitFocus);
  viewportObserver?.disconnect();
  observer?.disconnect();
  root?.unmount();
});
</script>

<template>
  <Teleport to="#whiteboard-actions">
    <div class="board-actions" :class="{ 'is-focused': focused }">
      <div v-if="canStyle" class="board-ink" role="group" aria-label="Color y grosor del trazo">
        <Button v-for="[name, color] in palette" :key="color" variant="soft" color="neutral" size="sm"
          :aria-label="name" :title="name" :aria-pressed="ink === color" @click="updateStroke({ strokeColor: color })">
          <span class="ink-sample" :style="{ '--ink': color }">
            <PhCheck v-if="ink === color" weight="bold" aria-hidden="true" />
          </span>
        </Button>
        <Button v-for="(label, index) in textOnly ? [] : ['Fino', 'Medio', 'Grueso']" :key="label" variant="soft" color="neutral" size="sm"
          :aria-label="'Trazo ' + label.toLowerCase()" :title="label" :aria-pressed="width === index + 1"
          class="stroke-width" @click="updateStroke({ strokeWidth: index + 1 })">
          <span :style="{ height: (index * 2 + 1.5) + 'px' }" />
        </Button>
        <Button variant="soft" color="neutral" size="sm" title="Más opciones de estilo"
          aria-label="Más opciones de estilo" :aria-pressed="inspector" @click="inspector = !inspector">
          <PhSlidersHorizontal weight="bold" />
        </Button>
      </div>
      <Button variant="soft" color="neutral" size="sm" :aria-pressed="focused"
        :aria-label="focused ? 'Salir del modo concentración' : 'Modo concentración'"
        :title="focused ? 'Salir del modo concentración (Esc)' : 'Modo concentración'" @click="focused = !focused">
        <component :is="focused ? PhArrowsInSimple : PhArrowsOutSimple" weight="bold" />
      </Button>
    </div>
  </Teleport>
  <div class="drawing-tools" role="group" aria-label="Herramientas de dibujo">
    <Button
      v-for="[type, label, icon, key] in tools" :key="type"
      :aria-label="label" :aria-keyshortcuts="key" :title="label + ' (' + key + ')'"
      :aria-pressed="active === type" :disabled="!api"
      :variant="active === type ? 'solid' : 'soft'" color="neutral" size="sm"
      @click="selectTool(type)"
    >
      <component :is="icon" :weight="['arrow', 'line', 'text'].includes(type) ? 'bold' : 'fill'" aria-hidden="true" />
    </Button>
    <Button aria-label="Mostrar puntos" title="Mostrar puntos" :aria-pressed="dots" variant="soft" color="neutral" size="sm" @click="dots = !dots">
      <PhDotsNine weight="bold" aria-hidden="true" />
    </Button>
    <Button aria-label="Ajustar al contenido" title="Ajustar al contenido"
      variant="soft" color="neutral" size="sm" :disabled="!hasContent"
      @click="api?.scrollToContent(undefined, { fitToContent: true, animate: true })" >
      <PhCornersOut weight="bold" aria-hidden="true" />
    </Button>
  </div>
  <p v-if="api && !error && !hasContent && active === 'selection' && !focused" class="board-start-hint">
    <span>Haz doble clic para escribir</span>
    <span>Pulsa <kbd>P</kbd> para dibujar</span>
  </p>
  <p v-if="error" role="alert">{{ error }}</p>
  <section ref="host" class="knote-whiteboard" :class="{ 'with-dots': dots, 'show-styles': inspector }" aria-label="Pizarra de dibujo y diagramas" />
</template>

<style>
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
.knote-whiteboard-title [data-balsa="input"] { flex: 1; min-width: 0; margin: 0; }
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
  flex-direction: row;
  position: relative;
}
.knote-whiteboard {
  flex: 1;
  min-height: 0;
  isolation: isolate;
  overflow: hidden;
}
.drawing-tools {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: .25rem;
  padding: .8rem .45rem;
  overflow: auto;
  scrollbar-width: thin;
  border-right: 1px solid var(--balsa-role-border);
  background: var(--balsa-role-background);
  flex: none;
}
.drawing-tools [data-balsa="button"] {
  width: 2.45rem;
  height: 2.45rem;
  flex: none;
  padding: 0;
  position: relative;
}
.drawing-tools button[data-variant="soft"] {
  background: transparent;
  box-shadow: none;
  color: color-mix(in oklab, var(--balsa-role-foreground) 78%, transparent);
}
.drawing-tools button[data-variant="soft"]:not(:disabled):hover,
.drawing-tools button[data-variant="soft"][aria-pressed="true"] {
  background: var(--balsa-role-surface);
  color: var(--balsa-role-foreground);
}
.drawing-tools button svg {
  width: 1.28rem !important;
  height: 1.28rem !important;
  flex: none;
}
.drawing-tools button:is(:nth-child(3), :nth-child(8), :nth-child(11)) { margin-top: 1rem; }
.drawing-tools button:is(:nth-child(3), :nth-child(8), :nth-child(11))::before {
  content: "";
  position: absolute;
  top: -.65rem;
  width: 60%;
  height: 1px;
  background: var(--balsa-role-border);
}
.drawing-tools button:nth-child(11) { margin-top: auto; }
.knote-whiteboard { min-width: 0; }
.knote-whiteboard.with-dots .excalidraw__canvas-wrapper::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 1;
  background-image: radial-gradient(circle at 50% 50%, var(--balsa-role-foreground) 1px, transparent 1.2px);
  background-size: var(--dot-gap, 24px) var(--dot-gap, 24px);
  background-position: var(--dot-origin, 0 0);
  opacity: .14;
}
.knote-canvas--whiteboard > p[role="alert"] {
  position: absolute;
  bottom: 4rem;
  inset-inline: 15%;
  background: var(--balsa-role-surface);
  z-index: 2;
  padding: .75rem;
}
.knote-whiteboard .excalidraw {
  --island-bg-color: var(--balsa-role-surface);
  --color-surface-low: var(--balsa-role-background);
  --color-on-surface: var(--balsa-role-foreground);
  --color-border-outline: var(--balsa-role-border);
  --ui-font: inherit;
  --button-hover-bg: color-mix(in oklab, var(--balsa-role-foreground) 9%, transparent);
  --color-surface-primary-container: color-mix(in oklab, var(--balsa-role-foreground) 18%, var(--balsa-role-surface));
}
/* Keep the engine's lock and advanced menu, replacing only the duplicate tools. */
.knote-whiteboard .excalidraw .App-toolbar :is(.Shape, .App-toolbar__divider),
.knote-whiteboard .excalidraw .HintViewer { display: none; }
.knote-whiteboard .excalidraw .App-toolbar {
  background: transparent;
  box-shadow: none;
}
.knote-whiteboard .excalidraw .App-menu_top .shapes-section {
  position: absolute;
  left: 2.6rem;
}
.knote-whiteboard .excalidraw .App-top-bar .App-toolbar-container { justify-content: flex-start; }
.knote-whiteboard .excalidraw .layer-ui__wrapper__top-right { grid-column: 3; }
@media (max-width: 680px) and (min-height: 621px) {
  .drawing-tools { padding: .5rem .2rem; gap: .1rem; }
  .knote-whiteboard .excalidraw .mobile-misc-tools-container .ToolIcon.Shape { display: none; }
  .drawing-tools button:nth-child(n)::before { top: -.55rem; }
}
@media (max-height: 620px) {
  .knote-main > .knote-canvas.knote-canvas--whiteboard { flex-direction: column; }
  .drawing-tools {
    flex-direction: row;
    padding: .25rem .4rem;
    border-right: 0;
    border-bottom: 1px solid var(--balsa-role-border);
    justify-content: safe center;
  }
  .drawing-tools button:nth-child(n) { margin: 0; }
  .drawing-tools button:nth-child(n)::before { display: none; }
}
.knote-shell:has(.board-actions.is-focused) :is(.knote-sidebar, .knote-edge-trigger, .knote-sidebar-show, .knote-mobile-nav) {
  display: none !important;
}
.knote-shell[data-sidebar] .knote-main:has(.board-actions.is-focused) { margin-left: 0; }
.board-actions, .board-ink { display: flex; align-items: center; }
.knote-topbar:has(.board-actions) { gap: .35rem; }
.board-actions { gap: .65rem; }
.board-actions [data-balsa="button"] {
  width: 2rem;
  height: 2rem;
  padding: 0 !important;
  background: transparent;
  box-shadow: none;
  color: var(--balsa-role-foreground);
}
.board-actions [data-balsa="button"] svg { width: 1.1rem; height: 1.1rem; }
.board-actions [data-balsa="button"]:is(:hover, [aria-pressed="true"]):not(:has(.ink-sample)) {
  background: color-mix(in oklab, var(--balsa-role-foreground) 10%, transparent);
}
.board-ink {
  padding-inline-end: .6rem;
  border-right: 1px solid var(--balsa-role-border);
  gap: .1rem;
}
.board-ink [data-balsa="button"]:has(.ink-sample) { width: 1.75rem; }
.board-ink .ink-sample {
  display: grid;
  place-items: center;
  width: 1.1rem;
  height: 1.1rem;
  border-radius: 50%;
  background: var(--ink);
  color: white;
}
.board-ink .ink-sample svg { width: .75rem; height: .75rem; }
.board-ink button:first-child .ink-sample { background: var(--balsa-role-foreground); color: var(--balsa-role-background); }
.board-ink button:is(:hover, [aria-pressed="true"]) .ink-sample {
  outline: 1.5px solid var(--ink);
  outline-offset: 2px;
}
.board-ink button:first-child .ink-sample { outline-color: var(--balsa-role-foreground); }
.board-ink .stroke-width:not(.stroke-width + .stroke-width) { margin-left: .55rem; }
.stroke-width span { width: 1.05rem; background: currentColor; border-radius: 1rem; }
.drawing-tools button { transition: background-color 120ms, color 120ms; }
.drawing-tools button:active svg { transform: scale(.91); }
.drawing-tools button:focus-visible { outline: 2px solid var(--balsa-role-foreground); outline-offset: 1px; }
.knote-whiteboard .excalidraw .App-menu__left {
  border: 1px solid var(--balsa-role-border);
  box-shadow: none;
  border-radius: .75rem;
}
.knote-whiteboard .excalidraw :is(.zoom-actions, .undo-redo-buttons) {
  background: var(--balsa-role-surface);
  border-radius: .7rem;
  overflow: hidden;
}
.knote-whiteboard .excalidraw :is(.zoom-actions, .undo-redo-buttons) button {
  background: transparent;
  font-variant-numeric: tabular-nums;
}
.knote-whiteboard .excalidraw :is(.zoom-actions, .undo-redo-buttons) button:enabled:hover {
  background: color-mix(in oklab, var(--balsa-role-foreground) 10%, transparent);
}
@container board (min-width: 760px) {
  .knote-whiteboard:not(.show-styles) .excalidraw .selected-shape-actions {
    visibility: hidden;
    pointer-events: none;
  }
}
@container board (max-width: 759px) {
  .board-ink { display: none; }
}
@container board (max-width: 480px) {
  .knote-whiteboard-title { gap: 0; }
  .board-actions:not(.is-focused) { display: none; }
  .knote-whiteboard-title input.knote-title-field { font-size: .88rem !important; }
}
.board-start-hint {
  position: absolute;
  z-index: 1;
  inset: auto 0 2rem 3.4rem;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: .85rem;
  color: var(--balsa-role-secondary);
  font-size: .79rem;
  pointer-events: none;
  user-select: none;
  margin: 0;
}
.board-start-hint span + span {
  border-inline-start: 1px solid var(--balsa-role-border);
  padding-inline-start: .85rem;
}
.board-start-hint kbd {
  font: inherit;
  font-weight: 600;
  color: var(--balsa-role-foreground);
  padding: .08rem .32rem;
  border-radius: .3rem;
  border: 1px solid var(--balsa-role-border);
  background: var(--balsa-role-surface);
}
@container board (max-width: 970px) {
  .board-start-hint { bottom: 5rem; }
}
@media (pointer: coarse), (max-height: 480px) {
  .board-start-hint { display: none; }
}
@container board (max-width: 520px) {
  .board-start-hint { display: none; }
}
</style>
