<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowDown, ArrowUp, ChevronDown, Copy, ImageUp, Plus, Shapes, Trash2, X } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Textarea from '@/components/ui/Textarea.vue';
import PageIconPicker from '@/components/PageIconPicker.vue';
import TonePicker from '@/components/workspace/database/TonePicker.vue';
import { formOfPiece, newItem, PALETTE, pieceName, type FieldShape } from '@/domain/components/catalog';
import { readAddress } from '@/domain/links';
import { pageIconOptions } from '@/domain/workspace/page-icons';
import type { Tone } from '@/domain/workspace/types';
import { storeEntryImage } from '@/lib/entry-images';
import { iconOf } from './tools';

defineOptions({ name: 'ComponentForm' });
/** The form of any component, drawn from its description. */
const props = defineProps<{ id: string; fields: readonly FieldShape[]; value: Record<string, unknown>; root?: Record<string, unknown> }>();
const emit = defineEmits<{ change: [value: Record<string, unknown>] }>();
type Item = Record<string, unknown>;
const WEB = 'https://…';

const whole = computed(() => props.root ?? props.value);
const shown = computed(() => props.fields.filter((field) => !field.state && (!field.when || field.when.is.includes(String(whole.value[field.when.key] ?? 'single')))));
/** Small fields share a line. */
const small = (field: FieldShape) => ['color', 'icon', 'number', 'choice', 'date'].includes(field.type);
function set(key: string, value: unknown): void {
  const next = { ...props.value };
  if (value === undefined || value === '') delete next[key]; else next[key] = value;
  emit('change', next);
}
const written = (key: string) => String(props.value[key] ?? '');
/** An address that leads nowhere is not kept: better to say it while it is written. */
const lost = (key: string) => Boolean(written(key).trim()) && !readAddress(written(key));
const toneOf = (key: string) => (written(key) || PALETTE[0]) as Tone;
const numberOf = (value: string | number) => { const next = Number(String(value).replace(',', '.')); return String(value).trim() && Number.isFinite(next) ? next : undefined; };
const linesOf = (value: string) => value.trim() ? value.split('\n') : undefined;

const itemsOf = (field: FieldShape) => (Array.isArray(props.value[field.key]) ? props.value[field.key] : []) as Item[];
const open = ref<Record<string, number | null>>({});
const openItem = (field: FieldShape) => open.value[field.key] === undefined ? 0 : open.value[field.key];
const nameOf = (field: FieldShape, item: Item, index: number) => field.type === 'tree' ? pieceTitle(item) : String(item.title || item.text || item.front || item.left || `${field.item} ${index + 1}`);
const simple = (field: FieldShape) => field.type === 'list' && field.fields!.filter((item) => !item.state).length <= 2 && field.fields!.every((item) => item.state || item.type === 'line' || item.type === 'check');
function setItems(field: FieldShape, next: Item[], show?: number): void {
  if (show !== undefined) open.value = { ...open.value, [field.key]: show };
  emit('change', { ...props.value, [field.key]: next });
}
function changeItem(field: FieldShape, index: number, value: Item): void {
  const single = field.key === 'options' && whole.value.kind !== 'multiple' && value.correct === true && !itemsOf(field)[index].correct;
  setItems(field, itemsOf(field).map((item, at) => at === index ? value : single ? { ...item, correct: undefined } : item));
}
function moveItem(field: FieldShape, from: number, to: number): void {
  const next = [...itemsOf(field)];
  if (to < 0 || to >= next.length) return;
  next.splice(to, 0, ...next.splice(from, 1));
  setItems(field, next, to);
}

const uploading = ref('');
const failure = ref('');
async function upload(key: string, event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  uploading.value = key;
  failure.value = '';
  try { set(key, await storeEntryImage(file)); }
  catch (error) { failure.value = error instanceof Error ? error.message : 'No se pudo subir la imagen.'; }
  finally { uploading.value = ''; }
}

/** A design of your own is a list of pieces, some with others inside. */
const fieldsOf = (field: FieldShape, item: Item): readonly FieldShape[] => field.type === 'tree' ? formOfPiece(item.piece) : field.fields!;
const pieceTitle = (item: Item) => [pieceName(item.piece), item.text].filter(Boolean).join(' · ');
</script>

