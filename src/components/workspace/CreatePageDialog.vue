<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Attachment from '@/components/ui/Attachment.vue';
import type { ImportedPdf } from '@/lib/pdf-import';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Modal from '@/components/ui/Modal.vue';
import Progress from '@/components/ui/Progress.vue';
import Select from '@/components/ui/Select.vue';
import { compareByPageOrder } from '@/domain/workspace/page-order';
import Tabs from '@/components/ui/Tabs.vue';
import type { NewPageKind } from '@/domain/workspace/calendar-pages';
import type { PageType, WorkspacePage } from '@/domain/workspace/types';
import { CalendarDays, Code2, Presentation, FileText, FileUp, Folder, LayoutDashboard, ListTodo, Plus, Table2 } from '@lucide/vue';

const props = defineProps<{
  pages: WorkspacePage[];
  pageTypeLabel: (type: PageType) => string;
}>();
const parentId = defineModel<string | null>('parentId', { required: true });
// Every folder is listed with its path so it is always clear where the new page will live.
const locationOptions = computed(() => {
  const folders = props.pages.filter((page) => page.type === 'folder').sort(compareByPageOrder);
  const pathOf = (folder: WorkspacePage): string => {
    const names: string[] = [];
    let cursor: WorkspacePage | undefined = folder;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      names.unshift(cursor.title || 'Sin título');
      const parent: string | null = cursor.parentId;
      cursor = parent ? folders.find((candidate) => candidate.id === parent) : undefined;
    }
    return names.join(' / ');
  };
  return [
    { label: 'Privado (sin carpeta)', value: '' },
    ...folders.map((folder) => ({ label: pathOf(folder), value: folder.id })).sort((left, right) => left.label.localeCompare(right.label, 'es')),
  ];
});
const locationValue = computed({
  get: () => parentId.value && props.pages.some((page) => page.id === parentId.value && page.type === 'folder') ? parentId.value : '',
  set: (value: string) => { parentId.value = value || null; },
});
const isOpen = defineModel<boolean>({ required: true });
const title = defineModel<string>('title', { required: true });
const pageType = defineModel<NewPageKind>('pageType', { required: true });
const emit = defineEmits<{ submit: [close?: () => void]; importPdf: [document: ImportedPdf] }>();
const importMode = ref(false);
const selectedType = computed({
  get: () => importMode.value ? 'pdf' : pageType.value,
  set: (value: string) => {
    importMode.value = value === 'pdf';
    if (value !== 'pdf') pageType.value = value as NewPageKind;
  },
});
const files = ref<readonly File[]>([]);
const preserveLayout = ref(false);
const progress = ref('');
const share = ref<number | null>(null);
const password = ref('');
const wrongPassword = ref(false);
/** Set while a protected file waits for its password. */
const unlock = ref<((value: string) => void) | null>(null);
const failure = ref('');
let controller: AbortController | undefined;
function resetImport() {
  controller?.abort();
  controller = undefined;
  progress.value = '';
  share.value = null;
  unlock.value = null;
  password.value = '';
  failure.value = '';
  files.value = [];
  preserveLayout.value = false;
}
watch(isOpen, () => { resetImport(); importMode.value = false; }, { flush: 'sync' });
watch(importMode, resetImport);
watch(files, () => { failure.value = ''; });
onBeforeUnmount(resetImport);

function askPassword(wrong: boolean): Promise<string> {
  wrongPassword.value = wrong;
  password.value = '';
  return new Promise((resolve) => {
    unlock.value = resolve;
    void nextTick(() => document.getElementById('import-pdf-password')?.focus());
  });
}
function sendPassword(): void {
  if (!password.value || !unlock.value) return;
  const open = unlock.value;
  unlock.value = null;
  open(password.value);
  password.value = '';
}

async function convertPdf() {
  const file = files.value[0];
  if (!file || controller) return;
  const request = new AbortController();
  controller = request;
  progress.value = 'Abriendo PDF…';
  failure.value = '';
  try {
    const { importPdf } = await import('@/lib/pdf-import');
    await importPdf(file, request.signal, { preserveLayout: preserveLayout.value, liftTitle: !title.value.trim(), password: askPassword },
      (current, total) => { progress.value = `Convirtiendo página ${current} de ${total}`; share.value = (current - 1) / total * 100; },
      (result) => emit('importPdf', result));
  } catch (error) {
    if (!request.signal.aborted) failure.value = error instanceof Error ? error.message : 'No se pudo importar el PDF.';
  } finally {
    if (controller === request) { controller = undefined; progress.value = ''; share.value = null; unlock.value = null; password.value = ''; }
  }
}

