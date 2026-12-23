<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Excalidraw } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI, ExcalidrawProps, ExcalidrawInitialDataState } from '@excalidraw/excalidraw/types';
import '@excalidraw/excalidraw/index.css';
import { PhCornersOut, PhDotsNine } from '@phosphor-icons/vue';
import Button from '@/components/ui/Button.vue';
import { parseWhiteboardScene } from '@/lib/whiteboard-export';
import { boardAssetId, boardFiles, resolveBoardFiles, type BoardFile } from '@/lib/whiteboard-files';

const props = defineProps<{ content: string; title: string; token: string }>();
const emit = defineEmits<{ invalid: [] }>();
const host = ref<HTMLElement>();
const api = shallowRef<ExcalidrawImperativeAPI>();
const dots = ref(true);
const empty = ref(false);
let root: Root | undefined;
let observer: MutationObserver | undefined;
let initialData: ExcalidrawInitialDataState;
let images: BoardFile[] = [];
function showImages() {
  if (api.value && images.length) api.value.addFiles(images as unknown as Parameters<ExcalidrawImperativeAPI['addFiles']>[0]);
}
let lastZoom = 0;
let lastX = 0;
let lastY = 0;

const track: NonNullable<ExcalidrawProps['onChange']> = (_elements, state) => {
  if (!host.value || (lastZoom === state.zoom.value && lastX === state.scrollX && lastY === state.scrollY)) return;
  const scale = state.zoom.value;
  lastZoom = scale;
  lastX = state.scrollX;
  lastY = state.scrollY;
  host.value.style.setProperty('--dot-gap', 24 * scale * 2 ** -Math.floor(Math.log2(scale)) + 'px');
  host.value.style.setProperty('--dot-origin', (state.scrollX * scale) + 'px ' + (state.scrollY * scale) + 'px');
};

function fit(animate = true) {
  api.value?.scrollToContent(undefined, { fitToContent: true, animate });
}

function render() {
  if (!host.value || !root) return;
  root.render(createElement(Excalidraw, {
    excalidrawAPI: instance => {
      api.value = instance;
      showImages();
      requestAnimationFrame(() => fit(false));
    },
    initialData, name: props.title, langCode: 'es-ES',
    theme: getComputedStyle(host.value).colorScheme === 'dark' ? 'dark' : 'light',
    viewModeEnabled: true, zenModeEnabled: true, onChange: track,
    handleKeyboardGlobally: false, detectScroll: false,
    UIOptions: { canvasActions: { export: false, saveToActiveFile: false, loadScene: false, clearCanvas: false, changeViewBackgroundColor: false, toggleTheme: null } },
  } satisfies ExcalidrawProps));
}

onMounted(() => {
  const scene = parseWhiteboardScene(props.content);
  if (!host.value || !scene) { emit('invalid'); return; }
  empty.value = !scene.elements.length;
  Object.assign(window, { EXCALIDRAW_ASSET_PATH: '/whiteboard/' });
  // Images arrive after the drawing, each in the place it already has.
  const embedded = Object.fromEntries(boardFiles(scene.files).filter((file) => !boardAssetId(file)).map((file) => [file.id, file]));
  initialData = { ...scene, files: embedded, scrollToContent: true } as unknown as ExcalidrawInitialDataState;
  const stored = Object.fromEntries(boardFiles(scene.files).filter(boardAssetId).map((file) => [file.id, file]));
  void resolveBoardFiles(stored, async (id) => {
    const response = await fetch(`/api/public/${encodeURIComponent(props.token)}/assets/${encodeURIComponent(id)}`);
    return response.ok ? response.blob() : null;
  }).then((files) => { images = files; showImages(); });
  root = createRoot(host.value);
  render();
  observer = new MutationObserver(render);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-palette'], subtree: true });
});
onBeforeUnmount(() => {
  observer?.disconnect();
  root?.unmount();
});
</script>

