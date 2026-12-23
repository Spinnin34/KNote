<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Copy, Download, Image as ImageIcon, Link2, LockKeyhole, Globe2, RotateCw } from '@lucide/vue';
import Badge from '@/components/ui/Badge.vue';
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
const noun = computed(() => isDocument.value ? 'documento' : isWhiteboard.value ? 'pizarra' : 'página');
const Noun = computed(() => isDocument.value ? 'Documento' : isWhiteboard.value ? 'Pizarra' : 'Página');
const canReadShare = computed(() => props.modelValue && !props.guest && props.signedIn && props.cloudActive && Boolean(props.page));
const contentNote = computed(() => {
  switch (props.page?.type) {
    case 'folder': return 'El enlace muestra los nombres de todas las páginas de la carpeta. Solo se pueden abrir las que también publiques.';
    case 'board': case 'database': return 'El enlace muestra todas las tareas, con su contenido y todas sus propiedades, aunque uses filtros u ocultes columnas.';
    case 'calendar': return 'El enlace muestra todos los eventos con su contenido.';
    case 'tasks': return 'El enlace muestra todos los pasos con su contenido.';
    default: return '';
  }
});
const canPublish = computed(() => canReadShare.value && share.value?.published === false && props.saveState === 'saved' && !busy.value);
const status = computed(() => {
  if (!props.cloudActive) return 'Nube no disponible';
  if (share.value) return published.value ? (isDocument.value ? 'Publicado' : 'Publicada') : (isDocument.value ? 'Privado' : 'Privada');
  return busy.value ? 'Consultando…' : 'Sin comprobar';
});
const publishedTitle = computed(() => `${Noun.value} ${isDocument.value ? 'publicado' : 'publicada'}`);
let requestVersion = 0;

async function refresh(): Promise<void> {
  const version = ++requestVersion;
  const pageId = props.page?.id;
  share.value = null;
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
onBeforeUnmount(() => { requestVersion += 1; });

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
    try {
      await navigator.clipboard.writeText(result.url);
      if (version === requestVersion) emit('notify', publishedTitle.value, `El enlace se copió. Puedes volver a ${isDocument.value ? 'ponerlo' : 'ponerla'} en privado cuando quieras.`);
    } catch {
      if (version === requestVersion) emit('notify', publishedTitle.value, 'El enlace ya está activo. Cópialo desde el campo que aparece aquí.', 'info');
    }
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
    if (version === requestVersion) emit('notify', 'Enlace copiado', `Cualquiera que tenga este enlace podrá ${isDocument.value ? 'leer el' : 'ver la'} ${noun.value}.`);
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
    emit('notify', `${Noun.value} ${isDocument.value ? 'privado' : 'privada'}`, `El enlace anterior ya no permite ${isDocument.value ? 'abrirlo' : 'abrirla'}.`);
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
    :title="'Compartir ' + noun"
    :description="guest ? 'Consulta quién edita contigo o descarga una copia.' : 'Invita a otras personas a editar, publica un enlace de solo lectura o descarga una copia.'"
    variant="glass"
    size="md"
    close-label="Cerrar opciones de publicación"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="knote-share-state">
      <Badge v-if="signedIn && page && !guest" :color="!cloudActive || !share ? 'warning' : published ? 'success' : 'info'" variant="outline" size="sm">
        <Icon v-if="share" :icon="published ? Globe2 : LockKeyhole" size="xs" />
        {{ status }}
      </Badge>
      <strong>{{ page?.title || 'Sin título' }}</strong>
    </div>

    <slot name="people" />
    <hr v-if="$slots.people && !guest" class="knote-share-divider">

    <p v-if="page?.type === 'database' || page?.type === 'board'" class="knote-cloud-dialog-note">El PDF incluye la tabla completa y el documento de cada tarea.</p>
    <p v-if="isWhiteboard && published" class="knote-cloud-dialog-note">Quien abra el enlace verá siempre la última versión sincronizada y podrá moverse y hacer zoom, pero no editar.</p>
    <p v-if="!signedIn" class="knote-cloud-dialog-note">Inicia sesión para sincronizar y publicar páginas. Tus cambios locales se conservan.</p>
    <p v-else-if="!cloudActive" class="knote-cloud-dialog-note">No se puede comprobar la publicación ni crear enlaces hasta recuperar la conexión con la nube. Tus cambios locales se conservan.</p>
    <p v-else-if="!guest && saveState !== 'saved' && share && !published" class="knote-cloud-dialog-note">Espera a que los cambios estén sincronizados antes de publicar.</p>

    <p v-if="signedIn && cloudActive && contentNote && !guest" class="knote-cloud-dialog-note">{{ contentNote }}</p>

    <div v-if="published && url" class="knote-share-link">
      <span>Enlace público</span>
      <a :href="url" target="_blank" rel="noopener noreferrer">{{ url }}</a>
      <Button variant="soft" color="neutral" size="sm" :prefix-icon="Copy" :disabled="busy" @click="copy">Copiar enlace</Button>
    </div>
    <p v-else-if="published" class="knote-cloud-dialog-note">{{ isDocument ? 'El' : 'La' }} {{ noun }} sigue {{ isDocument ? 'publicado' : 'publicada' }}. El enlace actual no se puede copiar desde KNote, pero puedes revocarlo.</p>
    <p v-if="error" class="knote-cloud-inline-error" role="alert">{{ error }}</p>

    <template #footer>
      <Button v-if="!signedIn" variant="solid" color="primary" :prefix-icon="Link2" @click="emit('signIn')">Iniciar sesión</Button>
      <Button v-else-if="canReadShare && !share && error" variant="soft" color="neutral" :prefix-icon="RotateCw" @click="refresh">Volver a comprobar</Button>
      <Button v-else-if="published" variant="soft" color="destructive" :loading="busy" :disabled="busy" @click="unpublish">Poner en privado</Button>
      <Button v-else-if="!guest" variant="solid" color="primary" :prefix-icon="Globe2" :loading="busy" :disabled="!canPublish" @click="publish">Publicar y copiar enlace</Button>
      <Button v-if="page" variant="outline" color="neutral" :prefix-icon="isWhiteboard ? ImageIcon : Download" :loading="exporting" :disabled="exporting" @click="exportPdf">{{ isWhiteboard ? 'Descargar PNG' : 'Exportar PDF' }}</Button>
    </template>
  </Modal>
</template>
