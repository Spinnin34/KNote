<script setup lang="ts">
import { computed } from 'vue';
import { Trophy } from '@lucide/vue';
import Icon from '@/components/ui/Icon.vue';
import type { Chart, ChartPanel, ChartSeries, ChartValue } from '@/domain/database/charts';

/** Everything against everything: the table of a comparison, where the light says who does well. `plain` leaves only the figures. */
const props = defineProps<{ chart: Chart; panel: ChartPanel; split?: boolean; plain?: boolean }>();
const bounds = (values: readonly ChartValue[]) => { const numbers = values.flatMap((value) => value.value ?? []); return numbers.length ? [Math.min(...numbers), Math.max(...numbers)] as const : [0, 0] as const; };
// Several measures are only comparable within their own column; one measure shared out, in all of them.
const every = computed(() => bounds(props.panel.series.flatMap((series) => series.values)));
const ranges = computed(() => props.panel.series.map((series) => props.split ? every.value : bounds(series.values)));
function heat(series: ChartSeries, column: number, value: ChartValue): string | undefined {
  const [low, high] = ranges.value[column];
  if (props.plain || value.value === null || low === high) return undefined;
  const place = (value.value - low) / (high - low);
  return `${Math.round(4 + (series.better === 'lower' ? 1 - place : place) * 62)}%`;
}
</script>

<template>
  <div class="knote-matrix" :data-plain="plain || undefined" tabindex="0" role="region" :aria-label="`Datos: ${panel.name || chart.name} por ${chart.by}`">
    <table>
      <thead><tr><th scope="col">{{ chart.by }}</th><th v-for="series in panel.series" :key="series.id" scope="col"><span>{{ series.name }}</span><small v-if="series.better && !plain">{{ series.better === 'lower' ? 'menos es mejor' : 'más es mejor' }}</small></th></tr></thead>
      <tbody><tr v-for="(group, index) in chart.groups" :key="group.id"><th scope="row"><i v-if="group.color" :data-tone="group.color" aria-hidden="true" />{{ group.name }}</th>
        <td v-for="(series, column) in panel.series" :key="series.id" :data-best="series.values[index].best || undefined" :style="{ '--knote-heat': heat(series, column, series.values[index]) }"><span><Icon v-if="series.values[index].best" :icon="Trophy" size="xs" /><b>{{ series.values[index].text }}</b><small v-if="series.values[index].change" :data-good="series.values[index].change!.good">{{ series.values[index].change!.text }}</small></span></td>
      </tr></tbody>
    </table>
  </div>
</template>
