<script setup lang="ts">
import { computed } from 'vue';
import Icon from '@/components/ui/Icon.vue';
import { entryDescription } from '@/domain/workspace/entry-text';
import { propertyValue } from '@/domain/database/properties';
import { entryTone } from '@/domain/database/views';
import { entryCover } from '@/lib/entry-images';
import type { PageEntry } from '@/domain/workspace/types';
import { useDatabase } from './context';
import EntryImage from './EntryImage.vue';
import PropertyValue from './PropertyValue.vue';

/** What a card says, the same on a board and in a gallery. */
const props = defineProps<{ entry: PageEntry; without?: string; coverSpace?: boolean }>();
const { page, view, visible, properties, icon, iconStyle, token } = useDatabase();
const cover = computed(() => entryCover(page.value, props.entry, view.value.cover, properties.value));
const shown = computed(() => visible.value.filter((property) => {
  if (property.id === props.without || property.id === view.value.cover || property.id === 'content') return false;
  const value = propertyValue(page.value, props.entry, property);
  return value !== null && value !== false && !(Array.isArray(value) && !value.length);
}));
/** Without a picture, the space takes the colour of the entry's first choice and its initial. */
const tone = computed(() => entryTone(page.value, props.entry, properties.value.find((property) => property.field && property.kind === 'choice')?.id) ?? 'gray');
const initial = computed(() => [...props.entry.title.trim()][0]?.toLocaleUpperCase('es') ?? '');
const description = computed(() => visible.value.some((property) => property.id === 'content') && !props.entry.subtasks?.length ? entryDescription(props.entry) : '');
const subtasks = computed(() => props.entry.subtasks ?? []);
</script>

<template>
  <div v-if="cover || coverSpace" class="knote-card-cover" :data-empty="!cover || undefined" :data-tone="cover ? undefined : tone"><EntryImage v-if="cover" :source="cover" :token="token" /><Icon v-else-if="entry.icon || !initial" :icon="icon(entry)" size="lg" :style="iconStyle(entry)" aria-hidden="true" /><span v-else aria-hidden="true">{{ initial }}</span></div>
  <div class="knote-card-body">
    <h3 class="knote-board-card-heading"><Icon v-if="entry.icon && (cover || !coverSpace)" :icon="icon(entry)" size="sm" :style="iconStyle(entry)" aria-hidden="true" /><span>{{ entry.title || 'Sin título' }}</span></h3>
    <div v-if="subtasks.length" class="knote-board-subtasks" :aria-label="subtasks.length + ' subtareas'">
      <span v-for="subtask in subtasks.slice(0, 3)" :key="subtask.id" :class="{ 'knote-subtask-is-done': subtask.done }"><i class="knote-board-task-completion" aria-hidden="true" /><span>{{ subtask.title }}</span></span>
      <small v-if="subtasks.length > 3">+{{ subtasks.length - 3 }} más</small>
    </div>
    <p v-if="description" class="knote-board-card-content">{{ description }}</p>
    <dl v-if="shown.length" class="knote-card-properties">
      <div v-for="property in shown" :key="property.id" :data-kind="property.kind" :data-type="property.type"><dt :class="{ 'sr-only': !(property.kind === 'number' && property.type !== 'rating' && property.type !== 'progress') }">{{ property.name }}</dt><dd><PropertyValue :page="page" :entry="entry" :property="property" :token="token" /></dd></div>
    </dl>
  </div>
</template>
