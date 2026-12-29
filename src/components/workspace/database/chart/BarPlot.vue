<script setup lang="ts">
import { computed } from 'vue';
import { axisOf, tickText, type Chart, type ChartPanel, type ChartValue } from '@/domain/database/charts';
import { formatNumber } from '@/domain/database/properties';
import { countLabel } from '../context';
import { seriesTone } from './chart-tools';

/** One line for each group, read from top to bottom: bars from zero, or dots on a scale that can start further up. */
const props = defineProps<{ chart: Chart; panel: ChartPanel; dots?: boolean }>();
const stacked = computed(() => !props.dots && props.chart.stack);
const axis = computed(() => axisOf(props.panel.low, props.panel.high, !props.dots, 5));
/** A few parts of one total are measured against it: a third fills a third. */
const whole = computed(() => single.value && shares.value && !stacked.value && !props.chart.baseline && !judged.value && !props.chart.hidden && props.chart.target === undefined && props.chart.groups.length <= 8 && props.panel.low >= 0 && total.value > 0);
/** Bars need no round numbers at the end, because each one carries its figure. */
const range = computed(() => props.dots ? { min: axis.value.min, max: axis.value.max } : whole.value ? { min: 0, max: total.value } : { min: Math.min(0, props.panel.low), max: stacked.value === 'percent' ? 1 : Math.max(0, props.panel.high) || 1 });
const place = (value: number) => (value - range.value.min) / (range.value.max - range.value.min) * 100;
const single = computed(() => props.panel.series.length === 1);
const judged = computed(() => single.value && !props.chart.legend && Boolean(props.panel.series[0].better || props.panel.series[0].values.some((value) => value.best)));
const total = computed(() => props.panel.series.flatMap((series) => series.values).reduce((sum, value) => sum + (value.value ?? 0), 0));
const shares = computed(() => ['sum', 'count'].some((kind) => props.panel.series[0].id.endsWith('-' + kind)) || Boolean(props.chart.stack));

interface Lane { key: string; name: string; tone?: string; value: ChartValue; left: number; width: number; negative: boolean }
const rows = computed(() => props.chart.groups.map((group, index) => {
  let offset = 0;
  const sum = props.panel.series.reduce((all, series) => all + Math.max(0, series.values[index].value ?? 0), 0);
  const lanes = props.panel.series.map((series): Lane => {
    const value = series.values[index];
    const number = value.value ?? 0;
    const tone = seriesTone(series, props.panel) ?? (judged.value ? undefined : group.color);
    if (stacked.value) {
      const size = stacked.value === 'percent' ? (sum ? Math.max(0, number) / sum : 0) : Math.max(0, number);
      const lane = { key: series.id, name: series.name, tone, value, left: place(offset), width: place(offset + size) - place(offset), negative: false };
      offset += size;
      return lane;
    }
    const [from, to] = [place(Math.min(0, number)), place(Math.max(0, number))];
    return { key: series.id, name: series.name, tone, value, left: props.dots ? place(number) : from, width: to - from, negative: number < 0 };
  });
  const known = lanes.filter((lane) => lane.value.value !== null);
  const part = shares.value && single.value && total.value > 0 && (lanes[0].value.value ?? -1) >= 0 ? formatNumber((lanes[0].value.value ?? 0) / total.value * 100, { type: 'percent', decimals: 0 }) : '';
  return {
    group, lanes, part, sum: stacked.value ? formatNumber(sum, props.panel.look) : '', isBase: props.chart.baseline === group.name,
    span: known.length > 1 ? { left: Math.min(...known.map((lane) => lane.left)), right: Math.max(...known.map((lane) => lane.left)) } : null,
  };
}));
const target = computed(() => props.chart.target === undefined || stacked.value === 'percent' ? null : place(props.chart.target));
</script>

<template>
  <ol class="knote-bars" :data-dots="dots || undefined" :data-whole="whole || undefined" :data-judged="judged || undefined" :data-many="(!single && !stacked && !dots) || undefined">
    <li v-for="(row, index) in rows" :key="row.group.id" tabindex="0" :style="{ '--knote-turn': index }">
      <span class="knote-bars-name" :title="row.group.name"><i v-if="row.group.color && !single" :data-tone="row.group.color" aria-hidden="true" /><span>{{ row.group.name }}</span></span>
      <div v-if="dots || stacked" class="knote-bars-track">
        <span v-if="row.span && dots" class="knote-bars-span" :style="{ left: row.span.left + '%', width: row.span.right - row.span.left + '%' }" />
        <template v-for="lane in row.lanes" :key="lane.key"><i v-if="lane.value.value !== null" :class="dots ? 'knote-bars-dot' : 'knote-bars-part'" :data-tone="lane.tone" :data-best="lane.value.best || undefined" :style="dots ? { left: lane.left + '%' } : { left: lane.left + '%', width: lane.width + '%' }" /></template>
        <span v-if="target !== null" class="knote-bars-target" :style="{ left: target + '%' }" />
      </div>
      <div v-else class="knote-bars-lanes">
        <div v-for="lane in row.lanes" :key="lane.key" class="knote-bars-track"><i v-if="lane.value.value !== null" class="knote-bars-fill" :data-tone="lane.tone" :data-best="lane.value.best || undefined" :data-negative="lane.negative || undefined" :style="{ left: lane.left + '%', width: lane.width + '%' }" /><span v-if="target !== null" class="knote-bars-target" :style="{ left: target + '%' }" /></div>
      </div>
      <div class="knote-bars-values">
        <template v-if="stacked"><b>{{ stacked === 'percent' ? '' : row.sum }}</b></template>
        <template v-else-if="single || !dots">
          <span v-for="lane in row.lanes" :key="lane.key" :data-best="lane.value.best || undefined"><b>{{ lane.value.text }}</b><small v-if="lane.value.change" :data-good="lane.value.change.good">{{ lane.value.change.text }}</small><small v-else-if="row.isBase && single">referencia</small><small v-else-if="row.part && !chart.baseline">{{ row.part }}</small></span>
        </template>
      </div>
      <span class="knote-chart-tip" aria-hidden="true"><strong>{{ row.group.name }}</strong><span v-for="lane in row.lanes" :key="lane.key" :data-best="lane.value.best || undefined"><i v-if="!single" :data-tone="lane.tone" />{{ lane.name }}<b>{{ lane.value.text }}{{ lane.value.change ? ' · ' + lane.value.change.text : '' }}</b></span><small>{{ countLabel(row.group.entries.length) }}</small></span>
    </li>
    <li v-if="dots" class="knote-bars-axis" aria-hidden="true"><div><span v-for="tick in axis.ticks" :key="tick" :style="{ left: place(tick) + '%' }">{{ tickText(tick, panel.look) }}</span></div></li>
  </ol>
</template>
