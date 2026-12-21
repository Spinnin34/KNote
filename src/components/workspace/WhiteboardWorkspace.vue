<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Excalidraw, hashElementsVersion, getNonDeletedElements } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI, ExcalidrawProps, ExcalidrawInitialDataState } from '@excalidraw/excalidraw/types';
import '@excalidraw/excalidraw/index.css';
import type { WorkspacePage } from '@/domain/workspace/types';

import Button from '@/components/ui/Button.vue';
import {
  PhCursor, PhHandPalm, PhSquare, PhDiamond, PhCircle, PhArrowUpRight,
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
const hasContent = ref(false);

function selectTool(type: typeof tools[number][0]) {
  api.value?.setActiveTool({ type });
  host.value?.querySelector<HTMLElement>('.excalidraw')?.focus({ preventScroll: true });
}

const props = defineProps<{ page: WorkspacePage }>();
const emit = defineEmits<{ change: [page: WorkspacePage, content: string] }>();
const host = ref<HTMLElement>();
const error = ref('');
let root: Root | undefined;
let observer: MutationObserver | undefined;
let fitFrame: number | undefined;
let version = '';
let initialData: ExcalidrawInitialDataState;

// Ignore selection, cursor and viewport events. Save edits synchronously so
// switching pages or hiding the window can flush the latest stroke.
const save: NonNullable<ExcalidrawProps['onChange']> = (elements, state, files) => {
  if (state.isLoading) return;
  if (host.value) {
    const scale = state.zoom.value;
    const spacing = 24 * scale * 2 ** -Math.floor(Math.log2(scale));
    host.value.style.setProperty('--dot-gap', spacing + 'px');
    host.value.style.setProperty('--dot-origin', (state.scrollX * scale) + 'px ' + (state.scrollY * scale) + 'px');
  }
  active.value = state.activeTool.type;
  const next = hashElementsVersion(elements) + ':' + state.viewBackgroundColor + ':' + Object.keys(files).length;
  if (version === next) return;
  const first = !version;
  version = next;
  if (first && !elements.length) return;
  if (first && initialData.elements?.length) {
    fitFrame = requestAnimationFrame(() => api.value?.scrollToContent(undefined, { fitToContent: true }));
    return;
  }
  const visible = getNonDeletedElements(elements);
  hasContent.value = visible.length > 0;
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
    initialData = { ...scene, scrollToContent: true };
  } catch {
    error.value = 'No se pudo leer la pizarra. Se conserva el contenido original.';
    return;
  }
  root = createRoot(host.value);
  render();
  observer = new MutationObserver(render);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-palette'], subtree: true });
});
onBeforeUnmount(() => {
  if (fitFrame !== undefined) cancelAnimationFrame(fitFrame);
  observer?.disconnect();
  root?.unmount();
});
</script>

<template>
  <div class="drawing-tools" role="group" aria-label="Herramientas de dibujo">
    <Button
      v-for="[type, label, icon, key] in tools" :key="type"
      :aria-label="label" :title="label + ' (' + key + ')'"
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
  <p v-if="error" role="alert">{{ error }}</p>
  <section ref="host" class="knote-whiteboard" :class="{ 'with-dots': dots }" aria-label="Pizarra de dibujo y diagramas" />
</template>

<style>
.knote-main:has(> .knote-canvas--whiteboard) {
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
</style>
