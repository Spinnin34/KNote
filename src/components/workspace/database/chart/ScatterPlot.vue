<script setup lang="ts">
import { computed, ref } from 'vue';
import { axisOf, tickText, type Chart, type ChartAxis, type ChartDot } from '@/domain/database/charts';
import ChartTip from './ChartTip.vue';
import { shorten, textWidth, useWidth } from './chart-tools';

/** One figure against another, such as quality against cost. */
const props = defineProps<{ dots: NonNullable<Chart['dots']>; height: number }>();
const emit = defineEmits<{ open: [id: string] }>();
const { box, width } = useWidth();
const list = computed(() => props.dots.list);
const extent = (values: number[]) => [Math.min(...values), Math.max(...values)] as const;
const across = computed(() => axisOf(...extent(list.value.map((dot) => dot.x)), false, Math.max(3, Math.floor(width.value / 110))));
const upward = computed(() => axisOf(...extent(list.value.map((dot) => dot.y)), false, 5));
const margin = computed(() => ({ top: 34, bottom: 52, right: 22, left: Math.ceil(Math.max(...upward.value.ticks.map((tick) => textWidth(tickText(tick, props.dots.y.look))))) + 16 }));
const x = (value: number) => margin.value.left + (width.value - margin.value.left - margin.value.right) * (value - across.value.min) / (across.value.max - across.value.min);
const y = (value: number) => margin.value.top + (props.height - margin.value.top - margin.value.bottom) * (1 - (value - upward.value.min) / (upward.value.max - upward.value.min));
const hint = (axis: ChartAxis) => axis.name + (axis.better ? axis.better === 'higher' ? ' · más es mejor' : ' · menos es mejor' : '');
const front = computed(() => { const best = list.value.filter((dot) => dot.front).sort((left, right) => left.x - right.x); return best.length > 1 ? 'M' + best.map((dot) => `${x(dot.x).toFixed(1)} ${y(dot.y).toFixed(1)}`).join('L') : ''; });

interface Label { id: string; text: string; x: number; y: number; anchor: 'start' | 'end' | 'middle'; front?: boolean }
/** Each name looks for a free side of its dot. The ones that find none are read by pointing at them. */
const labels = computed(() => {
  const taken = list.value.map((dot) => ({ left: x(dot.x) - 7, right: x(dot.x) + 7, top: y(dot.y) - 7, bottom: y(dot.y) + 7 }));
  return [...list.value].sort((left, right) => Number(right.front ?? false) - Number(left.front ?? false)).slice(0, 60).flatMap((dot): Label[] => {
    const text = shorten(dot.name, 150);
    const [size, cx, cy] = [textWidth(text), x(dot.x), y(dot.y)];
    for (const [anchor, dx, dy] of [['start', 11, 4], ['end', -11, 4], ['middle', 0, -12], ['middle', 0, 20]] as const) {
      const left = cx + dx - (anchor === 'end' ? size : anchor === 'middle' ? size / 2 : 0);
      const area = { left, right: left + size, top: cy + dy - 11, bottom: cy + dy + 4 };
      if (area.left < margin.value.left || area.right > width.value - 4 || taken.some((other) => area.left < other.right && area.right > other.left && area.top < other.bottom && area.bottom > other.top)) continue;
      taken.push(area);
      return [{ id: dot.id, text, x: cx + dx, y: cy + dy, anchor, front: dot.front }];
    }
    return [];
  });
});
const active = ref<ChartDot | null>(null);
const tip = computed(() => active.value && {
  x: x(active.value.x), y: y(active.value.y), title: active.value.name, note: active.value.front ? 'Ninguno lo supera en las dos cosas a la vez' : undefined,
  rows: [...(active.value.group ? [{ name: active.value.group, text: '', tone: active.value.color }] : []), { name: props.dots.y.name, text: active.value.yText }, { name: props.dots.x.name, text: active.value.xText }],
});
</script>

<template>
  <div ref="box" class="knote-plot" @pointerleave="active = null">
    <svg :width="width" :height="height" :viewBox="`0 0 ${width} ${height}`" role="group" :aria-label="`${dots.y.name} frente a ${dots.x.name}`">
      <g class="knote-plot-grid">
        <template v-for="tick in upward.ticks" :key="'y' + tick"><line :x1="margin.left" :x2="width - margin.right" :y1="y(tick)" :y2="y(tick)" /><text :x="margin.left - 10" :y="y(tick) + 4" text-anchor="end">{{ tickText(tick, dots.y.look) }}</text></template>
        <template v-for="tick in across.ticks" :key="'x' + tick"><line :x1="x(tick)" :x2="x(tick)" :y1="margin.top" :y2="height - margin.bottom" /><text :x="x(tick)" :y="height - margin.bottom + 18" text-anchor="middle">{{ tickText(tick, dots.x.look) }}</text></template>
      </g>
      <text class="knote-plot-axis" :x="0" :y="14">{{ hint(dots.y) }}</text>
      <text class="knote-plot-axis" :x="width - margin.right" :y="height - 6" text-anchor="end">{{ hint(dots.x) }}</text>
      <path v-if="front" class="knote-plot-front" :d="front" />
      <circle v-for="dot in list" :key="dot.id" class="knote-plot-dot" :cx="x(dot.x)" :cy="y(dot.y)" :r="active?.id === dot.id ? 8 : 6" :data-tone="dot.color" :data-front="dot.front || undefined" tabindex="0" role="button" :aria-label="`${dot.name}: ${dots.y.name} ${dot.yText}, ${dots.x.name} ${dot.xText}`"
        @pointerenter="active = dot" @focus="active = dot" @blur="active = null" @click="emit('open', dot.id)" @keydown.enter="emit('open', dot.id)" />
      <text v-for="label in labels" :key="label.id" class="knote-plot-name" :x="label.x" :y="label.y" :text-anchor="label.anchor" :data-front="label.front || undefined">{{ label.text }}</text>
    </svg>
    <ChartTip v-if="tip" v-bind="tip" :width="width" />
  </div>
</template>
