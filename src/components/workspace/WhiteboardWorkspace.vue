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
  PhFrameCorners, PhCursorClick, PhLockSimple, PhLockSimpleOpen, PhScribble,
} from '@phosphor-icons/vue';

type ToolType = 'selection' | 'hand' | 'rectangle' | 'diamond' | 'ellipse' | 'arrow' | 'line'
  | 'freedraw' | 'text' | 'eraser' | 'frame' | 'laser';
type Tool = readonly [ToolType, string, typeof PhCursor, string];
// Grouped as they read on the dock: navigation, shapes, ink, presentation.
const toolGroups: readonly (readonly Tool[])[] = [
  [['selection', 'Seleccionar', PhCursor, 'V'], ['hand', 'Mover lienzo', PhHandPalm, 'H']],
  [
    ['rectangle', 'Rectángulo', PhSquare, 'R'], ['diamond', 'Rombo', PhDiamond, 'D'],
    ['ellipse', 'Elipse', PhCircle, 'O'], ['arrow', 'Flecha', PhArrowUpRight, 'A'], ['line', 'Línea', PhMinus, 'L'],
  ],
  [['freedraw', 'Dibujar', PhPencilSimple, 'P'], ['text', 'Texto', PhTextT, 'T'], ['eraser', 'Borrar', PhEraser, 'E']],
  [['frame', 'Marco', PhFrameCorners, 'F'], ['laser', 'Puntero láser', PhCursorClick, 'K']],
];
const boldIcons = new Set<ToolType>(['arrow', 'line', 'text', 'laser', 'frame']);
const api = shallowRef<ExcalidrawImperativeAPI>();
const active = ref<string>('selection');
const locked = ref(false);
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
const canStyle = computed(() => selected.value || !['selection', 'hand', 'eraser', 'laser', 'frame'].includes(active.value));
const activeLabel = computed(() => toolGroups.flat().find(([type]) => type === active.value)?.[1] ?? 'Herramienta');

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
  locked.value = state.activeTool.locked;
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
      <Button variant="soft" color="neutral" size="sm" :aria-pressed="focused"
        :aria-label="focused ? 'Salir del modo concentración' : 'Modo concentración'"
        :title="focused ? 'Salir del modo concentración (Esc)' : 'Modo concentración'" @click="focused = !focused">
        <component :is="focused ? PhArrowsInSimple : PhArrowsOutSimple" weight="bold" aria-hidden="true" />
      </Button>
    </div>
  </Teleport>

  <div class="board-stage">
    <nav class="board-dock" aria-label="Herramientas de dibujo">
      <template v-for="(group, index) in toolGroups" :key="index">
        <span v-if="index" class="board-divider" aria-hidden="true" />
        <div class="board-dock-group" role="group">
          <Button
            v-for="[type, label, icon, key] in group" :key="type"
            :aria-label="label" :aria-keyshortcuts="key" :title="label + ' · ' + key"
            :aria-pressed="active === type" :disabled="!api"
            :variant="active === type ? 'solid' : 'soft'" :color="active === type ? 'primary' : 'neutral'" size="sm"
            @click="selectTool(type)"
          >
            <component :is="icon" :weight="boldIcons.has(type) ? 'bold' : 'fill'" aria-hidden="true" />
          </Button>
        </div>
      </template>
      <span class="board-divider" aria-hidden="true" />
      <Button variant="soft" color="neutral" size="sm" class="board-lock" :disabled="!api" :aria-pressed="locked"
        :aria-label="locked ? 'Desbloquear herramienta' : 'Mantener herramienta activa'"
        :title="locked ? 'La herramienta sigue activa después de dibujar · Q' : 'Mantener herramienta activa · Q'" @click="toggleLock">
        <component :is="locked ? PhLockSimple : PhLockSimpleOpen" weight="bold" aria-hidden="true" />
      </Button>
    </nav>

    <Transition name="board-pop">
      <div v-if="canStyle && api" class="board-style" role="group" aria-label="Color y grosor del trazo">
        <span class="board-style-label">{{ selected ? 'Selección' : activeLabel }}</span>
        <div class="board-swatches">
          <Button v-for="[name, color] in palette" :key="color" variant="soft" color="neutral" size="sm"
            :aria-label="name" :title="name" :aria-pressed="ink === color" @click="updateStroke({ strokeColor: color })">
            <span class="ink-sample" :style="{ '--ink': color }">
              <PhCheck v-if="ink === color" weight="bold" aria-hidden="true" />
            </span>
          </Button>
        </div>
        <template v-if="!textOnly">
          <span class="board-divider" aria-hidden="true" />
          <div class="board-widths">
            <Button v-for="(label, index) in ['Fino', 'Medio', 'Grueso']" :key="label" variant="soft" color="neutral" size="sm"
              :aria-label="'Trazo ' + label.toLowerCase()" :title="label" :aria-pressed="width === index + 1"
              class="stroke-width" @click="updateStroke({ strokeWidth: index + 1 })">
              <span :style="{ height: (index * 2 + 1.5) + 'px' }" />
            </Button>
          </div>
        </template>
        <span class="board-divider" aria-hidden="true" />
        <Button variant="soft" color="neutral" size="sm" title="Relleno, trazo, opacidad y capas"
          aria-label="Más opciones de estilo" :aria-pressed="inspector" @click="inspector = !inspector">
          <PhSlidersHorizontal weight="bold" />
        </Button>
      </div>
    </Transition>

    <div class="board-view" role="group" aria-label="Vista del lienzo">
      <Button variant="soft" color="neutral" size="sm" :aria-pressed="dots"
        :aria-label="dots ? 'Ocultar cuadrícula de puntos' : 'Mostrar cuadrícula de puntos'" title="Cuadrícula de puntos" @click="dots = !dots">
        <PhDotsNine weight="bold" aria-hidden="true" />
      </Button>
      <Button aria-label="Ajustar al contenido" title="Ajustar al contenido"
        variant="soft" color="neutral" size="sm" :disabled="!hasContent"
        @click="api?.scrollToContent(undefined, { fitToContent: true, animate: true })">
        <PhCornersOut weight="bold" aria-hidden="true" />
      </Button>
    </div>

    <Transition name="board-fade">
      <div v-if="api && !error && !hasContent && active === 'selection' && !focused" class="board-empty">
        <span class="board-empty-icon" aria-hidden="true"><PhScribble weight="duotone" /></span>
        <strong>Lienzo en blanco</strong>
        <p>Elige una herramienta o empieza directamente.</p>
        <ul>
          <li><kbd>R</kbd> Rectángulo</li>
          <li><kbd>A</kbd> Flecha</li>
          <li><kbd>P</kbd> Dibujar</li>
          <li><kbd>T</kbd> Texto</li>
        </ul>
        <small>Doble clic en el lienzo para escribir</small>
      </div>
    </Transition>

    <p v-if="error" class="board-error" role="alert">{{ error }}</p>
    <section ref="host" class="knote-whiteboard" :class="{ 'with-dots': dots, 'show-styles': inspector }" aria-label="Pizarra de dibujo y diagramas" />
  </div>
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
  --board-island-bg: color-mix(in oklab, var(--balsa-role-surface) 92%, transparent);
  --board-island-border: color-mix(in oklab, var(--balsa-role-foreground) 11%, transparent);
  --board-island-shadow: 0 1px 2px rgb(0 0 0 / .12), 0 10px 28px -12px rgb(0 0 0 / .35);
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
  border-radius: .95rem;
  background: var(--board-island-bg);
  box-shadow: var(--board-island-shadow);
  backdrop-filter: blur(14px) saturate(1.4);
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
.board-divider {
  flex: none;
  width: 1px;
  height: 1.35rem;
  margin-inline: .2rem;
  background: var(--balsa-role-border);
}
.board-stage [data-balsa="button"] {
  position: relative;
  flex: none;
  width: 2.25rem;
  height: 2.25rem;
  padding: 0 !important;
  border-radius: .65rem;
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
.board-stage button svg { width: 1.15rem !important; height: 1.15rem !important; flex: none; }
.board-stage button:not(:disabled):active { transform: scale(.94); }
.board-stage button:focus-visible { outline: 2px solid var(--balsa-role-accent); outline-offset: 1px; }
.board-lock[aria-pressed="true"] { color: var(--balsa-role-accent) !important; }

.board-style {
  top: calc(var(--board-gap) + 3.4rem);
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
.board-style [data-balsa="button"] { width: 2rem; height: 2rem; }
.ink-sample {
  display: grid;
  place-items: center;
  width: 1.1rem;
  height: 1.1rem;
  border-radius: 50%;
  background: var(--ink);
  color: white;
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / .12);
  transition: outline-color 120ms;
  outline: 1.5px solid transparent;
  outline-offset: 2px;
}
.ink-sample svg { width: .7rem !important; height: .7rem !important; }
.board-swatches button:first-child .ink-sample { background: var(--balsa-role-foreground); color: var(--balsa-role-background); }
.board-swatches button[data-variant="soft"]:is(:hover, [aria-pressed="true"]) { background: transparent; }
.board-swatches button:is(:hover, [aria-pressed="true"]) .ink-sample { outline-color: var(--ink); }
.board-swatches button:first-child:is(:hover, [aria-pressed="true"]) .ink-sample { outline-color: var(--balsa-role-foreground); }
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
  width: min(30rem, calc(100% - 2rem));
  text-align: center;
  pointer-events: none;
  user-select: none;
  color: var(--balsa-role-secondary);
}
.board-empty-icon {
  display: grid;
  place-items: center;
  width: 3.25rem;
  height: 3.25rem;
  margin-bottom: .35rem;
  border-radius: 1rem;
  border: 1px solid var(--board-island-border);
  background: var(--board-island-bg);
  color: var(--balsa-role-foreground);
}
.board-empty-icon svg { width: 1.6rem; height: 1.6rem; }
.board-empty strong { font-size: 1rem; font-weight: 650; color: var(--balsa-role-foreground); }
.board-empty p { margin: 0; font-size: .85rem; }
.board-empty ul {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: .4rem;
  margin: .7rem 0 .4rem;
  padding: 0;
  list-style: none;
}
.board-empty li {
  display: flex;
  align-items: center;
  gap: .4rem;
  padding: .3rem .55rem .3rem .35rem;
  border: 1px solid var(--board-island-border);
  border-radius: .6rem;
  background: var(--board-island-bg);
  font-size: .78rem;
  color: var(--balsa-role-foreground);
}
.board-empty kbd, .board-empty small kbd {
  display: inline-grid;
  place-items: center;
  min-width: 1.2rem;
  height: 1.2rem;
  border-radius: .35rem;
  background: color-mix(in oklab, var(--balsa-role-foreground) 10%, transparent);
  font: 600 .68rem/1 inherit;
}
.board-empty small { font-size: .74rem; }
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

