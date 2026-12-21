<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Excalidraw, hashElementsVersion, getNonDeletedElements } from '@excalidraw/excalidraw';
import type { ExcalidrawProps, ExcalidrawInitialDataState } from '@excalidraw/excalidraw/types';
import '@excalidraw/excalidraw/index.css';
import type { WorkspacePage } from '@/domain/workspace/types';

const props = defineProps<{ page: WorkspacePage }>();
const emit = defineEmits<{ change: [page: WorkspacePage, content: string] }>();
const host = ref<HTMLElement>();
const error = ref('');
let root: Root | undefined;
let observer: MutationObserver | undefined;
let version = '';
let initialData: ExcalidrawInitialDataState;

// Ignore selection, cursor and viewport events. Save edits synchronously so
// switching pages or hiding the window can flush the latest stroke.
const save: NonNullable<ExcalidrawProps['onChange']> = (elements, state, files) => {
  if (state.isLoading) return;
  const next = hashElementsVersion(elements) + ':' + state.viewBackgroundColor + ':' + Object.keys(files).length;
  if (version === next) return;
  const first = !version;
  version = next;
  if (first && !elements.length) return;
  const visible = getNonDeletedElements(elements);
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
  observer?.disconnect();
  root?.unmount();
});
</script>

<template>
  <p v-if="error" role="alert">{{ error }}</p>
  <section ref="host" class="knote-whiteboard" aria-label="Pizarra de dibujo y diagramas" />
</template>

<style scoped>
.knote-whiteboard {
  flex: 1;
  min-height: 0;
  isolation: isolate;
  overflow: hidden;
  border: 1px solid var(--balsa-role-border);
  border-radius: .75rem;
}
</style>
