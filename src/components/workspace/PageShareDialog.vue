<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Check, CloudOff, Copy, Download, ExternalLink, Image as ImageIcon, LogIn, LockKeyhole, Globe, RotateCw, UsersRound } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import Modal from '@/components/ui/Modal.vue';
import type { WorkspacePage } from '@/domain/workspace/types';
import { fetchCloudShare, publishCloudPage, unpublishCloudPage } from '@/lib/cloud-workspace-api';

const props = defineProps<{
  modelValue: boolean;
  page: WorkspacePage | null;
  childTitles?: string[];
  signedIn: boolean;
  /** The page belongs to someone else: only they can publish it. */
  guest?: boolean;
  cloudActive: boolean;
  saveState: 'saved' | 'saving' | 'pending' | 'conflict' | 'error';
}>();
const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  signIn: [];
  notify: [title: string, description: string, color?: 'success' | 'info' | 'warning' | 'destructive'];
}>();

const share = ref<{ published: boolean; url: string | null } | null>(null);
const published = computed(() => share.value?.published === true);
const url = computed(() => share.value?.url ?? null);
const busy = ref(false);
const exporting = ref(false);
async function exportPdf() {
  if (!props.page || exporting.value) return;
  exporting.value = true;
  const page = props.page;
  try {
    if (page.type === 'whiteboard') {
      const { downloadWhiteboardPng } = await import('@/lib/whiteboard-export');
      await downloadWhiteboardPng(page);
    } else {
      const { downloadPagePdf } = await import('@/lib/pdf-export');
      await downloadPagePdf(page, undefined, props.childTitles);
    }
  } catch (cause) {
    emit('notify', isWhiteboard.value ? 'No se pudo exportar la imagen' : 'No se pudo exportar el PDF', cause instanceof Error ? cause.message : 'Vuelve a intentarlo.', 'warning');
  } finally { exporting.value = false; }
}
const error = ref('');
const isWhiteboard = computed(() => props.page?.type === 'whiteboard');
const isDocument = computed(() => props.page?.type === 'doc');
const noun = computed(() => isDocument.value ? 'documento' : isWhiteboard.value ? 'pizarra' : props.page?.type === 'folder' ? 'carpeta' : 'página');
const canReadShare = computed(() => props.modelValue && !props.guest && props.signedIn && props.cloudActive && Boolean(props.page));
/** What people with the link get to see. It matters most before publishing. */
const contentNote = computed(() => {
  switch (props.page?.type) {
    case 'whiteboard': return 'Quien abra el enlace verá siempre la última versión, sin poder editarla.';
    case 'folder': return 'Se verán los nombres de todas sus páginas, pero solo se podrán abrir las que también publiques.';
    case 'board': case 'database': return 'Se verán todas las tareas con su contenido y sus propiedades, también lo que ocultes con filtros.';
    case 'calendar': return 'Se verán todos los eventos con su contenido.';
    case 'tasks': return 'Se verán todos los pasos con su contenido.';
    default: return '';
  }
});
const canPublish = computed(() => canReadShare.value && share.value?.published === false && props.saveState === 'saved' && !busy.value);
const status = computed(() => {
  if (share.value) return published.value ? (isDocument.value ? 'Publicado' : 'Publicada') : (isDocument.value ? 'Privado' : 'Privada');
  return busy.value ? 'Consultando…' : 'Sin comprobar';
});
const linkNote = computed(() => {
  if (!share.value) return busy.value ? 'Un momento…' : 'No sabemos si hay un enlace público activo.';
  if (published.value) return url.value ? 'Cualquiera con el enlace puede leer, sin cuenta.' : 'El enlace sigue activo, pero ya no se puede copiar desde aquí.';
  if (props.saveState !== 'saved') return 'Podrás publicar en cuanto se guarden los cambios.';
  return 'Nadie puede entrar con un enlace.';
});
const copied = ref(false);
let copiedTimer: number | undefined;
function showCopied(): void {
  copied.value = true;
  window.clearTimeout(copiedTimer);
  copiedTimer = window.setTimeout(() => { copied.value = false; }, 2_000);
}
let requestVersion = 0;

async function refresh(): Promise<void> {
  const version = ++requestVersion;
  const pageId = props.page?.id;
  share.value = null;
  copied.value = false;
  error.value = '';
  busy.value = Boolean(pageId && canReadShare.value);
  if (!pageId || !canReadShare.value) return;
  try {
    const result = await fetchCloudShare(pageId);
    if (version === requestVersion) share.value = result;
  } catch (cause) {
    if (version === requestVersion) error.value = cause instanceof Error ? cause.message : 'No se pudo consultar el estado del enlace.';
  } finally {
    if (version === requestVersion) busy.value = false;
  }
}

watch(() => [props.modelValue, props.page?.id, props.signedIn, props.cloudActive] as const, () => { void refresh(); }, { immediate: true });
onBeforeUnmount(() => { requestVersion += 1; window.clearTimeout(copiedTimer); });

