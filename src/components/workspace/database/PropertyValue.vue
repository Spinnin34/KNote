<script setup lang="ts">
import { computed } from 'vue';
import { CalendarDays, Check, X } from '@lucide/vue';
import Icon from '@/components/ui/Icon.vue';
import { propertyChoices, propertyText, propertyValue, safeLink, type Property } from '@/domain/database/properties';
import type { PageEntry, WorkspacePage } from '@/domain/workspace/types';
import ChoiceChip from './ChoiceChip.vue';
import EntryImage from './EntryImage.vue';
import RatingCell from './RatingCell.vue';

/** A property to look at: on a card, on a list and on published pages. */
const props = defineProps<{ page: WorkspacePage; entry: PageEntry; property: Property; token?: string }>();
const value = computed(() => propertyValue(props.page, props.entry, props.property));
const text = computed(() => propertyText(props.page, props.entry, props.property));
const chosen = computed(() => {
  if (props.property.kind !== 'choice' && props.property.kind !== 'choices') return [];
  const ids = Array.isArray(value.value) ? value.value : [value.value];
  return propertyChoices(props.page, props.property).filter((choice) => ids.includes(choice.id));
});
const link = computed(() => props.property.type === 'url' ? safeLink(text.value) : props.property.type === 'email' ? 'mailto:' + text.value : null);
const late = computed(() => props.property.type === 'due' && props.entry.status !== 'Hecho' && /^\d{4}-/.test(props.entry.due ?? '') && new Date(props.entry.due + 'T23:59:59').getTime() < Date.now());
</script>

<template>
  <span v-if="chosen.length" class="knote-choice-value"><ChoiceChip v-for="choice in chosen" :key="choice.id" :name="choice.name" :color="choice.color" /></span>
  <span v-else-if="property.kind === 'checkbox'" class="knote-value-check" :data-on="value === true || undefined"><Icon :icon="value === true ? Check : X" size="xs" />{{ property.name }}</span>
  <span v-else-if="property.kind === 'image'" class="knote-image-thumb"><EntryImage v-if="text" :source="text" :token="token" /></span>
  <RatingCell v-else-if="property.type === 'rating'" :label="property.name" :value="typeof value === 'number' ? value : null" readonly />
  <span v-else-if="property.type === 'progress'" class="knote-value-progress" :style="{ '--knote-fill': (value ?? 0) + '%' }"><i aria-hidden="true" />{{ text }}</span>
  <span v-else-if="property.kind === 'date'" class="knote-value-date" :data-late="late || undefined"><Icon :icon="CalendarDays" size="xs" />{{ text }}<span v-if="late" class="sr-only"> (atrasado)</span></span>
  <a v-else-if="link && text" class="knote-value-link" :href="link" target="_blank" rel="noopener noreferrer" @click.stop @keydown.enter.stop>{{ text.replace(/^https?:\/\/(www\.)?/, '') }}</a>
  <span v-else :class="property.kind === 'number' ? 'knote-value-number' : 'knote-value-text'" :data-price="property.type === 'currency' || property.field?.format === 'currency' || undefined">{{ text }}</span>
</template>