const createTypeTabs = [
  { id: 'doc', label: 'Documento', icon: FileText },
  { id: 'whiteboard', label: 'Pizarra', icon: Presentation },
  { id: 'code', label: 'Código', icon: Code2 },
  { id: 'board', label: 'Tablero', icon: LayoutDashboard },
  { id: 'database', label: 'Tabla', icon: Table2 },
  { id: 'calendar', label: 'Calendario', icon: CalendarDays },
  { id: 'tasks', label: 'Tareas', icon: ListTodo },
  { id: 'folder', label: 'Carpeta', icon: Folder },
  { id: 'pdf', label: 'Importar PDF', icon: FileUp },
];

function submitPage(close?: () => void): void {
  if (importMode.value && unlock.value) sendPassword();
  else if (importMode.value) void convertPdf();
  else emit('submit', close);
}
</script>

<template>
  <Modal id="create-page-dialog" v-model="isOpen" title="Crear una página" description="Elige el tipo y el lugar donde se guardará." presentation="dialog" variant="surface" size="lg" close-label="Cerrar creación de página">
    <div class="knote-create-form">
      <Input id="new-page-name" v-model="title" label="Nombre de la página" :placeholder="importMode ? 'Título del documento' : 'Ej. Ideas para el proyecto'" size="md" variant="surface" @keydown.enter.prevent="submitPage()" />
      <div class="knote-create-type-label"><span>Tipo de página</span></div>
      <Tabs id="new-page-type-tabs" v-model="selectedType" :items="createTypeTabs" label="Tipo de página" type="segmented" variant="surface" size="sm" class="knote-create-tabs">
        <template #pdf>
          <Attachment id="import-pdf-file" v-model="files" label="Archivo PDF" accept=".pdf,application/pdf" :max-size="32 * 1024 * 1024" :disabled="Boolean(progress)" hint="Hasta 32 MB. Se recuperan el texto con formato, las listas, las tablas, los recuadros y las imágenes. Los que exportaste desde KNote vuelven tal como eran." />
          <Checkbox v-if="!progress" id="import-pdf-layout" class="knote-import-option" v-model="preserveLayout" label="Guardar una vista de referencia de cada página" size="sm" />
          <div v-if="unlock" class="knote-import-option"><Input id="import-pdf-password" v-model="password" type="password" label="Contraseña del PDF" autocomplete="off" size="md" variant="surface"
            :status="wrongPassword ? 'unvalidated' : 'default'" :status-message="wrongPassword ? 'Esa contraseña no lo abre.' : undefined" hint="Solo se usa para abrirlo; no se guarda." @keydown.enter.prevent.stop="sendPassword" /></div>
          <Progress v-else-if="progress" class="knote-import-option" :label="progress" :value="share" :show-value="false" indeterminate-label="Abriendo el archivo" color="primary" size="sm" />
          <p v-if="failure" class="knote-cloud-inline-error" role="alert">{{ failure }}</p>
        </template>
        <template #doc>Una página abierta para notas, ideas y texto.</template>
        <template #whiteboard>Conecta figuras con flechas, dibuja a mano y añade cuadros de texto.</template>
        <template #code>Un editor Python local con ejecución y análisis integrados.</template>
        <template #board>Un tablero con tareas agrupadas por estado.</template>
        <template #database>Elementos con los mismos datos, en tabla, tablero, galería, calendario o gráficos.</template>
        <template #calendar>Una tabla que se abre como calendario: arrastra los eventos de un día a otro.</template>
        <template #tasks>Una lista breve de pasos y objetivos.</template>
        <template #folder>Una rama para agrupar páginas y proyectos.</template>
      </Tabs>
      <div class="knote-create-location">
        <Select id="new-page-location" :model-value="locationValue" label="Ubicación" :hint="locationValue ? 'La página se creará dentro de esta carpeta.' : 'Se guardará en Privado, fuera de las carpetas.'" :options="locationOptions" size="md" variant="surface" @update:model-value="(value) => locationValue = String(value)" />
      </div>
    </div>
    <template #footer="{ close }">
      <Button variant="soft" color="neutral" @click="close">Cancelar</Button>
      <Button :prefix-icon="importMode ? FileUp : Plus" :loading="Boolean(progress) && !unlock" :disabled="importMode && (unlock ? !password : !files.length || Boolean(progress))" @click="submitPage(close)">{{ unlock ? 'Abrir' : importMode ? 'Importar documento' : 'Crear página' }}</Button>
    </template>
  </Modal>
</template>