<template>
  <div class="knote-form">
    <div v-for="field in shown" :key="field.key" :data-small="small(field) || undefined" :data-field="field.key">
      <Input v-if="field.type === 'line' || field.type === 'link' || field.type === 'date'" :id="`${id}-${field.key}`" :label="field.label" :type="field.type === 'date' ? 'date' : 'text'" :placeholder="field.type === 'link' ? WEB : undefined" variant="surface" autocomplete="off" :status="field.type === 'link' && lost(field.key) ? 'unvalidated' : 'default'" status-message="Escribe una dirección web, un correo o #página. Así no se guardará." :model-value="written(field.key)" @update:model-value="set(field.key, String($event))" />
      <Input v-else-if="field.type === 'number'" :id="`${id}-${field.key}`" :label="field.label" type="number" step="any" :min="field.min" :max="field.max" :placeholder="field.fallback === undefined ? undefined : String(field.fallback)" variant="surface" :model-value="written(field.key)" @update:model-value="set(field.key, numberOf($event))" />
      <Textarea v-else-if="field.type === 'text'" :id="`${id}-${field.key}`" :label="field.label" variant="surface" :rows="2" auto-expand :max-height="320" resizable="none" :hint="value.kind === 'blanks' && field.key === 'text' ? 'Escribe cada hueco entre corchetes dobles: La capital es [[París]].' : undefined" :model-value="written(field.key)" @update:model-value="set(field.key, $event)" />
      <Textarea v-else-if="field.type === 'lines'" :id="`${id}-${field.key}`" :label="field.label" variant="surface" :rows="3" auto-expand resizable="none" :model-value="((value[field.key] as string[] | undefined) ?? []).join('\n')" @update:model-value="set(field.key, linesOf($event))" />
      <Checkbox v-else-if="field.type === 'check'" :id="`${id}-${field.key}`" :label="field.label" variant="surface" size="sm" :model-value="value[field.key] === true" @update:model-value="set(field.key, $event || (field.key === 'correct' && !root ? false : undefined))" />
      <Select v-else-if="field.type === 'choice'" :id="`${id}-${field.key}`" :label="field.label" variant="surface" :options="field.options!.map((option) => ({ value: option.id, label: option.label }))" :model-value="written(field.key) || String(field.fallback ?? '')" @update:model-value="set(field.key, String($event))" />
      <div v-else-if="field.type === 'color'" class="knote-form-pick"><span>{{ field.label }}</span><div><TonePicker :id="`${id}-${field.key}`" :label="field.label" :value="toneOf(field.key)" @change="set(field.key, $event)" /><button v-if="value[field.key]" type="button" aria-label="Sin color" title="Sin color" @click="set(field.key, undefined)"><Icon :icon="X" size="xs" /></button><small v-else>Sin elegir</small></div></div>
      <div v-else-if="field.type === 'icon'" class="knote-form-pick"><span>{{ field.label }}</span><div><PageIconPicker :id="`${id}-${field.key}`" compact :label="field.label" :icon="iconOf(value[field.key]) ?? Shapes" :icon-id="written(field.key) || undefined" :options="pageIconOptions" @update:icon-id="set(field.key, $event)" /><button v-if="value[field.key]" type="button" aria-label="Sin icono" title="Sin icono" @click="set(field.key, undefined)"><Icon :icon="X" size="xs" /></button><small v-else>Sin elegir</small></div></div>
      <div v-else-if="field.type === 'image'" class="knote-form-image">
        <Input :id="`${id}-${field.key}`" :label="field.label" :placeholder="WEB" variant="surface" :disabled="written(field.key).startsWith('knote-asset:')" :model-value="written(field.key).startsWith('knote-asset:') ? 'Imagen subida' : written(field.key)" @update:model-value="set(field.key, String($event))" />
        <Button v-if="value[field.key]" variant="soft" color="neutral" size="sm" :prefix-icon="X" @click="set(field.key, undefined)">Quitar</Button>
        <label v-else><Icon :icon="ImageUp" size="sm" />{{ uploading === field.key ? 'Subiendo…' : 'Subir' }}<input type="file" accept="image/*" class="sr-only" :disabled="Boolean(uploading)" @change="upload(field.key, $event)"></label>
        <p v-if="failure" role="alert">{{ failure }}</p>
      </div>
      <fieldset v-else-if="field.type === 'list' || field.type === 'tree'" class="knote-form-list"><legend>{{ field.label }}</legend>
        <div v-for="(item, index) in itemsOf(field)" :key="index" class="knote-form-item" :data-open="openItem(field) === index || undefined" :data-simple="simple(field) || undefined">
          <div>
            <ComponentForm v-if="simple(field)" :id="`${id}-${field.key}-${index}`" :fields="fieldsOf(field, item)" :value="item" :root="field.type === 'tree' ? item : whole" @change="changeItem(field, index, $event)" />
            <button v-else type="button" :aria-expanded="openItem(field) === index" @click="open = { ...open, [field.key]: openItem(field) === index ? null : index }"><Icon :icon="ChevronDown" size="xs" /><span>{{ nameOf(field, item, index) }}</span></button>
            <span role="group" :aria-label="`Acciones de ${nameOf(field, item, index)}`">
              <button type="button" aria-label="Subir" title="Subir" :disabled="!index" @click="moveItem(field, index, index - 1)"><Icon :icon="ArrowUp" size="xs" /></button><button type="button" aria-label="Bajar" title="Bajar" :disabled="index === itemsOf(field).length - 1" @click="moveItem(field, index, index + 1)"><Icon :icon="ArrowDown" size="xs" /></button>
              <button v-if="!simple(field)" type="button" aria-label="Duplicar" title="Duplicar" @click="setItems(field, [...itemsOf(field).slice(0, index + 1), { ...item }, ...itemsOf(field).slice(index + 1)], index + 1)"><Icon :icon="Copy" size="xs" /></button><button type="button" aria-label="Quitar" title="Quitar" @click="setItems(field, itemsOf(field).filter((_, at) => at !== index))"><Icon :icon="Trash2" size="xs" /></button>
            </span>
          </div>
          <ComponentForm v-if="!simple(field) && openItem(field) === index" :id="`${id}-${field.key}-${index}`" :fields="fieldsOf(field, item)" :value="item" :root="field.type === 'tree' ? item : whole" @change="changeItem(field, index, $event)" />
        </div>
        <Button variant="soft" color="neutral" size="sm" :prefix-icon="Plus" :disabled="itemsOf(field).length >= 60" @click="setItems(field, [...itemsOf(field), field.type === 'tree' ? { piece: 'text', text: 'Texto' } : newItem(field)], itemsOf(field).length)">Añadir {{ field.type === 'tree' ? 'pieza' : field.item?.toLowerCase() }}</Button>
      </fieldset>
    </div>
  </div>
</template>
