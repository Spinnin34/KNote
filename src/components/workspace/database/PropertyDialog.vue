<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { Trash2 } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import Modal from '@/components/ui/Modal.vue';
import Select from '@/components/ui/Select.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { compileFormula, hasFormulaCycle } from '@/domain/database/formula';
import { BUILT_IN_LABELS, CURRENCIES, FIELD_TYPE_LABELS, FIELD_TYPES, findProperty, fold, pageProperties, propertyText } from '@/domain/database/properties';
import { convertField, formulaText, nextTone, removeField } from '@/domain/database/schema';
import { makeId } from '@/domain/workspace/ids';
import type { DatabaseField, DatabaseProperty, FieldOption, FieldType, WorkspacePage } from '@/domain/workspace/types';
import ChoiceEditor from './ChoiceEditor.vue';
import { PROPERTY_ICONS } from './context';

const open = defineModel<boolean>({ required: true });
const props = defineProps<{ page: WorkspacePage; propertyId?: string }>();
const emit = defineEmits<{ change: []; added: [id: string]; choices: [id: string]; tags: [] }>();
const property = computed(() => findProperty(props.page, props.propertyId));
const isField = computed(() => !property.value || Boolean(property.value.field));
const name = ref('');
const type = ref<FieldType>('text');
const options = ref<FieldOption[]>([]);
const currency = ref('EUR');
const decimals = ref('auto');
const format = ref('number');
const formula = ref('');
const unit = ref('');
const better = ref('none');
const removing = ref(false);
const isChoice = computed(() => type.value === 'select' || type.value === 'multiselect');
const isPrice = computed(() => type.value === 'currency' || (type.value === 'formula' && format.value === 'currency'));
const isNumeric = computed(() => ['number', 'currency', 'percent', 'progress', 'rating', 'formula'].includes(type.value));
const hasUnit = computed(() => type.value === 'number' || (type.value === 'formula' && format.value === 'number'));
const hasDecimals = computed(() => ['number', 'currency', 'percent', 'formula'].includes(type.value));
watch(open, (value) => {
  if (!value) return;
  const field = property.value?.field;
  name.value = property.value?.name ?? '';
  type.value = field?.type ?? 'text';
  options.value = field?.options?.map((option) => ({ ...option })) ?? [];
  currency.value = field?.currency ?? 'EUR';
  decimals.value = field?.decimals === undefined ? 'auto' : String(field.decimals);
  format.value = field?.format ?? 'number';
  formula.value = field ? formulaText(props.page, field) : '';
  unit.value = field?.unit ?? '';
  better.value = field?.better ?? 'none';
  removing.value = false;
}, { immediate: true });

