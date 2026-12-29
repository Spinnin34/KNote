<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { Check, Pencil, Trash2, X } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Modal from '@/components/ui/Modal.vue';
import { fold, tagTone } from '@/domain/database/properties';
import { databaseTags, updateDatabaseTag } from '@/domain/workspace/database-tags';
import type { Tone, WorkspacePage } from '@/domain/workspace/types';
import ChoiceChip from './ChoiceChip.vue';
import TonePicker from './TonePicker.vue';

const open = defineModel<boolean>({ required: true });
const props = defineProps<{ page: WorkspacePage }>();
const emit = defineEmits<{ change: [] }>();
const tags = computed(() => databaseTags(props.page));
const draft = ref('');
const editing = ref('');
const removing = ref('');
watch(open, () => { draft.value = editing.value = removing.value = ''; });
const duplicate = computed(() => tags.value.some((tag) => tag !== editing.value && fold(tag) === fold(draft.value)));
function save(): void {
  const name = draft.value.trim().replace(/,/g, ' ');
  if (!name || duplicate.value) return;
  updateDatabaseTag(props.page, editing.value, name);
  editing.value = draft.value = '';
  emit('change');
}
function edit(tag: string): void {
  removing.value = '';
  editing.value = draft.value = tag;
  void nextTick(() => document.querySelector<HTMLInputElement>('#database-tag-name')?.select());
}
function remove(tag: string): void {
  updateDatabaseTag(props.page, tag, '');
  removing.value = '';
  if (editing.value === tag) editing.value = draft.value = '';
  emit('change');
}
function paint(tag: string, color: Tone): void {
  const page = props.page;
  page.database = { ...page.database, tagColors: [...(page.database?.tagColors ?? []).filter((item) => item.name !== tag), { name: tag, color }] };
  emit('change');
}
</script>

<template>
  <Modal id="database-tag-dialog" v-model="open" title="Etiquetas" size="md" close-label="Cerrar etiquetas">
    <form class="knote-tag-form" @submit.prevent="save">
      <Input id="database-tag-name" v-model="draft" :label="editing ? 'Nuevo nombre de «' + editing + '»' : 'Nueva etiqueta'" maxlength="80" placeholder="Ej. Diseño" :status="duplicate ? 'unvalidated' : 'default'" :status-message="duplicate ? 'Ya existe una etiqueta con ese nombre.' : undefined" />
      <Button type="submit" :disabled="!draft.trim() || duplicate">{{ editing ? 'Guardar' : 'Crear' }}</Button>
    </form>
    <ul v-if="tags.length" class="knote-tag-list">
      <li v-for="(tag, index) in tags" :key="tag">
        <div><TonePicker :id="'tag-tone-' + index" :label="'Color de ' + tag" :value="tagTone(page, tag) ?? 'gray'" @change="paint(tag, $event)" /><ChoiceChip :name="tag" :color="tagTone(page, tag)" /></div>
        <div v-if="removing === tag"><Button variant="soft" color="destructive" size="sm" :prefix-icon="Check" @click="remove(tag)">Quitarla de todos</Button><Button variant="soft" color="neutral" size="sm" :prefix-icon="X" aria-label="No quitar" @click="removing = ''" /></div>
        <div v-else><Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="Pencil" :aria-label="'Renombrar ' + tag" @click="edit(tag)" /><Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="Trash2" :aria-label="'Quitar etiqueta ' + tag" @click="removing = tag" /></div>
      </li>
    </ul>
    <p v-else class="knote-form-note">Todavía no hay etiquetas.</p>
  </Modal>
</template>
