<script setup lang="ts">
import { RotateCcw, Trash2 } from '@lucide/vue';
import { ref, watch } from 'vue';
import type { LucideIcon } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import Modal from '@/components/ui/Modal.vue';
import Spinner from '@/components/ui/Spinner.vue';
import { PAGE_TYPE_LABELS } from '@/domain/workspace/constants';
import { TRASH_DAYS, trashDaysLeft, type TrashGroup, type TrashItem } from '@/domain/workspace/trash';

const props = defineProps<{
  groups: readonly TrashGroup[];
  loading: boolean;
  failure: string;
  busy: string | null;
  iconOf: (item: TrashItem) => LucideIcon;
  ago: (timestamp: number) => string;
}>();
const isOpen = defineModel<boolean>({ required: true });
const emit = defineEmits<{ restore: [group: TrashGroup]; purge: [groups: readonly TrashGroup[]]; retry: [] }>();

/** What is about to be deleted for good, waiting for a second press: the id of a page, or 'all'. */
const asking = ref<string | null>(null);
watch([isOpen, () => props.groups], () => { asking.value = null; });

function details({ item, inside }: TrashGroup): string {
  const left = trashDaysLeft(item.deletedAt);
  return [
    PAGE_TYPE_LABELS[item.type],
    inside.length ? `${inside.length} ${inside.length === 1 ? 'página' : 'páginas'} dentro` : '',
    item.by ? `la borró ${item.by} ${props.ago(item.deletedAt).toLocaleLowerCase('es')}` : props.ago(item.deletedAt),
    left === 1 ? 'queda 1 día' : `quedan ${left} días`,
  ].filter(Boolean).join(' · ');
}
function purge(groups: readonly TrashGroup[]): void {
  asking.value = null;
  emit('purge', groups);
}
</script>

<template>
  <Modal id="trash-dialog" v-model="isOpen" title="Papelera" :description="`Lo que borras se guarda aquí ${TRASH_DAYS} días. Al restaurar una página no vuelven su enlace público ni sus invitaciones.`" presentation="dialog" variant="surface" size="lg" close-label="Cerrar papelera">
    <div class="knote-trash" :aria-busy="loading">
      <p v-if="loading" class="knote-trash-note" role="status"><Spinner size="sm" label="Abriendo la papelera" /> Abriendo la papelera…</p>
      <div v-else-if="failure" class="knote-trash-note" role="alert">
        <p>{{ failure }}</p>
        <Button variant="soft" color="neutral" size="sm" @click="emit('retry')">Reintentar</Button>
      </div>
      <p v-else-if="!groups.length" class="knote-trash-note" role="status"><Icon :icon="Trash2" /> La papelera está vacía.</p>
      <ul v-else class="knote-trash-list" aria-label="Páginas borradas">
        <li v-for="group in groups" :key="group.item.id">
          <span class="knote-trash-icon" :style="{ color: group.item.iconColor || 'var(--knote-icon)' }"><Icon :icon="iconOf(group.item)" /></span>
          <span class="knote-trash-copy"><strong>{{ group.item.title || 'Sin título' }}</strong><small>{{ asking === group.item.id ? 'Se eliminará para siempre. No se puede deshacer.' : details(group) }}</small></span>
          <span class="knote-trash-actions">
            <template v-if="asking === group.item.id">
              <Button variant="soft" color="neutral" size="sm" @click="asking = null">Cancelar</Button>
              <Button variant="solid" color="destructive" size="sm" :aria-label="`Eliminar para siempre ${group.item.title || 'Sin título'}`" @click="purge([group])">Eliminar</Button>
            </template>
            <template v-else>
              <Button variant="soft" color="neutral" size="sm" :prefix-icon="RotateCcw" :loading="busy === group.item.id" :disabled="Boolean(busy)" :aria-label="`Restaurar ${group.item.title || 'Sin título'}`" @click="emit('restore', group)">Restaurar</Button>
              <Button class="knote-trash-purge" variant="soft" color="neutral" size="sm" :prefix-icon="Trash2" :disabled="Boolean(busy)" :aria-label="`Eliminar para siempre ${group.item.title || 'Sin título'}`" title="Eliminar para siempre" @click="asking = group.item.id" />
            </template>
          </span>
        </li>
      </ul>
    </div>
    <template #footer="{ close }">
      <div class="knote-trash-footer">
        <template v-if="asking === 'all'">
          <span role="status">¿Eliminar todo para siempre? No se puede deshacer.</span>
          <Button variant="soft" color="neutral" size="sm" @click="asking = null">Cancelar</Button>
          <Button variant="solid" color="destructive" size="sm" @click="purge(groups)">Vaciar</Button>
        </template>
        <template v-else>
          <Button v-if="groups.length" variant="soft" color="neutral" size="sm" :prefix-icon="Trash2" :loading="busy === 'all'" :disabled="Boolean(busy)" @click="asking = 'all'">Vaciar papelera</Button>
          <Button class="knote-trash-done" variant="solid" color="primary" size="sm" @click="close">Listo</Button>
        </template>
      </div>
    </template>
  </Modal>
</template>

<style scoped>
.knote-trash { min-height: 7rem; margin-top: 1rem; }
.knote-trash-note { display: flex; min-height: 7rem; flex-direction: column; align-items: center; justify-content: center; gap: .75rem; margin: 0; color: var(--balsa-role-secondary); font-size: .88rem; text-align: center; }
.knote-trash-note p { margin: 0; }
.knote-trash-list { max-height: min(26rem, 52vh); margin: 0; padding: 0; overflow-y: auto; overscroll-behavior: contain; list-style: none; }
.knote-trash-list > li { display: flex; min-height: 3.5rem; align-items: center; gap: .8rem; padding: .5rem .15rem; border-top: 1px solid var(--knote-hairline); }
.knote-trash-list > li:first-child { border-top: 0; }
.knote-trash-icon { display: grid; flex: none; place-items: center; }
.knote-trash-icon :deep(svg) { width: 1.2rem; height: 1.2rem; }
.knote-trash-copy { display: grid; min-width: 0; flex: 1; gap: .15rem; }
.knote-trash-copy strong { overflow: hidden; font-size: .9rem; font-weight: 560; text-overflow: ellipsis; white-space: nowrap; }
.knote-trash-copy small { color: var(--balsa-role-secondary); font-size: .76rem; line-height: 1.4; }
.knote-trash-actions { display: flex; flex: none; gap: .35rem; }
.knote-trash-footer { display: flex; width: 100%; flex-wrap: wrap; align-items: center; gap: .5rem; }
.knote-trash-footer > span { flex: 1 1 12rem; color: var(--balsa-role-secondary); font-size: .84rem; }
.knote-trash-done { margin-left: auto; }
@media (max-width: 520px) {
  .knote-trash-list > li { flex-wrap: wrap; }
  .knote-trash-copy { flex-basis: calc(100% - 2.2rem); }
  .knote-trash-actions { width: 100%; justify-content: flex-end; }
}
</style>
