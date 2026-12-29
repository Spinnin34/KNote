<script setup lang="ts">
import { computed, ref } from 'vue';
import { axisOf, tickText, type Chart, type ChartPanel, type ChartSeries } from '@/domain/database/charts';
import { formatNumber } from '@/domain/database/properties';
import ChartTip from './ChartTip.vue';
import { seriesTone, shorten, textWidth, useWidth } from './chart-tools';

/** Columns, lines and areas: groups from left to right and figures from bottom to top. */
const props = defineProps<{ chart: Chart; panel: ChartPanel; height: number }>();
const { box, width } = useWidth();
const kind = computed(() => props.chart.style === 'columns' ? 'columns' : props.chart.style === 'area' ? 'area' : 'line');
const share = computed(() => props.chart.stack === 'percent');
const look = computed(() => share.value ? { type: 'percent' as const } : props.panel.look);
const axis = computed(() => share.value ? { min: 0, max: 100, ticks: [0, 25, 50, 75, 100] } : axisOf(props.panel.low, props.panel.high, kind.value !== 'line', props.height < 220 ? 3 : 5));
const count = computed(() => props.chart.groups.length);
/** Names at the end of the lines, when there is room and they do not step on each other. */
const named = computed(() => kind.value === 'line' && props.panel.series.length > 1 && props.panel.series.length <= 5 && width.value > 560);
const margin = computed(() => ({
  top: 18, bottom: 30, left: Math.ceil(Math.max(...axis.value.ticks.map((tick) => textWidth(tickText(tick, look.value))))) + 14,
  right: named.value ? Math.min(150, Math.max(...props.panel.series.map((series) => textWidth(series.name))) + 22) : 14,
}));
const inner = computed(() => ({ width: Math.max(60, width.value - margin.value.left - margin.value.right), height: props.height - margin.value.top - margin.value.bottom }));
const y = (value: number) => margin.value.top + inner.value.height * (1 - (value - axis.value.min) / (axis.value.max - axis.value.min));
const band = computed(() => inner.value.width / Math.max(1, count.value));
// Lines start at the edge; columns need room at both sides.
const x = (index: number) => kind.value !== 'columns' && count.value > 1 ? margin.value.left + inner.value.width * index / (count.value - 1) : margin.value.left + band.value * (index + .5);
const step = computed(() => kind.value === 'columns' ? band.value : inner.value.width / Math.max(1, count.value - 1));

