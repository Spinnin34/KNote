<script setup lang="ts">
import type { SaveCloudState } from './SaveCloud.vue';

defineProps<{ state: SaveCloudState }>();
/** The whole cloud with its mark inside: the ones from the icon set bite the outline and blur at this size. */
const CLOUD = 'M17.5 20H8.6a6.9 6.9 0 1 1 6.7-8.8h2.2a4.4 4.4 0 1 1 0 8.8Z';
const ALERT = ['M11.6 11.2v3.1', 'M11.6 17h.01'];
const MARKS: Record<SaveCloudState, string[]> = {
  saved: ['m8.4 14.4 2.2 2.2 4.1-4.2'],
  saving: ['M11.6 17v-5.4m-2.4 2.3 2.4-2.4 2.4 2.4'],
  pending: ALERT, conflict: ALERT, error: ALERT,
  offline: ['m9.6 12.5 4 4', 'm13.6 12.5-4 4'],
  local: [],
};
</script>

<template>
  <svg class="knote-save-cloud-glyph" :data-state="state" viewBox="0 2 24 21" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="CLOUD" />
    <g :key="state"><path v-for="mark in MARKS[state]" :key="mark" :d="mark" /></g>
  </svg>
</template>
