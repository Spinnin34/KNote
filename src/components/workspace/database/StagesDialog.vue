<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Modal from '@/components/ui/Modal.vue';
import Select from '@/components/ui/Select.vue';
import { pageStages } from '@/domain/database/properties';
import { nextTone, setStages, stagesProblem } from '@/domain/database/schema';
import { makeId } from '@/domain/workspace/ids';
import type { BoardStage, BoardStatus, WorkspacePage } from '@/domain/workspace/types';
import ChoiceEditor from './ChoiceEditor.vue';

const open = defineModel<boolean>({ required: true });
const props = defineProps<{ page: WorkspacePage }>();
const emit = defineEmits<{ change: [] }>();
const stages = ref<BoardStage[]>([]);
watch(open, (value) => { if (value) stages.value = pageStages(props.page).map((stage) => ({ ...stage })); }, { immediate: true });
const problem = computed(() => stagesProblem(stages.value));
const meanings = [{ value: 'Por hacer', label: 'Pendiente' }, { value: 'En curso', label: 'En curso' }, { value: 'Hecho', label: 'Terminado' }];
function save(): void {
  if (problem.value) return;
  setStages(props.page, stages.value.map((stage) => ({ ...stage, name: stage.name.trim() })));
  emit('change');
  open.value = false;
}
</script>

<template>
  <Modal id="database-stages-dialog" v-model="open" title="Columnas del tablero" description="Cada columna dice si lo que contiene está pendiente, en curso o terminado. Así lo entiende el resto de KNote." size="lg" close-label="Cerrar columnas">
    <ChoiceEditor id="stage" v-slot="{ item, index, change }" v-model="stages" what="columna" add="Añadir columna" :create="(): BoardStage => ({ id: 'stage-' + makeId(), name: '', color: nextTone(stages), status: 'En curso' })">
      <Select :id="'stage-meaning-' + index" :label="'Significado de ' + item.name" :model-value="item.status" :options="meanings" size="sm" class="knote-stage-meaning" @update:model-value="change({ status: $event as BoardStatus })" />
      <Input :id="'stage-limit-' + index" :label="'Límite de ' + item.name" type="number" min="1" placeholder="Sin límite" size="sm" class="knote-stage-limit" :model-value="item.limit ?? ''" @update:model-value="change({ limit: Number($event) >= 1 ? Math.round(Number($event)) : undefined })" />
    </ChoiceEditor>
    <p v-if="problem" class="knote-form-note" role="status">{{ problem }}</p>
    <template #footer><Button variant="soft" color="neutral" @click="open = false">Cancelar</Button><Button :disabled="Boolean(problem)" @click="save">Guardar</Button></template>
  </Modal>
</template>