<template>
  <div class="public-board">
    <section ref="host" class="knote-whiteboard public-board-canvas" :class="{ 'with-dots': dots }" :aria-label="'Pizarra ' + title + ' en solo lectura'" />
    <p v-if="empty" class="public-board-empty">Esta pizarra todavía está vacía.</p>
    <div class="public-board-view" role="group" aria-label="Vista del lienzo">
      <Button variant="soft" color="neutral" size="sm" :aria-pressed="dots"
        :aria-label="dots ? 'Ocultar cuadrícula de puntos' : 'Mostrar cuadrícula de puntos'" title="Cuadrícula de puntos" @click="dots = !dots">
        <PhDotsNine weight="bold" aria-hidden="true" />
      </Button>
      <Button variant="soft" color="neutral" size="sm" aria-label="Ajustar al contenido" title="Ajustar al contenido" :disabled="!api || empty" @click="fit()">
        <PhCornersOut weight="bold" aria-hidden="true" />
      </Button>
    </div>
  </div>
</template>

<style>
.public-board {
  --board-island-bg: color-mix(in oklab, var(--balsa-role-surface) 92%, transparent);
  --board-island-border: color-mix(in oklab, var(--balsa-role-foreground) 11%, transparent);
  --board-island-shadow: 0 1px 2px rgb(0 0 0 / .12), 0 10px 28px -12px rgb(0 0 0 / .35);
  position: relative;
  display: flex;
  flex: 1;
  min-height: 0;
  border: 1px solid var(--board-island-border);
  border-radius: 1.1rem;
  overflow: hidden;
  background: var(--balsa-role-background);
}
.public-board-canvas { flex: 1; min-width: 0; min-height: 0; isolation: isolate; }
.public-board-canvas.with-dots .excalidraw__canvas-wrapper::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background-image: radial-gradient(circle at 50% 50%, var(--balsa-role-foreground) 1px, transparent 1.2px);
  background-size: var(--dot-gap, 24px) var(--dot-gap, 24px);
  background-position: var(--dot-origin, 0 0);
  opacity: .13;
}
.public-board-canvas .excalidraw {
  --island-bg-color: var(--board-island-bg);
  --color-surface-low: var(--balsa-role-background);
  --color-on-surface: var(--balsa-role-foreground);
  --ui-font: inherit;
  --button-hover-bg: color-mix(in oklab, var(--balsa-role-foreground) 8%, transparent);
}
.public-board-canvas .excalidraw :is(.App-menu_top, .layer-ui__wrapper__footer-right, .disable-zen-mode, .App-bottom-bar, .HintViewer) {
  display: none !important;
}
.public-board-canvas .excalidraw .zoom-actions {
  border: 1px solid var(--board-island-border);
  border-radius: .95rem;
  background: var(--board-island-bg);
  box-shadow: var(--board-island-shadow);
  padding: .15rem;
}
.public-board-canvas .excalidraw .zoom-actions button { background: transparent; border-radius: .6rem; }
.public-board-view {
  position: absolute;
  z-index: 3;
  right: .75rem;
  bottom: .75rem;
  display: flex;
  gap: .15rem;
  padding: .3rem;
  border: 1px solid var(--board-island-border);
  border-radius: .95rem;
  background: var(--board-island-bg);
  box-shadow: var(--board-island-shadow);
  backdrop-filter: blur(14px) saturate(1.4);
}
.public-board-view [data-balsa="button"] {
  width: 2.25rem;
  height: 2.25rem;
  padding: 0 !important;
  border-radius: .65rem;
  background: transparent;
  box-shadow: none;
  color: color-mix(in oklab, var(--balsa-role-foreground) 72%, transparent);
}
.public-board-view [data-balsa="button"]:is(:hover, [aria-pressed="true"]):not(:disabled) {
  background: color-mix(in oklab, var(--balsa-role-foreground) 10%, transparent);
  color: var(--balsa-role-foreground);
}
.public-board-view svg { width: 1.15rem; height: 1.15rem; }
.public-board-empty {
  position: absolute;
  inset: 50% auto auto 50%;
  translate: -50% -50%;
  z-index: 2;
  margin: 0;
  color: var(--balsa-role-secondary);
  font-size: .9rem;
  pointer-events: none;
}
</style>
