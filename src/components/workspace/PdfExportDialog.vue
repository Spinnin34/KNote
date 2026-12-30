<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { Check, Download, RotateCw } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import ColorPicker from '@/components/ui/ColorPicker.vue';
import Icon from '@/components/ui/Icon.vue';
import Modal from '@/components/ui/Modal.vue';
import Spinner from '@/components/ui/Spinner.vue';
import SegmentedChoice from '@/components/workspace/SegmentedChoice.vue';
import type { PageEntry, WorkspacePage } from '@/domain/workspace/types';
import type { PagePdf, PdfCover, PdfSize } from '@/lib/pdf-export';

const props = defineProps<{ page: WorkspacePage | null; entry?: PageEntry | null; childTitles?: string[] }>();
const open = defineModel<boolean>({ required: true });

const COVERS: { id: PdfCover; label: string }[] = [{ id: 'band', label: 'Cabecera' }, { id: 'full', label: 'Portada' }, { id: 'plain', label: 'Sencilla' }];
const PAPERS: { id: PdfSize; label: string }[] = [{ id: 'A4', label: 'A4' }, { id: 'LETTER', label: 'Carta' }];
const COLORS = ['#e81c2d', '#e76624', '#d08a1f', '#1fa35f', '#338ced', '#7a63e6', '#d95ba8'];
const STORAGE = 'knote-pdf-export', MOST_PAGES = 24;

function remembered(): { cover: PdfCover; size: PdfSize; source: boolean } {
  let saved: Record<string, unknown> = {};
  try { saved = JSON.parse(localStorage.getItem(STORAGE) ?? '{}') as Record<string, unknown> ?? {}; } catch { /* Without storage it starts as new. */ }
  return { cover: COVERS.find((item) => item.id === saved.cover)?.id ?? 'band', size: PAPERS.find((item) => item.id === saved.size)?.id ?? 'A4', source: saved.source !== false };
}
const start = remembered();
const cover = ref(start.cover), size = ref(start.size), source = ref(start.source), outline = ref(false), details = ref(true), accent = ref(COLORS[0]);
const has = ref({ titles: false, details: false });
watch([cover, size, source], () => { try { localStorage.setItem(STORAGE, JSON.stringify({ cover: cover.value, size: size.value, source: source.value })); } catch { /* It only forgets the choice. */ } });

const pdf = shallowRef<PagePdf | null>(null);
const pages = shallowRef<string[]>([]);
const total = ref(0);
const working = ref(false);
const failure = ref('');
let job: AbortController | undefined;
let timer: number | undefined;
let library: typeof import('@/lib/pdf-export') | undefined;
const exam = computed(() => Boolean(props.page?.content.includes('data-knote-component="question"')));

async function build(): Promise<void> {
  const { page, entry } = props;
  job?.abort();
  if (!open.value || !page) return;
  const own = job = new AbortController();
  working.value = true;
  failure.value = '';
  try {
    library ??= await import('@/lib/pdf-export');
    const copy = JSON.parse(JSON.stringify({ page, entry: entry ?? undefined })) as { page: WorkspacePage; entry?: PageEntry };
    const made = await library.makePagePdf(copy.page, copy.entry, { cover: cover.value, size: size.value, accent: accent.value, outline: outline.value, details: details.value, source: source.value, children: props.childTitles });
    if (own.signal.aborted) return;
    pdf.value = made;
    const drawn: string[] = [];
    const { drawPages } = await import('@/lib/pdf/preview');
    await drawPages(made.data, { width: 460, most: MOST_PAGES, signal: own.signal, page: (canvas, _number, count) => {
      drawn.push(canvas.toDataURL('image/jpeg', .9));
      total.value = count;
      // The previous preview stays until the first page of the new one is there.
      pages.value = [...drawn];
    } });
  } catch (cause) {
    if (own.signal.aborted) return;
    pdf.value = null;
    failure.value = cause instanceof Error && cause.message ? cause.message : 'No se pudo preparar el PDF. Vuelve a intentarlo.';
  } finally { if (job === own) working.value = false; }
}
function later(): void {
  // What is on screen is no longer what would be downloaded.
  pdf.value = null;
  working.value = true;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => { void build(); }, 180);
}
watch(open, async (visible) => {
  window.clearTimeout(timer);
  job?.abort();
  pages.value = [];
  pdf.value = null;
  failure.value = '';
  total.value = 0;
  if (!visible || !props.page) return;
  working.value = true;
  try {
    library ??= await import('@/lib/pdf-export');
    accent.value = library.pdfAccent(props.page);
    has.value = library.pdfHas(props.page, props.entry ?? undefined);
    outline.value = false;
    details.value = true;
  } catch { /* Building it says what went wrong. */ }
  later();
}, { immediate: true });
watch([cover, size, source, outline, details, accent], () => { if (open.value) later(); });
onBeforeUnmount(() => { window.clearTimeout(timer); job?.abort(); });

