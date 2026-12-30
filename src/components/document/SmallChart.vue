<script setup lang="ts">
import { computed, watchEffect } from 'vue';
import ChartFigure from '@/components/workspace/database/chart/ChartFigure.vue';
import { PALETTE, type ComponentData } from '@/domain/components/catalog';
import type { DatabaseView, Tone, WorkspacePage } from '@/domain/workspace/types';
import { useTone } from '@/lib/tones';

/** The charts of the tables, fed with the few figures written in the text. */
const props = defineProps<{ data: ComponentData }>();
const items = computed(() => (props.data.items as { title?: string; value?: number; color?: string }[]).filter((item) => item.title?.trim() && item.value !== undefined));
const single = computed(() => typeof props.data.color === 'string' ? props.data.color : PALETTE[0]);
const unit = computed(() => String(props.data.unit ?? ''));
const page = computed<WorkspacePage>(() => ({
  id: 'component', title: '', type: 'database', parentId: null, content: '', favorite: false, createdAt: 0, updatedAt: 0,
  fields: [
    { id: 'field-name', name: 'Dato', type: 'select', options: items.value.map((item, index) => ({ id: `option-${index}`, name: item.title!, color: (item.color ?? (props.data.style === 'donut' ? PALETTE[index % PALETTE.length] : single.value)) as `#${string}` })) },
    { id: 'field-value', name: String(props.data.title || 'Valor'), type: 'number', ...(unit.value ? { unit: unit.value } : {}) },
  ],
  entries: items.value.map((item, index) => ({ id: `entry-${index}`, title: item.title!, status: 'Por hacer', fields: { 'field-name': `option-${index}`, 'field-value': String(item.value) } })),
}) as WorkspacePage);
const view = computed<DatabaseView>(() => ({
  id: 'view', name: String(props.data.title || 'Gráfico'), type: 'chart', filters: [], match: 'all', sorts: [], hidden: [], groupBy: 'field-name',
  chart: { style: (props.data.style ?? 'bars') as 'bars', measures: [{ property: 'field-value', kind: 'sum' }], highlight: false, limit: 60 },
}));
watchEffect(() => { for (const field of page.value.fields ?? []) for (const option of field.options ?? []) if (option.color) useTone(option.color as Tone); });
</script>

<template>
  <ChartFigure v-if="items.length" :page="page" :view="view" :entries="page.entries" compact><template #title><strong v-if="data.title" class="knote-c-title">{{ data.title }}</strong></template></ChartFigure>
  <p v-else class="knote-c-empty">Añade datos para ver el gráfico.</p>
</template>