async function publish(): Promise<void> {
  const page = props.page;
  if (!page || !canPublish.value) return;
  const version = ++requestVersion;
  busy.value = true;
  error.value = '';
  try {
    const result = await publishCloudPage(page.id);
    if (version !== requestVersion) return;
    share.value = result;
    // Without permission to copy, the link that has just appeared still can be.
    await navigator.clipboard.writeText(result.url).then(() => { if (version === requestVersion) showCopied(); }, () => undefined);
  } catch (cause) {
    if (version === requestVersion) {
      share.value = null;
      error.value = cause instanceof Error ? cause.message : `No se pudo publicar ${isDocument.value ? 'el' : 'la'} ${noun.value}.`;
    }
  } finally {
    if (version === requestVersion) busy.value = false;
  }
}

async function copy(): Promise<void> {
  if (!url.value || !canReadShare.value) return;
  const version = requestVersion;
  try {
    await navigator.clipboard.writeText(url.value);
    if (version === requestVersion) showCopied();
  } catch {
    if (version === requestVersion) error.value = 'No se pudo acceder al portapapeles. Selecciona y copia el enlace manualmente.';
  }
}

async function unpublish(): Promise<void> {
  if (!props.page || !canReadShare.value || !published.value || busy.value) return;
  const version = ++requestVersion;
  busy.value = true;
  error.value = '';
  try {
    await unpublishCloudPage(props.page.id);
    if (version !== requestVersion) return;
    share.value = { published: false, url: null };
  } catch (cause) {
    if (version === requestVersion) {
      share.value = null;
      error.value = cause instanceof Error ? cause.message : 'No se pudo poner en privado.';
    }
  } finally {
    if (version === requestVersion) busy.value = false;
  }
}
</script>

<template>
  <Modal
    id="page-share-dialog"
    :model-value="modelValue"
    :title="guest ? 'Personas en ' + (isDocument ? 'este documento' : 'esta ' + noun) : 'Compartir ' + noun"
    :description="page?.title || 'Sin título'"
    variant="glass"
    size="md"
    close-label="Cerrar opciones de publicación"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-if="!signedIn" class="knote-share-empty">
      <Icon :icon="UsersRound" size="lg" />
      <strong>Inicia sesión para compartir</strong>
      <p>Con tu cuenta puedes invitar a otras personas a editar y publicar enlaces. Lo que tienes en este dispositivo se conserva.</p>
      <Button variant="solid" color="primary" size="sm" :prefix-icon="LogIn" @click="emit('signIn')">Iniciar sesión</Button>
    </div>
    <div v-else-if="!cloudActive" class="knote-share-empty">
      <Icon :icon="CloudOff" size="lg" />
      <strong>Sin conexión con la nube</strong>
      <p>No se puede invitar ni publicar hasta recuperarla. Tus cambios se conservan en este dispositivo.</p>
    </div>

    <template v-else>
      <slot name="people" />

      <section v-if="!guest" class="knote-share-public" :data-published="published || undefined" aria-label="Enlace público">
        <div class="knote-share-row">
          <span class="knote-share-glyph" aria-hidden="true"><Icon :icon="published ? Globe : LockKeyhole" size="sm" /></span>
          <div>
            <strong>Enlace público<span class="knote-share-status">{{ status }}</span></strong>
            <p>{{ linkNote }}</p>
          </div>
          <Button v-if="!share && error" variant="soft" color="neutral" size="sm" :prefix-icon="RotateCw" @click="refresh">Volver a comprobar</Button>
          <Button v-else-if="published" variant="soft" color="neutral" size="sm" :loading="busy" :disabled="busy" @click="unpublish">Poner en privado</Button>
          <Button v-else variant="soft" color="neutral" size="sm" :loading="busy" :disabled="!canPublish" title="Crea el enlace y lo copia" @click="publish">Publicar</Button>
        </div>
        <div v-if="published && url" class="knote-share-link">
          <a :href="url" target="_blank" rel="noopener noreferrer" title="Abrir en otra pestaña"><span>{{ url.replace(/^https?:\/\//, '') }}</span><Icon :icon="ExternalLink" size="sm" /></a>
          <Button variant="solid" color="neutral" size="sm" :prefix-icon="copied ? Check : Copy" :disabled="busy" aria-label="Copiar enlace público" @click="copy">{{ copied ? 'Copiado' : 'Copiar' }}</Button>
        </div>
        <p v-if="error" class="knote-share-error" role="alert">{{ error }}</p>
        <p v-if="contentNote && share" class="knote-share-note">{{ contentNote }}</p>
      </section>
    </template>

    <template #footer>
      <Button v-if="page" variant="soft" color="neutral" size="sm" :prefix-icon="isWhiteboard ? ImageIcon : Download" :loading="exporting" :disabled="exporting"
        :title="page.type === 'database' || page.type === 'board' ? 'Incluye la tabla completa y el documento de cada tarea' : undefined" @click="exportPdf">{{ isWhiteboard ? 'Descargar PNG' : 'Exportar PDF' }}</Button>
      <Button variant="solid" color="neutral" size="sm" @click="emit('update:modelValue', false)">Listo</Button>
    </template>
  </Modal>
</template>