function download(close: () => void): void {
  if (!pdf.value || !library) return;
  library.savePdf(pdf.value);
  close();
}
</script>

<template>
  <Modal id="pdf-export-dialog" v-model="open" title="Exportar a PDF" :description="(entry ?? page)?.title || 'Sin título'" variant="glass" size="lg" close-label="Cerrar exportación">
    <div class="knote-pdf-export">
      <div class="knote-pdf-preview" :aria-busy="working" role="region" aria-label="Vista previa" tabindex="0">
        <div v-if="failure" class="knote-pdf-state" role="alert">
          <p>{{ failure }}</p>
          <Button variant="soft" color="neutral" size="sm" :prefix-icon="RotateCw" @click="later">Volver a intentar</Button>
        </div>
        <template v-else>
          <img v-for="(image, index) in pages" :key="index" :src="image" :alt="`Página ${index + 1}`" :data-old="!pdf || undefined">
          <p v-if="total > pages.length && pages.length >= MOST_PAGES" class="knote-pdf-rest">Y {{ total - pages.length }} páginas más en el archivo.</p>
          <div v-if="!pages.length" class="knote-pdf-state"><Spinner label="Preparando la vista previa" /></div>
        </template>
      </div>

      <div class="knote-pdf-options">
        <div class="knote-pdf-option"><span>Inicio</span><SegmentedChoice label="Inicio del documento" :options="COVERS" :value="cover" @change="cover = $event" /></div>
        <div class="knote-pdf-option"><span>Papel</span><SegmentedChoice label="Tamaño del papel" :options="PAPERS" :value="size" @change="size = $event" /></div>
        <div class="knote-pdf-option">
          <span>Color</span>
          <div class="knote-pdf-colors" role="group" aria-label="Color del documento">
            <button v-for="color in COLORS" :key="color" type="button" :style="{ backgroundColor: color }" :aria-label="'Color ' + color" :aria-pressed="accent === color" @click="accent = color"><Icon v-if="accent === color" :icon="Check" size="xs" /></button>
            <ColorPicker id="pdf-export-color" v-model="accent" label="Otro color" accessible-label="Elegir otro color" label-position="inside" size="sm" variant="glass" rounded="full" :data-custom="!COLORS.includes(accent) || undefined" />
          </div>
        </div>
        <Checkbox v-if="has.titles" id="pdf-export-outline" v-model="outline" size="sm" label="Índice" hint="Los títulos con su página, al principio." />
        <Checkbox v-if="has.details" id="pdf-export-details" v-model="details" size="sm" label="Texto de cada entrada" hint="Después de la tabla, lo escrito dentro de cada una." />
        <Checkbox v-if="!entry && page?.type !== 'folder'" id="pdf-export-source" v-model="source" size="sm" label="Se puede volver a editar"
          :hint="pdf?.withoutSource ? 'Las imágenes pesan demasiado: este PDF irá sin copia editable.' : 'Guarda la página dentro del PDF: al importarlo en KNote vuelve igual.' + (exam ? ' Los exámenes van sin las soluciones.' : '')" />
        <p v-if="pdf?.missing" class="knote-pdf-missing" role="status">{{ pdf.missing === 1 ? 'Una imagen no se puede abrir desde aquí: en su lugar va su enlace.' : `${pdf.missing} imágenes no se pueden abrir desde aquí: en su lugar va su enlace.` }}</p>
      </div>
    </div>
    <template #footer="{ close }">
      <span class="knote-pdf-count" role="status">{{ working ? 'Preparando…' : total ? `${total} ${total === 1 ? 'página' : 'páginas'}` : '' }}</span>
      <Button variant="soft" color="neutral" size="sm" @click="close">Cancelar</Button>
      <Button variant="solid" color="primary" size="sm" :prefix-icon="Download" :disabled="!pdf" @click="download(close)">Descargar PDF</Button>
    </template>
  </Modal>