const duplicate = computed(() => pageProperties(props.page).some((item) => item.id !== props.propertyId && fold(item.name) === fold(name.value)));
const others = computed(() => pageProperties(props.page).filter((item) => item.id !== props.propertyId && item.kind !== 'image' && item.id !== 'content'));
const compiled = computed((): { formula?: string; problem?: string } => {
  if (type.value !== 'formula') return {};
  if (!formula.value.trim()) return { problem: 'Escribe la fórmula.' };
  try {
    const text = compileFormula(formula.value, pageProperties(props.page));
    if (hasFormulaCycle(props.propertyId ?? 'field-new', text, props.page.fields ?? [])) return { problem: 'La fórmula acaba dependiendo de sí misma.' };
    return { formula: text };
  } catch (error) { return { problem: error instanceof Error ? error.message : 'La fórmula no se entiende.' }; }
});
function built(id: string): DatabaseField {
  return {
    id, name: name.value.trim(), type: type.value,
    ...(isChoice.value ? { options: options.value.filter((option) => option.name.trim()).map((option) => ({ ...option, name: option.name.trim() })) } : {}),
    ...(isPrice.value ? { currency: currency.value } : {}), ...(hasDecimals.value && decimals.value !== 'auto' ? { decimals: Number(decimals.value) } : {}),
    ...(hasUnit.value && unit.value.trim() ? { unit: unit.value.trim().slice(0, 20) } : {}), ...(isNumeric.value && better.value !== 'none' ? { better: better.value as DatabaseField['better'] } : {}),
    ...(type.value === 'formula' ? { formula: compiled.value.formula, format: format.value as DatabaseField['format'] } : {}),
  };
}
const example = computed(() => {
  if (!compiled.value.formula) return '';
  const field = built(props.propertyId ?? 'field-new');
  const page = { ...props.page, fields: [...(props.page.fields ?? []).filter((item) => item.id !== field.id), field] };
  const entry = props.page.entries[0];
  return entry ? `${entry.title || 'Sin título'}: ${propertyText(page, entry, findProperty(page, field.id)!) || 'sin resultado'}` : '';
});
const ready = computed(() => name.value.trim() && !duplicate.value && !(type.value === 'formula' && compiled.value.problem));
function insert(text: string): void {
  const input = document.querySelector<HTMLTextAreaElement>('#property-formula');
  const at = input?.selectionStart ?? formula.value.length;
  formula.value = formula.value.slice(0, at) + text + formula.value.slice(input?.selectionEnd ?? at);
  void nextTick(() => { input?.focus(); input?.setSelectionRange(at + text.length, at + text.length); });
}
/* The dialog edits the page it was given, as every cell does; the parent saves it. */
function save(): void {
  if (!ready.value) return;
  const page = props.page;
  const current = property.value;
  if (current && !current.field) {
    const label = name.value.trim();
    const { [current.id as DatabaseProperty]: _former, ...labels } = page.database?.labels ?? {};
    page.database = { ...page.database, labels: label === BUILT_IN_LABELS[current.id as DatabaseProperty] ? labels : { ...labels, [current.id]: label } };
  } else if (current?.field) {
    const field = page.fields!.find((item) => item.id === current.id)!;
    const next = built(field.id);
    if (next.options) field.options = next.options;
    if (field.type !== next.type) { convertField(page, field, next.type, makeId); next.options = field.options; }
    page.fields = page.fields!.map((item) => item.id === field.id ? next : item);
  } else {
    const field = built('field-' + makeId());
    page.fields = [...page.fields ?? [], field];
    emit('added', field.id);
  }
  emit('change');
  open.value = false;
}
function remove(): void {
  if (!property.value?.field) return;
  removeField(props.page, property.value.id);
  emit('change');
  open.value = false;
}
const typeOptions = FIELD_TYPES.map((value) => ({ value, label: FIELD_TYPE_LABELS[value] }));
const currencyNames = new Intl.DisplayNames('es', { type: 'currency' });
const currencyOptions = CURRENCIES.map((value) => ({ value, label: `${value} · ${currencyNames.of(value)}` }));
const decimalOptions = [{ value: 'auto', label: 'Automáticos' }, ...[0, 1, 2, 3, 4].map((value) => ({ value: String(value), label: String(value) }))];
const formatOptions = [{ value: 'number', label: 'Número o texto' }, { value: 'currency', label: 'Precio' }, { value: 'percent', label: 'Porcentaje' }];
const betterOptions = [{ value: 'none', label: 'Ni alto ni bajo' }, { value: 'higher', label: 'Más alto es mejor' }, { value: 'lower', label: 'Más bajo es mejor' }];
const FUNCTIONS = [['si(condición; si se cumple; si no)', 'si(; ; )'], ['redondear(valor; 2)', 'redondear(; 2)'], ['suma', 'suma(; )'], ['dias(fecha; hoy())', 'dias(; hoy())'], ['vacio', 'vacio()'], ['unir', 'unir(; )']];
</script>

