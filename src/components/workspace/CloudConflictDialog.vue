<script setup lang="ts">
import { computed } from 'vue';
import Button from '@/components/ui/Button.vue';
import Modal from '@/components/ui/Modal.vue';
import { compareLines, pageLines, taskLines } from '@/domain/workspace/compare-versions';
import { normalizePages, normalizeTodayTasks } from '@/domain/workspace/normalizers';
import type { WorkspacePage } from '@/domain/workspace/types';
import type { CloudConflict } from '@/lib/cloud-workspace-api';

const props = defineProps<{
  modelValue: boolean;
  conflict: CloudConflict | null;
  /** The page as it is on this device, when something was written in it after the conflict. */
  current?: WorkspacePage | null;
  total: number;
  busy?: boolean;
  ago: (timestamp: number) => string;
}>();
const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  choose: [choice: 'cloud' | 'local' | 'both'];
}>();

const readPage = (value: unknown) => normalizePages(value ? [value] : [])[0] ?? null;
const isPage = computed(() => props.conflict?.kind === 'page');
const cloud = computed(() => isPage.value ? readPage(props.conflict?.cloudVersion) : null);
const local = computed(() => isPage.value ? props.current ?? readPage(props.conflict?.localVersion) : null);
const title = computed(() => (local.value ?? cloud.value)?.title || 'Sin título');
const readTasks = (value: unknown) => taskLines(normalizeTodayTasks((value as { todayTasks?: unknown } | null)?.todayTasks ?? []));
const compared = computed(() => {
  if (!props.modelValue || !props.conflict) return null;
  if (!isPage.value) return compareLines(readTasks(props.conflict.cloudVersion), readTasks(props.conflict.localVersion));
  return cloud.value && local.value ? compareLines(pageLines(cloud.value), pageLines(local.value)) : null;
});
const hasChanges = computed(() => compared.value ? [...compared.value.cloud, ...compared.value.local].some((line) => line.kind === 'changed') : false);
const sides = computed(() => [
  { id: 'cloud', name: 'En la nube', page: cloud.value, lines: compared.value?.cloud ?? [] },
  { id: 'local', name: 'En este dispositivo', page: local.value, lines: compared.value?.local ?? [] },
]);
</script>

<template>
  <Modal
    id="cloud-conflict-dialog"
    :model-value="modelValue"
    :title="conflict?.kind === 'page' ? `Dos versiones de «${title}»` : 'Dos versiones de tus tareas de hoy'"
    description="Se cambió lo mismo en dos sitios y no se pueden combinar sin perder algo. Las diferencias están marcadas."
    variant="glass"
    size="lg"
    close-label="Revisar el conflicto más tarde"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <p v-if="total > 1" class="knote-cloud-dialog-note">Hay {{ total }} conflictos pendientes.</p>
    <div v-if="conflict" class="knote-cloud-conflict-versions">
      <section v-for="side in sides" :key="side.id" :aria-label="side.name">
        <header><strong>{{ side.name }}</strong><small v-if="side.page">{{ ago(side.page.updatedAt) }}</small></header>
        <p v-if="isPage && !side.page">La página se eliminó aquí.</p>
        <p v-else-if="!compared">La página sigue existiendo en esta versión.</p>
        <p v-else-if="!hasChanges">El texto es el mismo. Cambian el formato, los colores u otros ajustes.</p>
        <ul v-else tabindex="0" :aria-label="`Contenido ${side.name.toLocaleLowerCase('es')}`">
          <li v-for="(line, index) in side.lines" :key="index" :data-kind="line.kind"><mark v-if="line.kind === 'changed'">{{ line.text || ' ' }}</mark><template v-else>{{ line.text || ' ' }}</template></li>
        </ul>
      </section>
    </div>
    <template #footer>
      <template v-if="conflict">
        <Button variant="outline" color="neutral" :disabled="busy" @click="emit('choose', 'cloud')">Usar la de la nube</Button>
        <Button variant="soft" color="neutral" :loading="busy" :disabled="busy" @click="emit('choose', 'local')">Usar la de aquí</Button>
        <Button variant="solid" color="primary" :disabled="busy" @click="emit('choose', 'both')">Conservar ambas</Button>
      </template>
    </template>
  </Modal>
</template>

<style scoped>
.knote-cloud-conflict-versions header { display: flex; align-items: baseline; justify-content: space-between; gap: .5rem; }
.knote-cloud-conflict-versions p { margin: .25rem 0 0; color: var(--balsa-role-secondary); font-size: .85rem; line-height: 1.5; }
.knote-cloud-conflict-versions ul { max-height: min(22rem, 42vh); margin: .25rem 0 0; padding: 0; overflow-y: auto; overscroll-behavior: contain; list-style: none; font-size: .85rem; line-height: 1.5; }
.knote-cloud-conflict-versions li { padding: .1rem 0; overflow-wrap: anywhere; white-space: pre-wrap; color: var(--balsa-role-secondary); }
.knote-cloud-conflict-versions li[data-kind="skipped"] { font-size: .75rem; opacity: .75; }
.knote-cloud-conflict-versions mark { display: block; padding: .15rem .45rem; border-left: 2px solid var(--knote-red); border-radius: .3rem; color: var(--balsa-role-foreground); background: color-mix(in oklab, var(--knote-red) 14%, transparent); }
@media (max-width: 720px) { .knote-cloud-conflict-versions ul { max-height: 24vh; } }
</style>
