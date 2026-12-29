<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { Check, Pencil, Plus } from '@lucide/vue';
import Icon from '@/components/ui/Icon.vue';
import Popup from '@/components/ui/Popup.vue';
import { fold, type Choice } from '@/domain/database/properties';
import ChoiceChip from './ChoiceChip.vue';

const props = defineProps<{ id: string; label: string; choices: readonly Choice[]; selected: readonly string[]; multiple?: boolean; required?: boolean; creatable?: boolean; editable?: boolean; placeholder?: string }>();
const emit = defineEmits<{ change: [ids: string[]]; create: [name: string]; edit: [] }>();
const open = ref(false);
const query = ref('');
const active = ref(0);
const list = ref<HTMLElement | null>(null);
const chosen = computed(() => props.selected.flatMap((id) => props.choices.find((choice) => choice.id === id) ?? []));
const found = computed(() => props.choices.filter((choice) => fold(choice.name).includes(fold(query.value))));
const fresh = computed(() => props.creatable && query.value.trim() && !props.choices.some((choice) => fold(choice.name) === fold(query.value)) ? query.value.trim().slice(0, 120) : '');
const rows = computed(() => found.value.length + Number(Boolean(fresh.value)));

function pick(id: string, close: () => void): void {
  const on = props.selected.includes(id);
  if (props.multiple) emit('change', on ? props.selected.filter((item) => item !== id) : [...props.selected, id]);
  else {
    if (!on || !props.required) emit('change', on ? [] : [id]);
    close();
  }
  query.value = '';
}
function create(close: () => void): void {
  emit('create', fresh.value);
  query.value = '';
  if (!props.multiple) close();
}
function onKey(event: KeyboardEvent, close: () => void): void {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    active.value = rows.value ? (active.value + (event.key === 'ArrowDown' ? 1 : -1) + rows.value) % rows.value : 0;
    void nextTick(() => list.value?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }));
  } else if (event.key === 'Enter') {
    event.preventDefault();
    const choice = found.value[active.value];
    if (choice) pick(choice.id, close);
    else if (fresh.value) create(close);
  }
}
</script>

<template>
  <Popup :id="id" v-model="open" :label="label" align="start" size="sm" class="knote-choice-panel" :side-offset="4">
    <template #trigger>
      <span class="sr-only">{{ label }}: </span>
      <span class="knote-choice-value">
        <ChoiceChip v-for="choice in chosen" :key="choice.id" :name="choice.name" :color="choice.color" />
        <span v-if="!chosen.length" class="knote-cell-placeholder">{{ placeholder ?? 'Vacío' }}</span>
      </span>
    </template>
    <template #default="{ close }">
      <input v-model="query" class="knote-choice-search" type="text" :placeholder="creatable ? 'Buscar o crear…' : 'Buscar…'" :aria-label="'Buscar en ' + label" role="combobox" aria-expanded="true" :aria-controls="id + '-list'" :aria-activedescendant="rows ? id + '-' + active : undefined" maxlength="120" @input="active = 0" @keydown="onKey($event, close)" />
      <div :id="id + '-list'" ref="list" class="knote-choice-list" role="listbox" :aria-label="label" :aria-multiselectable="multiple || undefined">
        <button v-for="(choice, index) in found" :id="id + '-' + index" :key="choice.id" type="button" role="option" tabindex="-1" :aria-selected="selected.includes(choice.id)" :data-active="index === active" @pointerenter="active = index" @click="pick(choice.id, close)">
          <ChoiceChip :name="choice.name" :color="choice.color" /><Icon v-if="selected.includes(choice.id)" :icon="Check" size="sm" />
        </button>
        <button v-if="fresh" :id="id + '-' + found.length" type="button" role="option" tabindex="-1" aria-selected="false" :data-active="active === found.length" @pointerenter="active = found.length" @click="create(close)">
          <Icon :icon="Plus" size="sm" /><span>Crear</span><ChoiceChip :name="fresh" />
        </button>
        <p v-if="!rows">{{ choices.length ? 'No hay ninguna con ese nombre.' : 'Todavía no hay opciones.' }}</p>
      </div>
      <button v-if="editable" type="button" class="knote-choice-edit" @click="close(); emit('edit')"><Icon :icon="Pencil" size="xs" />Editar opciones</button>
    </template>
  </Popup>
</template>
