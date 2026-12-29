<script setup lang="ts">
import type { EntryGroup } from '@/domain/database/views';
import ChoiceChip from './ChoiceChip.vue';
defineProps<{ group: EntryGroup }>();
</script>

<template>
  <span class="knote-group-title">
    <ChoiceChip v-if="group.color" :name="group.name" :color="group.color" /><span v-else>{{ group.name }}</span>
    <small :data-over="(group.limit !== undefined && group.entries.length > group.limit) || undefined" :title="group.limit ? 'Límite de ' + group.limit : undefined">{{ group.entries.length }}{{ group.limit ? ' / ' + group.limit : '' }}</small>
  </span>
</template>
