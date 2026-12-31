<script setup lang="ts">
import { computed, ref } from 'vue';
import { SlidersHorizontal } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Modal from '@/components/ui/Modal.vue';
import { componentShape, normalizeComponent, type ComponentData } from '@/domain/components/catalog';
import { followLink } from '@/lib/open-link';
import ComponentForm from './ComponentForm.vue';
import ComponentView from './ComponentView.vue';
import type { ExamPlace, ExamSummary } from './tools';

/** A component where it stands in a document: it can be used, and changed with its own form. */
const props = defineProps<{ id: string; data: ComponentData; readonly?: boolean; token?: string; place?: ExamPlace; summary?: ExamSummary; editing?: boolean }>();
const emit = defineEmits<{ change: [data: ComponentData, group?: string]; grade: []; retry: [failed?: boolean] }>();
const shape = computed(() => componentShape(props.data.type)!);
const open = ref(false);
const draft = ref<ComponentData>(props.data);
function edit(): void {
  draft.value = JSON.parse(JSON.stringify(props.data)) as ComponentData;
  open.value = true;
}
const preview = computed(() => normalizeComponent(draft.value) ?? props.data);
function save(close: () => void): void {
  emit('change', preview.value);
  close();
}
defineExpose({ edit });
</script>

<template>
  <div class="knote-component-body knote-cv" @keydown.stop @keyup.stop @input.stop @beforeinput.stop @paste.stop @copy.stop @cut.stop @click.stop="followLink" @drop.stop @toggle.stop>
    <button v-if="!readonly" type="button" class="knote-component-edit" :aria-label="`Editar ${shape.name.toLowerCase()}`" :title="`Editar ${shape.name.toLowerCase()}`" @click="edit"><SlidersHorizontal :size="14" aria-hidden="true" /><span>Editar</span></button>
    <ComponentView :id="id" :data="data" :readonly="readonly" :token="token" :place="place" :summary="summary" @change="(next, group) => emit('change', next, group)" @grade="emit('grade')" @retry="emit('retry', $event)" />
    <Modal v-if="!readonly" :id="`${id}-editor`" v-model="open" :title="shape.name" :description="shape.description" size="lg" close-label="Cerrar sin guardar">
      <div class="knote-component-editor">
        <div class="knote-component-preview knote-block-editor knote-cv" inert aria-label="Vista previa"><ComponentView :id="`${id}-preview`" :data="preview" readonly /></div>
        <ComponentForm :id="`${id}-form`" :fields="shape.fields" :value="draft" @change="draft = { ...$event, type: data.type }" />
      </div>
      <template #footer="{ close }"><Button variant="soft" color="neutral" @click="close">Cancelar</Button><Button @click="save(close)">Guardar</Button></template>
    </Modal>
  </div>
</template>
