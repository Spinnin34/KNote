<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ArrowDown, ArrowUp, Eye, EyeOff, Trash2 } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import Modal from '@/components/ui/Modal.vue';
import { VIEW_TYPE_LABELS } from '@/domain/database/views';
import type { DatabaseView } from '@/domain/workspace/types';
import { viewIcon } from './context';

/** Which views have a tab, in what order and with what name. */
const open = defineModel<boolean>({ required: true });
const props = defineProps<{ views: readonly DatabaseView[] }>();
const emit = defineEmits<{ save: [views: DatabaseView[]] }>();
const list = ref<DatabaseView[]>([]);
watch(open, (value) => { if (value) list.value = JSON.parse(JSON.stringify(props.views)); }, { immediate: true });
const shown = computed(() => list.value.filter((view) => !view.tucked).length);
const problem = computed(() => list.value.some((view) => !view.name.trim()) ? 'Todas las vistas necesitan un nombre.' : '');
function change(id: string, value: Partial<DatabaseView>): void { list.value = list.value.map((view) => view.id === id ? { ...view, ...value } : view); }
function move(index: number, step: number): void { const next = [...list.value]; next.splice(index + step, 0, ...next.splice(index, 1)); list.value = next; }
</script>

<template>
  <Modal id="database-views-dialog" v-model="open" title="Organizar pestañas" description="Las que ocultas siguen guardadas en el botón de añadir vista, y sus gráficos pueden estar en un panel." size="md" close-label="Cerrar">
    <div class="knote-choice-editor knote-views-editor"><TransitionGroup tag="ul" name="knote-shift">
      <li v-for="(view, index) in list" :key="view.id" :data-hidden="view.tucked || undefined">
        <Icon :icon="viewIcon(view)" size="sm" :title="VIEW_TYPE_LABELS[view.type]" />
        <Input :id="'view-label-' + index" :label="'Nombre de la vista ' + (index + 1)" :model-value="view.name" size="sm" maxlength="120" @update:model-value="change(view.id, { name: String($event) })" />
        <span class="knote-choice-actions">
          <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="view.tucked ? EyeOff : Eye" :aria-pressed="!view.tucked" :disabled="!view.tucked && shown === 1" :aria-label="'Mostrar la pestaña ' + view.name" @click="change(view.id, { tucked: view.tucked ? undefined : true })" />
          <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="ArrowUp" :disabled="!index" :aria-label="'Subir ' + view.name" @click="move(index, -1)" />
          <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="ArrowDown" :disabled="index === list.length - 1" :aria-label="'Bajar ' + view.name" @click="move(index, 1)" />
          <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="Trash2" :disabled="list.length === 1 || (!view.tucked && shown === 1)" :aria-label="'Eliminar ' + view.name" @click="list = list.filter((item) => item.id !== view.id)" />
        </span>
      </li>
    </TransitionGroup></div>
    <p v-if="problem" class="knote-form-note" role="status">{{ problem }}</p>
    <template #footer><Button variant="soft" color="neutral" @click="open = false">Cancelar</Button><Button :disabled="Boolean(problem)" @click="emit('save', list); open = false">Guardar</Button></template>
  </Modal>
</template>