const labels = computed(() => {
  const longest = Math.max(...props.chart.groups.map((group) => textWidth(group.name)));
  const every = count.value <= 12 && step.value > 34 ? 1 : Math.max(1, Math.ceil((Math.min(longest, 90) + 14) / step.value));
  return props.chart.groups.flatMap((group, index) => index % every ? [] : [{ index, text: shorten(group.name, Math.max(28, step.value * every - 10)), full: group.name,
    // The first and the last lean inwards instead of being cut.
    anchor: kind.value === 'columns' || (index && index < count.value - 1) || count.value === 1 ? 'middle' : index ? 'end' : 'start' }]);
});
/** Values as they are drawn: on top of each other, or each from the ground. */
const drawn = computed(() => {
  const floor = props.chart.groups.map(() => 0);
  return props.panel.series.map((series) => ({
    series, tone: seriesTone(series, props.panel),
    points: series.values.map((value, index) => {
      if (!props.chart.stack) return value.value === null ? null : { from: Math.max(axis.value.min, Math.min(axis.value.max, 0)), to: value.value };
      const sum = props.panel.series.reduce((all, item) => all + Math.max(0, item.values[index].value ?? 0), 0);
      const size = Math.max(0, value.value ?? 0) * (share.value ? (sum ? 100 / sum : 0) : 1);
      const from = floor[index];
      floor[index] += size;
      return { from, to: from + size };
    }),
  }));
});
const judged = computed(() => props.panel.series.length === 1 && !props.chart.legend && props.panel.series[0].values.some((value) => value.best));
const columns = computed(() => {
  if (kind.value !== 'columns') return [];
  const lanes = props.chart.stack ? 1 : drawn.value.length;
  const room = Math.min(band.value * .72, lanes * 46);
  const size = Math.max(2, (room - (lanes - 1) * 2) / lanes);
  return drawn.value.flatMap(({ series, tone, points }, lane) => points.flatMap((point, index) => {
    if (!point) return [];
    const left = x(index) - room / 2 + (props.chart.stack ? 0 : lane * (size + 2));
    const [top, bottom] = [y(Math.max(point.from, point.to)), y(Math.min(point.from, point.to))];
    const height = Math.max(point.to === point.from ? 0 : 1.5, bottom - top - (props.chart.stack && lane ? 2 : 0));
    const last = !props.chart.stack || drawn.value.slice(lane + 1).every((other) => { const next = other.points[index]; return !next || next.to === next.from; });
    const round = last ? Math.min(4, size / 2, height) : 0;
    const up = point.to >= point.from;
    const path = up ? `M${left} ${top + height}V${top + round}q0 ${-round} ${round} ${-round}h${size - 2 * round}q${round} 0 ${round} ${round}V${top + height}Z` : `M${left} ${top}V${top + height - round}q0 ${round} ${round} ${round}h${size - 2 * round}q${round} 0 ${round} ${-round}V${top}Z`;
    const value = series.values[index];
    return [{ key: series.id + index, index, path, tone: tone ?? (judged.value ? undefined : props.chart.groups[index].color), best: value.best, text: value.text, x: left + size / 2, y: up ? top - 6 : top + height + 13, size }];
  }));
});
const written = computed(() => !props.chart.stack && columns.value.length > 0 && columns.value.every((column) => textWidth(column.text) <= Math.max(column.size + 12, count.value > 1 && props.panel.series.length === 1 ? band.value - 4 : 0)));
function route(points: readonly ({ from: number; to: number } | null)[], end: 'from' | 'to'): string {
  let open = false;
  return points.map((point, index) => { if (!point) { open = false; return ''; } const part = `${open ? 'L' : 'M'}${x(index).toFixed(1)} ${y(point[end]).toFixed(1)}`; open = true; return part; }).join('');
}
function surface(points: readonly ({ from: number; to: number } | null)[]): string {
  const known = points.flatMap((point, index) => point ? [{ ...point, index }] : []);
  return known.length ? `M${known.map((point) => `${x(point.index).toFixed(1)} ${y(point.to).toFixed(1)}`).join('L')}L${known.reverse().map((point) => `${x(point.index).toFixed(1)} ${y(point.from).toFixed(1)}`).join('L')}Z` : '';
}
const lines = computed(() => kind.value === 'columns' ? [] : drawn.value.map(({ series, tone, points }) => ({
  series, tone, path: route(points, 'to'), area: kind.value === 'area' ? surface(points) : '',
  // With few points each one is marked. A lonely one would not be seen otherwise.
  marks: points.flatMap((point, index) => point && (count.value <= 24 || (!points[index - 1] && !points[index + 1])) ? [{ index, x: x(index), y: y(point.to), best: series.values[index].best }] : []),
})));
const ends = computed(() => {
  if (!named.value) return [];
  const list = lines.value.flatMap(({ series, tone }) => { const index = series.values.reduce((last, value, place) => value.value === null ? last : place, -1); return index < 0 ? [] : [{ id: series.id, name: shorten(series.name, 128), tone, y: y(series.values[index].value!) + 4 }]; }).sort((left, right) => left.y - right.y);
  list.forEach((item, index) => { if (index) item.y = Math.max(item.y, list[index - 1].y + 15); });
  return list;
});