</template>

<style>
#pdf-export-dialog { max-width: 56rem; }
.knote-pdf-export { display: grid; grid-template-columns: minmax(0, 1fr) 17.8rem; gap: 1.25rem; }
.knote-pdf-preview { position: relative; display: flex; height: min(34rem, calc(100dvh - 15rem)); flex-direction: column; gap: .8rem; overflow-y: auto; padding: .9rem; border-radius: 1rem; background: color-mix(in oklab, var(--balsa-role-background) 62%, transparent); scrollbar-width: thin; overscroll-behavior: contain; }
.knote-pdf-preview:focus-visible { outline: 2px solid color-mix(in oklab, var(--balsa-role-focus-ring) 70%, transparent); outline-offset: 1px; }
.knote-pdf-preview img { display: block; width: 100%; max-width: 27rem; margin-inline: auto; border-radius: .3rem; outline: 1px solid rgb(128 128 134 / .3); outline-offset: -1px; box-shadow: 0 6px 24px rgb(0 0 0 / .28); transition: opacity 160ms ease; }
.knote-pdf-preview img[data-old] { opacity: .45; }
.knote-pdf-state { display: grid; margin: auto; justify-items: center; gap: .8rem; max-width: 20rem; color: var(--balsa-role-secondary); font-size: .84rem; line-height: 1.5; text-align: center; }
.knote-pdf-missing { margin: 0; color: var(--balsa-role-secondary); font-size: .8rem; line-height: 1.45; }
.knote-pdf-state p, .knote-pdf-rest { margin: 0; }
.knote-pdf-rest { color: var(--balsa-role-secondary); font-size: .8rem; text-align: center; }
.knote-pdf-options { display: flex; min-width: 0; flex-direction: column; gap: 1.1rem; }
.knote-pdf-option { display: grid; gap: .45rem; }
.knote-pdf-option > span { font-size: .82rem; font-weight: 560; }
.knote-pdf-option .knote-segmented { width: 100%; }
.knote-pdf-colors { display: flex; flex-wrap: wrap; gap: .45rem; }
.knote-pdf-colors > button { display: grid; width: 1.6rem; height: 1.6rem; place-items: center; border-radius: 50%; color: #fff; cursor: pointer; transition: transform 140ms ease; }
.knote-pdf-colors > button:active { transform: scale(.92); }
.knote-pdf-colors > button:focus-visible { outline: 2px solid var(--balsa-role-focus-ring); outline-offset: 2px; }
.knote-pdf-colors [data-balsa="color-picker"] { width: 1.6rem; min-width: 1.6rem; height: 1.6rem; }
.knote-pdf-colors [data-balsa-color-picker-trigger] { width: 1.6rem; height: 1.6rem; min-height: 1.6rem; padding: 0; border: 0; border-radius: 50%; }
.knote-pdf-colors [data-balsa-color-picker-trigger] > span:not(.sr-only) { display: none; }
.knote-pdf-colors :not([data-custom]) > [data-balsa-color-picker-trigger] { background: conic-gradient(from 210deg, #ff5a5f, #f5b83d, #35c26b, #3aa0f3, #8f6bf0, #f062ab, #ff5a5f) !important; }
.knote-pdf-colors [data-custom] > [data-balsa-color-picker-trigger] { box-shadow: 0 0 0 2px var(--balsa-role-surface), 0 0 0 4px var(--balsa-role-foreground); }
.knote-pdf-count { margin-inline-end: auto; align-self: center; color: var(--balsa-role-secondary); font-size: .8rem; font-variant-numeric: tabular-nums; }
@media (max-width: 760px) {
  .knote-pdf-export { grid-template-columns: minmax(0, 1fr); }
  .knote-pdf-preview { height: 42dvh; }
  .knote-pdf-colors > button, .knote-pdf-colors [data-balsa="color-picker"], .knote-pdf-colors [data-balsa-color-picker-trigger] { width: 2.1rem; height: 2.1rem; }
}
@media (prefers-reduced-motion: reduce) { .knote-pdf-preview img, .knote-pdf-colors > button { transition: none; } }
</style>
