<script setup lang="ts">
import { computed } from 'vue';
import { ChartArea, ChartColumn, ChartLine, ChartNoAxesColumn, ChartPie, ChartScatter, Ellipsis, Grid3x3, Hash, Plus, Trash2 } from '@lucide/vue';
import type { LucideIcon } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import { buildChart, chartMeasures, chartStyle } from '@/domain/database/charts';
import { findProperty, type Property } from '@/domain/database/properties';
import { CHART_STYLE_LABELS, CHART_STYLES, summariesFor, SUMMARY_LABELS } from '@/domain/database/views';
import type { ChartSettings, ChartStyle, Measure, SummaryKind } from '@/domain/workspace/types';
import { useDatabase } from './context';

/** Everything that shapes a chart. Only what matters to the kind chosen is offered. */
const { page, view, entries, properties, setView } = useDatabase();
const ICONS: Record<ChartStyle, LucideIcon> = { bars: ChartNoAxesColumn, columns: ChartColumn, line: ChartLine, area: ChartArea, donut: ChartPie, dots: Ellipsis, matrix: Grid3x3, scatter: ChartScatter, number: Hash };
const NONE = '-';
const style = computed(() => chartStyle(page.value, view.value));
const settings = computed(() => view.value.chart ?? {});
const measures = computed(() => chartMeasures(page.value, view.value));
const by = computed(() => findProperty(page.value, view.value.groupBy) ?? findProperty(page.value, 'status')!);
const chart = computed(() => buildChart(page.value, view.value, entries.value));
const is = (...styles: ChartStyle[]) => styles.includes(style.value);

function set(change: Partial<ChartSettings>): void {
  const next = Object.fromEntries(Object.entries({ ...settings.value, ...change }).filter(([, value]) => value !== undefined)) as ChartSettings;
  setView({ chart: Object.keys(next).length ? next : undefined });
}
const options = (test: (property: Property) => boolean, empty?: string) => [...(empty ? [{ value: NONE, label: empty }] : []), ...properties.value.filter(test).map(({ id, name }) => ({ value: id as string, label: name }))];
const groupable = (property: Property) => property.type !== 'content' && property.kind !== 'image' && !['url', 'email', 'phone'].includes(property.type);
const numeric = (property: Property) => property.kind === 'number' || property.kind === 'checkbox';
const measurable = computed(() => options(numeric, 'Número de elementos'));
const kinds = (measure: Measure) => { const property = findProperty(page.value, measure.property); return property ? summariesFor(property).map((kind) => ({ value: kind, label: SUMMARY_LABELS[kind] })) : []; };
function setMeasures(list: Measure[]): void {
  const chartOnly = { ...settings.value, measures: list.length > 1 ? list : undefined };
  const next = Object.fromEntries(Object.entries(chartOnly).filter(([, value]) => value !== undefined));
  setView({ measure: list[0], chart: Object.keys(next).length ? next : undefined });
}
function choose(index: number, id: string): void {
  const property = findProperty(page.value, id);
  // Figures that are compared one with another are averaged; amounts are added up.
  const kind = property?.kind === 'number' && (property.field?.better || ['percent', 'rating', 'progress'].includes(property.type)) ? 'average' as const : undefined;
  const next: Measure = property ? { property: property.id, kind: kind ?? summariesFor(property)[0] } : { property: 'title', kind: 'count' };
  setMeasures(measures.value.map((item, place) => place === index ? next : item));
}
const spare = computed(() => properties.value.filter((property) => property.kind === 'number' && !measures.value.some((measure) => measure.property === property.id)));
const many = computed(() => Boolean(settings.value.splitBy) || measures.value.length > 1);
const rivals = computed(() => [{ value: NONE, label: 'Con nadie' }, ...[...new Set([...chart.value.groups.map((group) => group.name), ...(settings.value.splitBy ? chart.value.panels[0]?.series.map((series) => series.name) ?? [] : [])])].map((name) => ({ value: name, label: name }))]);
const pick = <T extends string>(value: unknown): T | undefined => value === NONE ? undefined : value as T;
const LIMITS = [{ value: NONE, label: 'Los que quepan' }, ...[3, 5, 10, 20, 50].map((value) => ({ value: String(value), label: `Los ${value} primeros` }))];
const ORDERS = [{ value: NONE, label: 'Automático' }, { value: 'best', label: 'El mejor primero' }, { value: 'high', label: 'De mayor a menor' }, { value: 'low', label: 'De menor a mayor' }, { value: 'natural', label: 'Como en la tabla' }, { value: 'name', label: 'Por nombre' }];
const PERIODS = [{ value: NONE, label: 'Automático' }, { value: 'day', label: 'Días' }, { value: 'week', label: 'Semanas' }, { value: 'month', label: 'Meses' }, { value: 'quarter', label: 'Trimestres' }, { value: 'year', label: 'Años' }];
const STACKS = [{ value: NONE, label: 'Una junto a otra' }, { value: 'stacked', label: 'Una sobre otra' }, { value: 'percent', label: 'En proporción' }];
const PANELS = [{ value: NONE, label: 'Automático' }, { value: 'together', label: 'En el mismo gráfico' }, { value: 'apart', label: 'Un gráfico para cada una' }];
const groupName = computed(() => is('line', 'area', 'columns') ? 'Eje horizontal' : is('matrix') ? 'Filas' : is('donut') ? 'Cada parte es' : 'Cada línea es');
</script>

