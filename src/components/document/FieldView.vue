<script setup lang="ts">
import { computed } from 'vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Textarea from '@/components/ui/Textarea.vue';
import type { ComponentData } from '@/domain/components/catalog';

const props = defineProps<{ id: string; data: ComponentData; readonly?: boolean }>();
const emit = defineEmits<{ change: [data: ComponentData, group?: string] }>();
const kind = computed(() => String(props.data.kind ?? 'text'));
const title = computed(() => String(props.data.title ?? ''));
const hint = computed(() => typeof props.data.hint === 'string' ? props.data.hint : undefined);
const value = computed(() => String(props.data.value ?? ''));
const options = computed(() => ((props.data.options ?? []) as string[]).map((item) => ({ value: item, label: item })));
function set(next: string, group?: string): void {
  if (!props.readonly && next !== value.value) emit('change', { ...props.data, value: next }, group);
}
</script>

<template>
  <div class="knote-c-field">
    <Textarea v-if="kind === 'long'" :id="id + '-field'" :label="title" :hint="hint" variant="surface" :rows="3" auto-expand resizable="none" :readonly="readonly" :model-value="value" @update:model-value="set($event, 'value')" />
    <Select v-else-if="kind === 'choice'" :id="id + '-field'" :label="title" :hint="hint" variant="surface" placeholder="Elige una opción" :options="options" :disabled="readonly" :model-value="value" @update:model-value="set(String($event ?? ''))" />
    <Checkbox v-else-if="kind === 'check'" :id="id + '-field'" :label="title" :hint="hint" variant="surface" :disabled="readonly" :model-value="value === 'true'" @update:model-value="set(String($event))" />
    <fieldset v-else-if="kind === 'scale'" class="knote-c-scale" :disabled="readonly"><legend>{{ title }}</legend><div role="radiogroup" :aria-label="title"><button v-for="step in 10" :key="step" type="button" role="radio" :aria-checked="value === String(step)" @click="set(String(step))">{{ step }}</button></div><small v-if="hint">{{ hint }}</small></fieldset>
    <Input v-else :id="id + '-field'" :label="title" :hint="hint" :type="kind === 'number' ? 'number' : kind === 'date' ? 'date' : 'text'" variant="surface" autocomplete="off" :disabled="readonly" :model-value="value" @update:model-value="set(String($event), 'value')" />
  </div>
</template>
