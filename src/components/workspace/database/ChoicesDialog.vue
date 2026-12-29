<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Modal from '@/components/ui/Modal.vue';
import Select from '@/components/ui/Select.vue';
import { findProperty, optionIds } from '@/domain/database/properties';
import { choiceItems, choicesProblem, nextTone, setChoices, type ChoiceItem } from '@/domain/database/schema';
import { makeId } from '@/domain/workspace/ids';
import { walkTasks } from '@/domain/workspace/task-tree';
import type { BoardStatus, WorkspacePage } from '@/domain/workspace/types';
import ChoiceEditor from './ChoiceEditor.vue';
import { countLabel } from './context';

/** Statuses, priorities and the options of a select: one place to rename, colour, order, add and remove them. */
const open = defineModel<boolean>({ required: true });
const props = defineProps<{ page: WorkspacePage; propertyId: string }>();
const emit = defineEmits<{ change: [] }>();
const items = ref<ChoiceItem[]>([]);
const former = ref<ChoiceItem[]>([]);
const moves = ref<Record<string, string>>({});
const property = computed(() => findProperty(props.page, props.propertyId));
watch(open, (value) => {
  if (!value || !property.value) return;
  items.value = choiceItems(props.page, property.value);
  former.value = choiceItems(props.page, property.value);
  moves.value = {};
}, { immediate: true });
const isStatus = computed(() => property.value?.type === 'status');
const problem = computed(() => property.value ? choicesProblem(property.value, items.value) : null);
const words = computed(() => isStatus.value ? { what: 'estado', add: 'Añadir estado', about: 'Son también las columnas del tablero. Cada uno dice si lo que contiene está pendiente, en curso o terminado.' }
  : property.value?.type === 'priority' ? { what: 'prioridad', add: 'Añadir prioridad', about: 'De menos a más urgente. El orden decide cuál va antes al ordenar.' }
    : { what: 'opción', add: 'Añadir opción', about: 'El orden es el que siguen los grupos, las columnas y los gráficos.' });
const meanings = [{ value: 'Por hacer', label: 'Pendiente' }, { value: 'En curso', label: 'En curso' }, { value: 'Hecho', label: 'Terminado' }];

/** What is about to lose its place, and how much there is in it. */
const gone = computed(() => former.value.filter((item) => !items.value.some((kept) => kept.id === item.id)).flatMap((item) => {
  const count = [...walkTasks(props.page.entries)].filter((entry) => isStatus.value ? (entry.stage ?? entry.status) === item.id
    : property.value?.type === 'priority' ? entry.priority === item.id : optionIds(entry.fields?.[props.propertyId]).includes(item.id)).length;
  return count ? [{ ...item, count }] : [];
}));
const NONE = '-';
const places = computed(() => [...(isStatus.value ? [] : [{ value: NONE, label: 'Dejar sin valor' }]), ...items.value.filter((item) => item.name.trim()).map((item) => ({ value: item.id, label: item.name }))]);
const placeOf = (item: ChoiceItem) => places.value.some((place) => place.value === moves.value[item.id]) ? moves.value[item.id] : isStatus.value ? (items.value.find((kept) => kept.status === item.status) ?? items.value[0])?.id : NONE;
function save(): void {
  if (problem.value || !property.value) return;
  setChoices(props.page, property.value, items.value, new Map(gone.value.map((item) => [item.id, placeOf(item) ?? NONE])));
  emit('change');
  open.value = false;
}
const create = (): ChoiceItem => ({ id: (isStatus.value ? 'stage-' : 'option-') + makeId(), name: '', color: nextTone(items.value), ...(isStatus.value ? { status: 'En curso' as const } : {}) });
</script>

<template>
  <Modal id="database-choices-dialog" v-model="open" :title="property?.name ?? 'Opciones'" :description="words.about" :size="isStatus ? 'lg' : 'md'" close-label="Cerrar">
    <ChoiceEditor id="choice" v-slot="{ item, index, change }" v-model="items" :what="words.what" :add="words.add" :create="create">
      <template v-if="isStatus">
        <Select :id="'stage-meaning-' + index" :label="'Significado de ' + item.name" :model-value="item.status" :options="meanings" size="sm" class="knote-stage-meaning" @update:model-value="change({ status: $event as BoardStatus })" />
        <Input :id="'stage-limit-' + index" :label="'Límite de ' + item.name" type="number" min="1" placeholder="Sin límite" size="sm" class="knote-stage-limit" :model-value="item.limit ?? ''" @update:model-value="change({ limit: Number($event) >= 1 ? Math.round(Number($event)) : undefined })" />
      </template>
    </ChoiceEditor>
    <ul v-if="gone.length" class="knote-choice-moves" aria-label="Dónde va lo que tenía una opción quitada">
      <li v-for="item in gone" :key="item.id"><span>{{ countLabel(item.count) }} de «{{ item.name }}»</span><Select :id="'move-' + item.id" :label="'Dónde va lo de ' + item.name" :options="places" :model-value="placeOf(item)" size="sm" @update:model-value="moves = { ...moves, [item.id]: String($event) }" /></li>
    </ul>
    <p v-if="problem" class="knote-form-note" role="status">{{ problem }}</p>
    <template #footer><Button variant="soft" color="neutral" @click="open = false">Cancelar</Button><Button :disabled="Boolean(problem)" @click="save">Guardar</Button></template>
  </Modal>
</template>