const active = ref<number | null>(null);
function point(event: PointerEvent): void {
  const left = event.clientX - (event.currentTarget as Element).getBoundingClientRect().left - margin.value.left;
  const index = kind.value === 'columns' || count.value < 2 ? Math.floor(left / band.value) : Math.round(left / step.value);
  active.value = Math.max(0, Math.min(count.value - 1, index));
}
function key(event: KeyboardEvent): void {
  const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!move) { if (event.key === 'Escape') active.value = null; return; }
  event.preventDefault();
  active.value = Math.max(0, Math.min(count.value - 1, (active.value ?? (move > 0 ? -1 : count.value)) + move));
}
const partOf = (series: ChartSeries, index: number) => { const sum = props.panel.series.reduce((all, item) => all + Math.max(0, item.values[index].value ?? 0), 0); return share.value && sum ? ` · ${formatNumber((series.values[index].value ?? 0) / sum * 100, { type: 'percent', decimals: 0 })}` : ''; };
const tip = computed(() => {
  const index = active.value;
  if (index === null || !props.chart.groups[index]) return null;
  const tops = drawn.value.flatMap(({ points }) => points[index] ? [y(points[index].to)] : []);
  return {
    x: x(index), y: Math.max(margin.value.top, Math.min(...tops, props.height - 90)), title: props.chart.groups[index].name,
    rows: drawn.value.map(({ series, tone }) => ({ name: series.name, text: series.values[index].text + partOf(series, index) + (series.values[index].change ? ' · ' + series.values[index].change!.text : ''), tone: tone ?? undefined, best: series.values[index].best })),
  };
});
</script>

<template>
  <div ref="box" class="knote-plot" @pointerleave="active = null">
    <svg :width="width" :height="height" :viewBox="`0 0 ${width} ${height}`" role="img" tabindex="0" :aria-label="`${panel.name} por ${chart.by}. Los datos están en la tabla de debajo`" @pointermove="point" @keydown="key" @blur="active = null">
      <g class="knote-plot-grid"><template v-for="tick in axis.ticks" :key="tick"><line :x1="margin.left" :x2="width - margin.right" :y1="y(tick)" :y2="y(tick)" :data-zero="tick === 0 || undefined" /><text :x="margin.left - 10" :y="y(tick) + 4" text-anchor="end">{{ tickText(tick, look) }}</text></template></g>
      <g class="knote-plot-labels"><text v-for="label in labels" :key="label.index" :x="x(label.index)" :y="height - 9" :text-anchor="label.anchor">{{ label.text }}<title>{{ label.full }}</title></text></g>
      <rect v-if="active !== null && kind === 'columns'" class="knote-plot-band" :x="margin.left + band * active" :y="margin.top - 8" :width="band" :height="inner.height + 8" rx="6" />
      <line v-if="active !== null && kind !== 'columns'" class="knote-plot-cross" :x1="x(active)" :x2="x(active)" :y1="margin.top" :y2="margin.top + inner.height" />
      <g v-for="column in columns" :key="column.key"><path class="knote-plot-column" :d="column.path" :data-tone="column.tone" :data-muted="(judged && !column.best) || undefined" :style="{ '--knote-turn': column.index, transformOrigin: `0 ${y(Math.max(axis.min, 0))}px` }" /><text v-if="written" class="knote-plot-value" :data-best="column.best || undefined" :x="column.x" :y="column.y" text-anchor="middle">{{ column.text }}</text></g>
      <g v-for="line in lines" :key="line.series.id" :data-tone="line.tone">
        <path v-if="line.area" class="knote-plot-area" :d="line.area" :data-stacked="Boolean(chart.stack) || undefined" /><path class="knote-plot-line" :d="line.path" pathLength="1" />
        <circle v-for="mark in line.marks" :key="mark.index" class="knote-plot-mark" :cx="mark.x" :cy="mark.y" :r="mark.best ? 5.5 : active === mark.index ? 5 : 3.5" :data-best="mark.best || undefined" />
      </g>
      <g v-if="chart.target !== undefined && !share" class="knote-plot-target"><line :x1="margin.left" :x2="width - margin.right" :y1="y(chart.target)" :y2="y(chart.target)" /><text :x="width - margin.right - 4" :y="y(chart.target) - 6" text-anchor="end">Objetivo {{ tickText(chart.target, look) }}</text></g>
      <g v-if="ends.length" class="knote-plot-ends"><text v-for="end in ends" :key="end.id" :x="width - margin.right + 10" :y="end.y">{{ end.name }}</text></g>
    </svg>
    <ChartTip v-if="tip" v-bind="tip" :width="width" />
  </div>
</template>
