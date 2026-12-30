<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronDown } from '@lucide/vue';
import Icon from '@/components/ui/Icon.vue';
import { buildChart } from '@/domain/database/charts';
import type { DatabaseView, PageEntry, WorkspacePage } from '@/domain/workspace/types';
import AxisPlot from './AxisPlot.vue';
import BarPlot from './BarPlot.vue';
import { seriesTone } from './chart-tools';
import DonutPlot from './DonutPlot.vue';
import MatrixPlot from './MatrixPlot.vue';
import ScatterPlot from './ScatterPlot.vue';

const props = defineProps<{ page: WorkspacePage; view: DatabaseView; entries: readonly PageEntry[]; /** Inside a dashboard, with less room and its own title. */ compact?: boolean }>();
const emit = defineEmits<{ open: [id: string] }>();
const chart = computed(() => buildChart(props.page, props.view, props.entries));
const title = computed(() => chart.value.dots || chart.value.style === 'number' ? chart.value.name : `${chart.value.name} por ${chart.value.by.toLocaleLowerCase('es')}`);
const split = computed(() => Boolean(props.view.chart?.splitBy));
const legend = computed(() => {
  if (chart.value.dots) return chart.value.dots.legend.map((item) => ({ name: item.name, tone: item.color }));
  if (chart.value.legend) return chart.value.legend.map((item) => ({ name: item.name, tone: item.color }));
  if (['matrix', 'donut'].includes(chart.value.style)) return [];
  // Several panels with the same series share one legend.
  const panel = [...chart.value.panels].sort((left, right) => right.series.length - left.series.length)[0];
  return panel && panel.series.length > 1 ? [...new Map(chart.value.panels.filter((item) => item.series.length > 1).flatMap((item) => item.series.map((series) => [series.name, { name: series.name, tone: seriesTone(series, item) }] as const))).values()] : [];
});
const table = ref(false);
const plotted = computed(() => !chart.value.problem && !['matrix', 'number'].includes(chart.value.style) && chart.value.panels.length > 0);
const height = computed(() => props.compact ? 230 : chart.value.panels.length > 1 ? 240 : 320);
</script>

<template>
  <figure class="knote-chart" :data-style="chart.style" :data-compact="compact || undefined" :aria-label="compact ? view.name : title">
    <figcaption>
      <slot name="title"><span class="knote-chart-title">{{ title }}</span></slot>
      <p v-if="view.note">{{ view.note }}</p>
      <dl v-if="chart.tiles.length && !(compact && chart.style !== 'number')" class="knote-chart-tiles"><div v-for="tile in chart.tiles" :key="tile.label"><dt>{{ tile.label }}</dt><dd>{{ tile.text }}</dd><dd v-if="tile.note" class="knote-chart-tile-note">{{ tile.note }}</dd><span v-if="tile.progress !== undefined" class="knote-chart-progress" :style="{ '--knote-fill': tile.progress * 100 + '%' }" aria-hidden="true" /></div></dl>
      <ul v-if="legend.length" class="knote-chart-legend" aria-label="Series"><li v-for="item in legend" :key="item.name"><i :data-tone="item.tone" aria-hidden="true" />{{ item.name }}</li></ul>
    </figcaption>
    <p v-if="chart.problem" class="knote-view-empty">{{ chart.problem }}</p>
    <ScatterPlot v-else-if="chart.dots" :dots="chart.dots" :height="compact ? 300 : 420" @open="emit('open', $event)" />
    <div v-else-if="chart.panels.length" class="knote-chart-panels" :data-many="chart.panels.length > 1 || undefined">
      <section v-for="panel in chart.panels" :key="panel.id" :aria-label="panel.name || undefined">
        <h3 v-if="chart.panels.length > 1">{{ panel.name }}<small v-if="panel.better">{{ panel.better === 'lower' ? 'menos es mejor' : 'más es mejor' }}</small></h3>
        <BarPlot v-if="chart.style === 'bars' || chart.style === 'dots'" :chart="chart" :panel="panel" :dots="chart.style === 'dots'" />
        <DonutPlot v-else-if="chart.style === 'donut'" :chart="chart" :panel="panel" />
        <MatrixPlot v-else-if="chart.style === 'matrix'" :chart="chart" :panel="panel" :split="split" />
        <AxisPlot v-else :chart="chart" :panel="panel" :height="height" />
      </section>
    </div>
    <footer v-if="!chart.problem && (plotted || chart.hidden || chart.target !== undefined || chart.baseline)" class="knote-chart-foot">
      <span v-if="chart.target !== undefined && ['bars', 'dots'].includes(chart.style)"><i class="knote-chart-target-key" aria-hidden="true" />Objetivo {{ chart.target.toLocaleString('es-ES') }}</span>
      <span v-if="chart.baseline">Comparado con {{ chart.baseline }}</span>
      <span v-if="chart.hidden">{{ chart.hidden === 1 ? 'Falta 1 grupo' : `Faltan ${chart.hidden} grupos` }} que no {{ chart.hidden === 1 ? 'cabe' : 'caben' }}</span>
      <button v-if="plotted && !compact" type="button" :aria-expanded="table" @click="table = !table">{{ table ? 'Ocultar los datos' : 'Ver los datos' }}<Icon :icon="ChevronDown" size="xs" /></button>
    </footer>
    <template v-if="table && plotted"><MatrixPlot v-for="panel in chart.panels" :key="panel.id" :chart="chart" :panel="panel" plain /></template>
    <slot name="end" />
  </figure>
</template>
