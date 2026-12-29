<script setup lang="ts">
import { computed, ref } from 'vue';
import Input from '@/components/ui/Input.vue';
import { formatNumber, parseNumber } from '@/domain/database/properties';
import type { DatabaseField } from '@/domain/workspace/types';

/** Shows «1.234,50 €» and turns into plain figures while it is being written. */
const props = defineProps<{ id: string; label: string; field: DatabaseField; value: number | null }>();
const emit = defineEmits<{ change: [value: number | ''] }>();
const draft = ref<string | null>(null);
const invalid = ref(false);
const shown = computed(() => draft.value ?? (props.value === null ? '' : formatNumber(props.value, props.field)));
function start(event: FocusEvent): void {
  draft.value = props.value === null ? '' : String(props.value).replace('.', ',');
  const input = event.target as HTMLInputElement;
  requestAnimationFrame(() => { if (document.activeElement === input) input.select(); });
}
function finish(): void {
  if (draft.value === null) return;
  const text = draft.value.trim();
  const next = text ? parseNumber(text) : '';
  draft.value = null;
  invalid.value = false;
  if (next !== null && next !== (props.value ?? '')) emit('change', next);
}
function write(value: string | number): void {
  draft.value = String(value);
  invalid.value = Boolean(draft.value.trim()) && parseNumber(draft.value) === null;
}
</script>

<template>
  <span class="knote-number-cell" :data-progress="field.type === 'progress' || undefined" :style="field.type === 'progress' ? { '--knote-fill': (value ?? 0) + '%' } : undefined">
    <Input :id="id" :label="label" :model-value="shown" type="text" inputmode="decimal" size="sm" variant="surface" :aria-invalid="invalid || undefined" placeholder="—"
      @focus="start" @blur="finish" @update:model-value="write" @keydown.enter.prevent="($event.target as HTMLInputElement).blur()" @keydown.escape.stop.prevent="draft = null; ($event.target as HTMLInputElement).blur()" />
    <i v-if="field.type === 'progress'" aria-hidden="true" />
  </span>
</template>