<template>
  <fieldset class="knote-type-grid knote-chart-styles"><legend class="sr-only">Tipo de gráfico</legend>
    <label v-for="item in CHART_STYLES" :key="item"><input type="radio" name="chart-style" :value="item" :checked="style === item" @change="set({ style: item })" /><Icon :icon="ICONS[item]" size="sm" />{{ CHART_STYLE_LABELS[item] }}</label>
  </fieldset>
  <template v-if="is('scatter')">
    <Select id="chart-x" label="Eje horizontal" :options="options((property) => property.kind === 'number', 'Automático')" :model-value="settings.x ?? NONE" size="sm" @update:model-value="set({ x: pick($event) })" />
    <Select id="chart-y" label="Eje vertical" :options="options((property) => property.kind === 'number', 'Automático')" :model-value="settings.y ?? NONE" size="sm" @update:model-value="set({ y: pick($event) })" />
    <Select id="chart-color" label="Color según" :options="options((property) => ['choice', 'choices'].includes(property.kind), 'Sin color')" :model-value="view.colorBy ?? NONE" size="sm" @update:model-value="setView({ colorBy: pick($event) })" />
  </template>
  <template v-else>
    <Select v-if="!is('number')" id="view-group" :label="groupName" :options="options(groupable)" :model-value="by.id" size="sm" @update:model-value="setView({ groupBy: String($event) })" />
    <Select v-if="by.kind === 'date' && !is('number')" id="chart-period" label="Fechas por" :options="PERIODS" :model-value="settings.period ?? NONE" size="sm" @update:model-value="set({ period: pick($event) })" />
    <section class="knote-measures" aria-label="Medidas"><h3>{{ is('donut') ? 'Medida' : 'Medidas' }}</h3>
      <div v-for="(measure, index) in is('donut') ? measures.slice(0, 1) : measures" :key="index">
        <Select :id="'chart-measure-' + index" :label="'Medida ' + (index + 1)" :options="measurable" :model-value="measure.kind === 'count' ? NONE : measure.property" size="sm" @update:model-value="choose(index, String($event))" />
        <Select v-if="measure.kind !== 'count'" :id="'chart-kind-' + index" :label="'Cálculo ' + (index + 1)" :options="kinds(measure)" :model-value="measure.kind" size="sm" @update:model-value="setMeasures(measures.map((item, place) => place === index ? { ...item, kind: $event as SummaryKind } : item))" />
        <Button v-if="measures.length > 1" variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="Trash2" :aria-label="'Quitar la medida ' + (index + 1)" @click="setMeasures(measures.filter((_, place) => place !== index))" />
      </div>
      <Button v-if="!is('donut') && spare.length && measures.length < 12" variant="soft" color="neutral" size="sm" class="knote-quiet-button knote-measure-add" :prefix-icon="Plus" @click="setMeasures([...measures.filter((item) => item.kind !== 'count'), { property: spare[0].id, kind: spare[0].field?.better ? 'average' : 'sum' }])">Añadir medida</Button>
    </section>
    <Select v-if="is('bars', 'columns', 'dots') && !settings.splitBy && measures.length === 1" id="chart-tint" label="Color según" :options="options((property) => ['choice', 'choices'].includes(property.kind), 'Automático')" :model-value="view.colorBy ?? NONE" size="sm" @update:model-value="setView({ colorBy: pick($event) })" />
    <template v-if="!is('number', 'donut')">
      <Select id="chart-split" label="Comparar por" :options="options((property) => groupable(property) && property.id !== by.id && property.kind !== 'date' && property.kind !== 'number', 'Sin separar')" :model-value="settings.splitBy ?? NONE" size="sm" @update:model-value="set({ splitBy: pick($event) })" />
      <Select v-if="many && is('bars', 'columns', 'area')" id="chart-stack" label="Series" :options="STACKS" :model-value="settings.stack ?? NONE" size="sm" @update:model-value="set({ stack: pick($event) })" />
      <Select v-if="measures.length > 1 && !settings.splitBy && !is('matrix')" id="chart-panels" label="Mostrar medidas" :options="PANELS" :model-value="settings.panels ?? NONE" size="sm" @update:model-value="set({ panels: pick($event) })" />
      <Select id="chart-order" label="Orden" :options="ORDERS" :model-value="settings.order ?? NONE" size="sm" @update:model-value="set({ order: pick($event) })" />
      <Select id="chart-limit" label="Mostrar" :options="LIMITS" :model-value="String(settings.limit ?? NONE)" size="sm" @update:model-value="set({ limit: $event === NONE ? undefined : Number($event) })" />
      <Select id="chart-baseline" label="Comparar con" :options="rivals" :model-value="chart.baseline ?? NONE" size="sm" @update:model-value="set({ baseline: pick($event) })" />
    </template>
    <div v-if="!is('donut', 'matrix')" class="knote-panel-row"><span>Objetivo</span><Input id="chart-target" label="Objetivo" type="number" step="any" size="sm" placeholder="Ninguno" class="knote-chart-target" :model-value="settings.target ?? ''" @change="set({ target: ($event.target as HTMLInputElement).value === '' ? undefined : Number(($event.target as HTMLInputElement).value) })" /></div>
    <Checkbox v-if="!is('donut', 'number') && !settings.stack" id="chart-highlight" label="Destacar el mejor" size="sm" :model-value="chart.panels.some((panel) => panel.series.some((series) => series.values.some((value) => value.best)))" @update:model-value="set({ highlight: $event === true })" />
  </template>
</template>