.board-pop-enter-active, .board-pop-leave-active, .board-fade-enter-active, .board-fade-leave-active {
  transition: opacity 140ms ease, transform 160ms cubic-bezier(.2, .8, .2, 1);
}
.board-pop-enter-from, .board-pop-leave-to { opacity: 0; transform: translateY(-.35rem); }
.board-fade-enter-from, .board-fade-leave-to { opacity: 0; }

/* Dot grid follows the camera; spacing comes from the scene zoom. */
.knote-whiteboard.with-dots .excalidraw__canvas-wrapper::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 1;
  background-image: radial-gradient(circle at 50% 50%, var(--balsa-role-foreground) 1px, transparent 1.2px);
  background-size: var(--dot-gap, 24px) var(--dot-gap, 24px);
  background-position: var(--dot-origin, 0 0);
  opacity: .13;
}

/* Excalidraw: match KNote surfaces and keep only what the dock does not cover. */
.knote-whiteboard .excalidraw {
  --island-bg-color: var(--board-island-bg);
  --color-surface-low: var(--balsa-role-background);
  --color-surface-mid: var(--balsa-role-surface);
  --color-on-surface: var(--balsa-role-foreground);
  --color-border-outline: var(--board-island-border);
  --default-border-color: var(--board-island-border);
  --ui-font: inherit;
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
.knote-whiteboard .excalidraw :is(.zoom-actions, .undo-redo-buttons),
.knote-whiteboard .excalidraw .App-menu__left {
  border: 1px solid var(--board-island-border) !important;
  border-radius: .95rem;
  background: var(--board-island-bg);
  box-shadow: var(--board-island-shadow);
  backdrop-filter: blur(14px) saturate(1.4);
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
.knote-whiteboard .excalidraw .App-bottom-bar .Island {
  border: 1px solid var(--board-island-border);
  border-radius: .95rem;
  box-shadow: var(--board-island-shadow);
}
/* The style panel opens below the menu only when requested from the style bar. */
@container board (min-width: 760px) {
  .knote-whiteboard:not(.show-styles) .excalidraw .selected-shape-actions { display: none; }
}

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
.board-actions [data-balsa="button"]:is(:hover, [aria-pressed="true"]) {
  background: color-mix(in oklab, var(--balsa-role-foreground) 10%, transparent);
}

@container board (max-width: 900px) {
  .board-dock-group:nth-of-type(4), .board-divider:has(+ .board-dock-group:nth-of-type(4)) { display: none; }
}
/* Phones: the dock moves to the thumb zone above Excalidraw's action bar. */
@container board (max-width: 680px) {
  .board-stage { --board-gap: .5rem; }
  .board-dock { top: auto; bottom: 4.1rem; }
  .board-style { display: none; }
  .board-view { top: var(--board-gap); bottom: auto; }
  .board-stage [data-balsa="button"] { width: 2.1rem; height: 2.1rem; }
  .board-dock-group:nth-of-type(4), .board-divider:has(+ .board-dock-group:nth-of-type(4)) { display: none; }
  .board-dock [aria-keyshortcuts="H"], .board-dock [aria-keyshortcuts="D"], .board-dock [aria-keyshortcuts="L"] { display: none; }
  .board-empty { inset-block-start: 42%; }
  .board-empty ul, .board-empty small { display: none; }
}
@container board (max-width: 480px) {
  .knote-whiteboard-title { gap: 0; }
  .board-actions:not(.is-focused) { display: none; }
  .knote-whiteboard-title input.knote-title-field { font-size: .88rem !important; }
}
@media (pointer: coarse) {
  .board-empty ul, .board-empty small { display: none; }
}
</style>
