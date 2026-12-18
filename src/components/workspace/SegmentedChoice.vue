<script setup lang="ts" generic="T extends string">
import { computed, ref } from 'vue';

const props = defineProps<{ label: string; options: readonly { id: T; label: string }[]; value: T }>();
const emit = defineEmits<{ change: [value: T] }>();
const root = ref<HTMLElement | null>(null);
const selected = computed(() => Math.max(0, props.options.findIndex((option) => option.id === props.value)));

function pick(index: number, focus = false): void {
  const option = props.options[index];
  if (!option) return;
  if (option.id !== props.value) emit('change', option.id);
  if (focus) root.value?.querySelectorAll<HTMLElement>('[role="radio"]')[index]?.focus();
}
function onKeydown(event: KeyboardEvent): void {
  const step = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  pick((selected.value + step + props.options.length) % props.options.length, true);
}
// Press and slide: the thumb follows the pointer from one option to the next.
function slide(event: PointerEvent): void {
  if (!root.value || (event.type === 'pointermove' && !root.value.hasPointerCapture(event.pointerId))) return;
  if (event.type === 'pointerdown') root.value.setPointerCapture(event.pointerId);
  const rect = root.value.getBoundingClientRect();
  const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
  pick(Math.max(0, Math.min(props.options.length - 1, Math.floor(ratio * props.options.length))));
}
</script>

<template>
  <div
    ref="root" class="knote-segmented" role="radiogroup" :aria-label="label"
    :style="{ '--knote-segments': options.length, '--knote-segment': selected }"
    @keydown="onKeydown" @pointerdown="slide" @pointermove="slide"
  >
    <span class="knote-segmented-thumb" aria-hidden="true" />
    <button
      v-for="(option, index) in options" :key="option.id" type="button" role="radio"
      :aria-checked="index === selected" :tabindex="index === selected ? 0 : -1" @click="pick(index)"
    >{{ option.label }}</button>
  </div>
</template>
