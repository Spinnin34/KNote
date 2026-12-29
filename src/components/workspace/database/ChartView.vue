<script setup lang="ts">
import { computed } from 'vue';
import { findProperty, formatNumber } from '@/domain/database/properties';
import { groupEntries, summarize, SUMMARY_LABELS } from '@/domain/database/views';
import { countLabel, useDatabase } from './context';

const { page, view, entries, properties } = useDatabase();
const measure = computed(() => {
  const chosen = view.value.measure;
  return chosen && (chosen.kind === 'count' || findProperty(page.value, chosen.property)) ? chosen : { property: 'title', kind: 'count' as const };
});
const measured = computed(() => findProperty(page.value, measure.value.property)!);
const by = computed(() => findProperty(page.value, view.value.groupBy) ?? findProperty(page.value, 'status')!);
/** Only totals can be shared out: the parts of an average do not add up to anything. */
const adds = computed(() => measure.value.kind === 'sum' || ['count', 'filled', 'empty', 'checked'].includes(measure.value.kind));
const rows = computed(() => {
  const list = groupEntries(page.value, entries.value, by.value.id, view.value.hideEmpty ?? true).map((group) => {
    const { value, text } = summarize(page.value, group.entries, measure.value);
    return { ...group, value: typeof value === 'number' ? value : 0, text };
  });
  // Dates, columns and ratings have an order of their own; the rest reads better from most to least.
  return ['date', 'number'].includes(by.value.kind) || by.value.type === 'status' ? list : list.sort((left, right) => right.value - left.value);
});
const LIMIT = 24;
const shown = computed(() => rows.value.slice(0, LIMIT));
const peak = computed(() => Math.max(0, ...shown.value.map((row) => Math.abs(row.value))));
const total = computed(() => rows.value.reduce((sum, row) => sum + row.value, 0));
const part = (value: number) => adds.value && total.value > 0 && value >= 0 ? formatNumber(value / total.value * 100, { type: 'percent', decimals: 0 }) : '';
const share = (value: number) => part(value) && part(value) + ' del total';
const name = computed(() => measure.value.kind === 'count' ? 'Elementos' : `${SUMMARY_LABELS[measure.value.kind]} de ${measured.value.name}`);
const tiles = computed(() => {
  const numeric = measured.value.kind === 'number';
  const first = { label: name.value, text: summarize(page.value, entries.value, measure.value).text };
  if (!numeric) return [first];
  const other = (kind: 'average' | 'max' | 'sum') => ({ label: SUMMARY_LABELS[kind], text: summarize(page.value, entries.value, { property: measured.value.id, kind }).text });
  return [first, ...(['sum', 'average', 'max'] as const).filter((kind) => kind !== measure.value.kind).slice(0, 2).map(other), { label: 'Elementos', text: formatNumber(entries.value.length) }];
});
const usable = computed(() => properties.value.length > 0 && entries.value.length > 0);
</script>

<template>
  <figure class="knote-chart" :aria-label="name + ' por ' + by.name.toLocaleLowerCase('es')">
    <dl class="knote-chart-tiles"><div v-for="(tile, index) in tiles" :key="tile.label"><dt v-if="!index"><span class="knote-chart-title">{{ name }} por {{ by.name.toLocaleLowerCase('es') }}</span></dt><dt v-else>{{ tile.label }}</dt><dd>{{ tile.text }}</dd></div></dl>
    <ol v-if="usable" class="knote-chart-bars">
      <li v-for="(row, index) in shown" :key="row.id" tabindex="0" :data-tone="row.color" :style="{ '--knote-bar': peak ? Math.abs(row.value) / peak : 0, '--knote-turn': index }" :data-negative="row.value < 0 || undefined">
        <span class="knote-chart-name" :title="row.name"><i v-if="row.color" aria-hidden="true" /><span>{{ row.name }}</span></span>
        <span class="knote-chart-track" aria-hidden="true"><i /></span>
        <b>{{ row.text }}</b>
        <small>{{ part(row.value) }}</small>
        <span class="knote-chart-tip"><strong>{{ row.name }}</strong>{{ row.text }}<template v-if="measure.kind !== 'count'"> · {{ countLabel(row.entries.length) }}</template><template v-if="share(row.value)"> · {{ share(row.value) }}</template></span>
      </li>
    </ol>
    <p v-else class="knote-view-empty">Todavía no hay datos que dibujar.</p>
    <p v-if="rows.length > LIMIT" class="knote-chart-note">Se muestran {{ LIMIT }} de {{ rows.length }} grupos.</p>
  </figure>
</template>
