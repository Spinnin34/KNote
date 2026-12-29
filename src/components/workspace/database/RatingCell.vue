<script setup lang="ts">
import { Star } from '@lucide/vue';
const props = defineProps<{ label: string; value: number | null; readonly?: boolean }>();
const emit = defineEmits<{ change: [value: number | ''] }>();
</script>

<template>
  <span v-if="readonly" class="knote-rating" role="img" :aria-label="(value ?? 0) + ' de 5'"><Star v-for="star in 5" :key="star" :data-on="star <= (value ?? 0) || undefined" /></span>
  <span v-else class="knote-rating" role="group" :aria-label="label">
    <button v-for="star in 5" :key="star" type="button" :aria-label="star + ' de 5'" :aria-pressed="star === props.value" @click="emit('change', star === props.value ? '' : star)"><Star :data-on="star <= (value ?? 0) || undefined" /></button>
  </span>
</template>
