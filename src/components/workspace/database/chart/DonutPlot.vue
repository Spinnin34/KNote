<script setup lang="ts">
import { computed, ref } from 'vue';
import { SERIES_TONES, type Chart, type ChartPanel } from '@/domain/database/charts';
import { formatNumber } from '@/domain/database/properties';

/** The parts of a total, with each one written beside it. */
const props = defineProps<{ chart: Chart; panel: ChartPanel }>();
const RADIUS = 42;
const LENGTH = 2 * Math.PI * RADIUS;
const active = ref<number | null>(null);
const sum = computed(() => props.panel.series[0].values.reduce((all, value) => all + (value.value ?? 0), 0));
const own = computed(() => new Set(props.chart.groups.map((group) => group.color)).size === props.chart.groups.length && props.chart.groups.every((group) => group.color));
const parts = computed(() => {
  let start = 0;
  return props.chart.groups.map((group, index) => {
    const value = props.panel.series[0].values[index];
    const share = sum.value ? (value.value ?? 0) / sum.value : 0;
    const part = { group, value, share, start, tone: own.value || group.id === '-rest' ? group.color : SERIES_TONES[index % SERIES_TONES.length], percent: formatNumber(share * 100, { type: 'percent', decimals: share && share < .01 ? 1 : 0 }) };
    start += share;
    return part;
  });
});
const center = computed(() => active.value === null ? { text: formatNumber(sum.value, props.panel.look), label: 'Total' } : { text: parts.value[active.value].percent, label: parts.value[active.value].group.name });
</script>

<template>
  <div class="knote-donut">
    <div class="knote-donut-ring">
      <svg viewBox="0 0 100 100" aria-hidden="true"><circle v-for="(part, index) in parts" v-show="part.share > 0" :key="part.group.id" cx="50" cy="50" :r="RADIUS" :data-tone="part.tone" :data-dim="(active !== null && active !== index) || undefined"
        :stroke-dasharray="`${Math.max(.4, part.share * LENGTH - (part.share < 1 ? 1.1 : 0))} ${LENGTH}`" :stroke-dashoffset="-part.start * LENGTH" @pointerenter="active = index" @pointerleave="active = null" /></svg>
      <p><strong>{{ center.text }}</strong><span>{{ center.label }}</span></p>
    </div>
    <ul><li v-for="(part, index) in parts" :key="part.group.id" :data-active="active === index || undefined" @pointerenter="active = index" @pointerleave="active = null"><i :data-tone="part.tone" aria-hidden="true" /><span>{{ part.group.name }}</span><b>{{ part.value.text }}</b><small>{{ part.percent }}</small></li></ul>
  </div>
</template>
