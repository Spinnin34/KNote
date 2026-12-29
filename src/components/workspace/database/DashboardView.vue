<script setup lang="ts">
import { computed } from 'vue';
import { ArrowUpRight, Plus } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import { visibleEntries } from '@/domain/database/entries';
import { dashboardPanels } from '@/domain/database/views';
import { useDatabase } from './context';
import ChartFigure from './chart/ChartFigure.vue';

/** The charts of the page side by side, each with its own filters and also with those of the dashboard. */
const { page, view, entries, state, open, setState, addView, readonly } = useDatabase();
const SPANS = { small: 2, medium: 3, large: 6 };
const panels = computed(() => {
  const kept = new Set(entries.value.map((entry) => entry.id));
  const list = dashboardPanels(page.value, view.value).map((item) => ({ item, entries: visibleEntries(page.value, item, state.value.query).entries.filter((entry) => kept.has(entry.id)), size: item.size ?? (item.chart?.style === 'number' ? 'small' : 'medium') }));
  // Whoever is left alone at the end of a line takes what remains of it.
  let line = 0;
  return list.map((item, index) => {
    const span = SPANS[item.size];
    if (line + span > 6) line = 0;
    const next = list[index + 1];
    const wide = !next || line + span + SPANS[next.size] > 6 ? 6 - line : span;
    line = (line + wide) % 6;
    return { ...item, span: wide };
  });
});
function openEntry(id: string): void { const entry = page.value.entries.find((item) => item.id === id); if (entry) open(entry); }
</script>

<template>
  <div v-if="panels.length" class="knote-dashboard">
    <ChartFigure v-for="panel in panels" :key="panel.item.id" :page="page" :view="panel.item" :entries="panel.entries" compact :style="{ '--knote-span': panel.span }" @open="openEntry">
      <template #title><h3><button type="button" :title="'Abrir «' + panel.item.name + '»'" @click="setState({ activeViewId: panel.item.id })">{{ panel.item.name }}<Icon :icon="ArrowUpRight" size="xs" /></button></h3></template>
    </ChartFigure>
  </div>
  <div v-else class="knote-view-empty knote-dashboard-empty"><p>Un panel reúne los gráficos de la página. Todavía no hay ninguno.</p><Button v-if="!readonly" variant="soft" color="neutral" size="sm" :prefix-icon="Plus" @click="addView('chart')">Añadir un gráfico</Button></div>
</template>
