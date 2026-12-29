<script setup lang="ts">
import { computed } from 'vue';
import Button from '@/components/ui/Button.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import Modal from '@/components/ui/Modal.vue';
import Select from '@/components/ui/Select.vue';
import type { CalendarModelValue } from '@/components/ui/Calendar.vue';
import type { TaskPriority, WorkspacePage } from '@/domain/workspace/types';
import { pagePriorities } from '@/domain/database/properties';
import { CalendarDays, Flag, Tag } from '@lucide/vue';

const props = defineProps<{ dialogTitle: string; page: WorkspacePage | null }>();
const priorityOptions = computed(() => [{ label: 'Sin prioridad', value: 'Sin prioridad' }, ...pagePriorities(props.page ?? {}).map(({ id, name }) => ({ label: name, value: id }))]);
const isOpen = defineModel<boolean>({ required: true });
const title = defineModel<string>('entryTitle', { required: true });
const due = defineModel<string>('entryDue', { required: true });
const tag = defineModel<string>('entryTag', { required: true });
const priority = defineModel<TaskPriority | 'Sin prioridad'>('entryPriority', { required: true });
const emit = defineEmits<{ save: [] }>();

// Older entries may hold a written note such as "Hoy"; those keep a text field.
const dueIsDate = computed(() => !due.value || /^\d{4}-\d{2}-\d{2}$/.test(due.value));
const dueDate = computed<CalendarModelValue>({
  get: () => due.value && dueIsDate.value ? new Date(due.value + 'T12:00:00') : null,
  set: (value) => {
    due.value = value instanceof Date
      ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
      : '';
  },
});
</script>

<template>
  <Modal id="page-entry-dialog" v-model="isOpen" :title="dialogTitle" presentation="dialog" variant="surface" size="md" close-label="Cerrar elemento">
    <div class="knote-entry-form">
      <Input id="page-entry-title" v-model="title" label="Nombre" placeholder="Sin título" required autofocus @keydown.enter.prevent="emit('save')" />
      <div class="knote-entry-rows">
        <div class="knote-detail-property-row">
          <Icon :icon="CalendarDays" size="sm" class="knote-detail-property-icon" aria-hidden="true" />
          <DatePicker v-if="dueIsDate" id="page-entry-due" v-model="dueDate" label="Fecha" locale="es-ES" :display-format="{ day: 'numeric', month: 'short', year: 'numeric' }" placeholder="Sin fecha" clear-label="Quitar fecha" />
          <Input v-else id="page-entry-due-note" v-model="due" label="Fecha" placeholder="Sin fecha" size="sm" />
        </div>
        <div class="knote-detail-property-row">
          <Icon :icon="Flag" size="sm" class="knote-detail-property-icon" aria-hidden="true" />
          <Select id="page-entry-priority" v-model="priority" label="Prioridad" :options="priorityOptions" size="sm" variant="surface" />
        </div>
        <div class="knote-detail-property-row">
          <Icon :icon="Tag" size="sm" class="knote-detail-property-icon" aria-hidden="true" />
          <Input id="page-entry-tag" v-model="tag" label="Etiquetas" placeholder="Diseño, personal…" size="sm" />
        </div>
      </div>
    </div>
    <template #footer>
      <div class="knote-entry-footer">
        <Button variant="soft" color="neutral" size="sm" @click="isOpen = false">Cancelar</Button>
        <Button variant="solid" color="primary" size="sm" @click="emit('save')">Guardar</Button>
      </div>
    </template>
  </Modal>
</template>
