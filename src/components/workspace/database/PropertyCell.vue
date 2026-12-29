<script setup lang="ts">
import { computed, inject } from 'vue';
import { ExternalLink } from '@lucide/vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import { entryDateLabel } from '@/domain/workspace/entry-text';
import { makeId } from '@/domain/workspace/ids';
import { propertyChoices, propertyText, propertyValue, safeLink, setPropertyValue, type Property } from '@/domain/database/properties';
import { choiceItems, ensureOption, hasChoices, nextTone, setChoices } from '@/domain/database/schema';
import type { PageEntry, WorkspacePage } from '@/domain/workspace/types';
import ChoicePicker from './ChoicePicker.vue';
import { databaseContextKey, dayText, entryDay } from './context';
import ImageCell from './ImageCell.vue';
import NumberCell from './NumberCell.vue';
import RatingCell from './RatingCell.vue';

/** Edits any property of an entry in place, except its title and description. */
const props = defineProps<{ id: string; page: WorkspacePage; entry: PageEntry; property: Property; label?: string }>();
const emit = defineEmits<{ change: [] }>();
/** Absent in the panel of an entry, which lives outside the views. */
const database = inject(databaseContextKey, null);
const name = computed(() => props.label ?? `${props.property.name} de ${props.entry.title || 'Sin título'}`);
const value = computed(() => propertyValue(props.page, props.entry, props.property));
const isChoice = computed(() => props.property.kind === 'choice' || props.property.kind === 'choices');
const choices = computed(() => isChoice.value ? propertyChoices(props.page, props.property) : []);
const selected = computed(() => Array.isArray(value.value) ? value.value : value.value === null ? [] : [String(value.value)]);
// The year only says something when it is not this one.
const dayFormat = computed((): Intl.DateTimeFormatOptions => ({ day: 'numeric', month: 'short', ...(String(value.value ?? '').startsWith(String(new Date().getFullYear())) ? {} : { year: 'numeric' }) }));
const raw = computed(() => String(props.entry.fields?.[props.property.id] ?? ''));
const link = computed(() => props.property.type === 'url' ? safeLink(raw.value) : props.property.type === 'email' && /^\S+@\S+$/.test(raw.value) ? 'mailto:' + raw.value : props.property.type === 'phone' && /\d/.test(raw.value) ? 'tel:' + raw.value.replace(/[^\d+]/g, '') : null);

function set(next: string | number | boolean | readonly string[]): void {
  if (setPropertyValue(props.page, props.entry, props.property, next)) emit('change');
}
function create(option: string): void {
  if (props.property.type === 'tags') { set([...selected.value, option]); return; }
  if (props.property.type === 'status' || props.property.type === 'priority') {
    const items = choiceItems(props.page, props.property);
    const added = { id: (props.property.type === 'status' ? 'stage-' : 'option-') + makeId(), name: option, color: nextTone(items), ...(props.property.type === 'status' ? { status: 'En curso' as const } : {}) };
    // A new status goes with what is still open, before the first finished one.
    const end = props.property.type === 'status' ? items.findIndex((item) => item.status === 'Hecho') : items.length;
    items.splice(end < 0 ? items.length : end, 0, added);
    setChoices(props.page, props.property, items);
    set(added.id);
    return;
  }
  if (!props.property.field) return;
  const id = ensureOption(props.property.field, option, makeId);
  set(props.property.kind === 'choices' ? [...selected.value, id] : id);
}
</script>

<template>
  <ChoicePicker v-if="isChoice" :id="id" :label="name" :choices="choices" :selected="selected" :multiple="property.kind === 'choices'" :required="property.type === 'status'"
    :creatable="true" :editable="Boolean(database && !database.readonly && hasChoices(property))" :placeholder="property.field ? 'Vacío' : 'Sin ' + property.name.toLocaleLowerCase('es')" @change="set(property.kind === 'choices' ? $event : $event[0] ?? '')" @create="create" @edit="database?.editChoices(property.id)" />
  <DatePicker v-else-if="property.kind === 'date'" :id="id" :model-value="entryDay(entry, property.id, value)" :label="name" locale="es-ES" :display-format="dayFormat"
    :placeholder="property.type === 'due' && entry.due ? entryDateLabel(entry) : 'Sin fecha'" clear-label="Quitar fecha" rounded="md" class="knote-table-date-picker" @update:model-value="set($event instanceof Date ? dayText($event) : '')" />
  <Checkbox v-else-if="property.kind === 'checkbox'" :id="id" :label="name" :model-value="value === true" size="sm" variant="surface" class="knote-cell-checkbox" @update:model-value="set($event === true)" />
  <ImageCell v-else-if="property.kind === 'image'" :id="id" :label="name" :value="raw" @change="set" />
  <RatingCell v-else-if="property.type === 'rating'" :label="name" :value="typeof value === 'number' ? value : null" @change="set" />
  <output v-else-if="property.type === 'formula'" class="knote-formula-cell" :aria-label="name" :title="propertyText(page, entry, property)">{{ propertyText(page, entry, property) || '—' }}</output>
  <NumberCell v-else-if="property.kind === 'number' && property.field" :id="id" :label="name" :field="property.field" :value="typeof value === 'number' ? value : null" @change="set" />
  <span v-else class="knote-text-cell">
    <Input :id="id" :label="name" :model-value="raw" type="text" :inputmode="property.type === 'url' ? 'url' : property.type === 'email' ? 'email' : property.type === 'phone' ? 'tel' : undefined" size="sm" variant="surface" placeholder="—" @change="set(($event.target as HTMLInputElement).value)" />
    <a v-if="link" :href="link" target="_blank" rel="noopener noreferrer" :aria-label="'Abrir ' + raw" :title="raw"><Icon :icon="ExternalLink" size="xs" /></a>
  </span>
</template>
