<script setup lang="ts">
import type { Tone } from '@/domain/workspace/types';
/** What is under the pointer. It stays inside the drawing. */
defineProps<{ x: number; y: number; width: number; title: string; rows: readonly { name: string; text: string; tone?: Tone; best?: boolean }[]; note?: string }>();
</script>

<template>
  <div class="knote-chart-tip" :data-side="x > width / 2 ? 'left' : 'right'" :style="{ left: x + 'px', top: y + 'px' }" aria-hidden="true">
    <strong>{{ title }}</strong>
    <span v-for="row in rows" :key="row.name" :data-best="row.best || undefined"><i :data-tone="row.tone" />{{ row.name }}<b>{{ row.text }}</b></span>
    <small v-if="note">{{ note }}</small>
  </div>
</template>