<template>
  <Modal id="database-property-dialog" v-model="open" :title="!property ? 'Nueva propiedad' : isField ? 'Editar propiedad' : 'Cambiar nombre'" close-label="Cerrar propiedad">
    <form id="property-form" class="knote-property-form" @submit.prevent="save">
      <Input id="property-name" v-model="name" label="Nombre" placeholder="Ej. Precio" maxlength="120" :status="duplicate ? 'unvalidated' : 'default'" :status-message="duplicate ? 'Ya hay una propiedad con ese nombre.' : undefined" />
      <template v-if="isField">
        <fieldset v-if="!property" class="knote-type-grid">
          <legend>Tipo</legend>
          <label v-for="option in typeOptions" :key="option.value"><input v-model="type" type="radio" name="property-type" :value="option.value" /><Icon :icon="PROPERTY_ICONS[option.value]" size="sm" />{{ option.label }}</label>
        </fieldset>
        <Select v-else id="property-type" v-model="type" label="Tipo" :options="typeOptions">
          <template #selected="{ text }"><span class="knote-type-option"><Icon :icon="PROPERTY_ICONS[type]" size="sm" />{{ text }}</span></template>
          <template #option="{ option }"><span class="knote-type-option"><Icon :icon="PROPERTY_ICONS[option.value as FieldType]" size="sm" />{{ option.label }}</span></template>
        </Select>
        <p v-if="property?.field && property.field.type !== type" class="knote-form-note">Los valores que tengan sentido en el nuevo tipo se convierten; el resto se vacía.</p>
        <div v-if="isChoice" class="knote-form-group"><h3>Opciones</h3>
          <ChoiceEditor id="property-option" v-model="options" what="opción" add="Añadir opción" :create="() => ({ id: 'option-' + makeId(), name: '', color: nextTone(options) })" />
        </div>
        <template v-if="type === 'formula'">
          <Textarea id="property-formula" v-model="formula" label="Fórmula" placeholder="{Precio} * {Cantidad}" :rows="3" resizable="none" spellcheck="false" :status="formula.trim() && compiled.problem ? 'unvalidated' : 'default'" :status-message="formula.trim() ? compiled.problem : undefined" />
          <p v-if="example" class="knote-form-note" role="status">{{ example }}</p>
          <div class="knote-formula-help">
            <button v-for="item in others" :key="item.id" type="button" @click="insert('{' + item.name + '}')"><Icon :icon="PROPERTY_ICONS[item.type]" size="xs" />{{ item.name }}</button>
            <button v-for="[label, text] in FUNCTIONS" :key="label" type="button" data-function @click="insert(text)">{{ label }}</button>
          </div>
          <Select id="property-format" v-model="format" label="Mostrar como" :options="formatOptions" />
        </template>
        <div v-if="isPrice || hasDecimals" class="knote-form-pair">
          <Select v-if="isPrice" id="property-currency" v-model="currency" label="Moneda" :options="currencyOptions" />
          <Select v-if="hasDecimals" id="property-decimals" v-model="decimals" label="Decimales" :options="decimalOptions" />
          <Input v-if="hasUnit" id="property-unit" v-model="unit" label="Unidad" placeholder="Ej. ms, kg, h" maxlength="20" />
        </div>
        <Select v-if="isNumeric" id="property-better" v-model="better" label="Al comparar" :options="betterOptions" hint="Los gráficos y las tablas destacan el mejor valor." />
      </template>
      <Button v-else-if="property?.type === 'status' || property?.type === 'priority'" variant="soft" color="neutral" @click="open = false; emit('choices', property.id)">{{ property.type === 'status' ? 'Editar los estados…' : 'Editar las prioridades…' }}</Button>
      <Button v-else-if="property?.type === 'tags'" variant="soft" color="neutral" @click="open = false; emit('tags')">Editar las etiquetas…</Button>
    </form>
    <template #footer>
      <Button v-if="property?.field" class="knote-footer-start" variant="soft" color="destructive" :prefix-icon="Trash2" @click="removing ? remove() : removing = true">{{ removing ? 'Sí, eliminar con sus valores' : 'Eliminar' }}</Button>
      <Button variant="soft" color="neutral" @click="open = false">Cancelar</Button>
      <Button type="submit" form="property-form" :disabled="!ready">{{ property ? 'Guardar' : 'Añadir' }}</Button>
    </template>
  </Modal>
</template>
