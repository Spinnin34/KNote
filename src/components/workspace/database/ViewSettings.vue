<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowUp, Eye, EyeOff, GripVertical, Pencil, Plus } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import Icon from '@/components/ui/Icon.vue';
import Select from '@/components/ui/Select.vue';
import { findProperty, type Property } from '@/domain/database/properties';
import { CHART_SIZE_LABELS, dashboardPanels, showsTotals, summariesFor, SUMMARY_LABELS } from '@/domain/database/views';
import type { ChartSize, DatabaseView, SummaryKind } from '@/domain/workspace/types';
import SegmentedChoice from '../SegmentedChoice.vue';
import ChartSettings from './ChartSettings.vue';
import { PROPERTY_ICONS, useDatabase, viewIcon } from './context';

const { page, view, properties, visible, setView, setViewOf, editProperty, addView } = useDatabase();
const NONE = '-';
const WIDTHS = [{ value: NONE, label: 'Automático' }, ...Object.entries(CHART_SIZE_LABELS).map(([value, label]) => ({ value, label }))];
const type = computed(() => view.value.type);
const list = (test: (property: Property) => boolean, empty?: string) => [...(empty ? [{ value: NONE, label: empty }] : []), ...properties.value.filter(test).map((property) => ({ value: property.id, label: property.name }))];
const groupable = (property: Property) => !['title', 'content'].includes(property.type) && property.kind !== 'image' && !(property.kind === 'text' && ['url', 'email', 'phone'].includes(property.type));
const groups = computed(() => list(groupable, type.value === 'board' ? undefined : 'Sin agrupar'));
const colors = computed(() => list((property) => ['choice', 'choices', 'checkbox'].includes(property.kind), type.value === 'calendar' ? undefined : 'Sin color'));
const covers = computed(() => [{ value: NONE, label: 'Sin portada' }, { value: 'content', label: 'Primera imagen del texto' }, ...list((property) => property.kind === 'image')]);
const measurable = computed(() => [{ value: NONE, label: 'Número de elementos' }, ...list((property) => property.kind === 'number' || property.kind === 'checkbox')]);
const measured = computed(() => view.value.measure?.kind === 'count' ? undefined : findProperty(page.value, view.value.measure?.property));
function choose(key: 'groupBy' | 'colorBy' | 'dateBy' | 'cover', value: unknown): void { setView({ [key]: value === NONE ? undefined : String(value) } as Partial<DatabaseView>); }
function measure(value: string): void {
  const property = findProperty(page.value, value);
  setView({ measure: property ? { property: property.id, kind: summariesFor(property)[0] } : undefined });
}
const usesProperties = computed(() => !['chart', 'calendar', 'dashboard'].includes(type.value));
const charts = computed(() => (page.value.views ?? []).filter((item) => item.type === 'chart'));
const panels = computed(() => dashboardPanels(page.value, view.value).map((item) => item.id));
function togglePanel(id: string): void { setView({ panels: panels.value.includes(id) ? panels.value.filter((item) => item !== id) : [...panels.value, id] }); }
function movePanel(id: string): void { const list = [...panels.value]; const at = list.indexOf(id); list.splice(at - 1, 0, ...list.splice(at, 1)); setView({ panels: list }); }
const ordered = computed(() => {
  const order = view.value.columnOrder ?? [];
  const place = (id: string) => { const index = order.indexOf(id); return index < 0 ? Infinity : index; };
  return properties.value.filter((property) => property.id !== 'title').map((property, index) => ({ property, index })).sort((a, b) => (place(a.property.id) - place(b.property.id)) || a.index - b.index).map(({ property }) => property);
});
const shown = (property: Property) => visible.value.some((item) => item.id === property.id);
function toggle(property: Property): void { setView({ hidden: shown(property) ? [...view.value.hidden, property.id] : view.value.hidden.filter((id) => id !== property.id) }); }
const dragged = ref('');
const over = ref('');
function move(id: string, target: string): void {
  dragged.value = over.value = '';
  if (!id || id === target) return;
  const order = ordered.value.map((property) => property.id as string);
  const to = order.indexOf(target);
  order.splice(order.indexOf(id), 1);
  order.splice(to, 0, id);
  setView({ columnOrder: ['title', ...order] });
}
function moveKey(event: KeyboardEvent, index: number): void {
  if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  const target = ordered.value[index + (event.key === 'ArrowUp' ? -1 : 1)];
  if (target) move(ordered.value[index].id, target.id);
}
</script>

<template>
  <div class="knote-panel knote-view-settings">
    <template v-if="type === 'chart'">
      <ChartSettings />
      <Select v-if="(page.views ?? []).some((item) => item.type === 'dashboard')" id="view-width" label="Ancho en el panel" :options="WIDTHS" :model-value="view.size ?? NONE" size="sm" @update:model-value="setView({ size: $event === NONE ? undefined : $event as ChartSize })" />
    </template>
    <template v-else-if="type === 'dashboard'">
      <h3>Gráficos del panel</h3>
      <ul v-if="charts.length" class="knote-property-list">
        <li v-for="item in [...panels.flatMap((id) => charts.find((chart) => chart.id === id) ?? []), ...charts.filter((chart) => !panels.includes(chart.id))]" :key="item.id" :data-hidden="!panels.includes(item.id) || undefined">
          <Icon :icon="viewIcon(item)" size="sm" /><span>{{ item.name }}</span>
          <DropdownMenu v-if="panels.includes(item.id)" :id="'width-' + item.id" :label="'Ancho de ' + item.name" :items="WIDTHS.map((width) => ({ id: width.value, label: width.label, type: 'radio' as const, group: 'width', checked: (item.size ?? NONE) === width.value }))" align="end" variant="surface" @select="setViewOf(item.id, { size: $event.id === NONE ? undefined : $event.id as ChartSize })"><template #trigger><small>{{ item.size ? CHART_SIZE_LABELS[item.size] : 'Automático' }}</small></template></DropdownMenu>
          <Button v-if="panels.indexOf(item.id) > 0" variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="ArrowUp" :aria-label="'Subir ' + item.name" @click="movePanel(item.id)" />
          <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="panels.includes(item.id) ? Eye : EyeOff" :aria-pressed="panels.includes(item.id)" :aria-label="'Mostrar ' + item.name" @click="togglePanel(item.id)" />
        </li>
      </ul>
      <p v-else>Todavía no hay gráficos en esta página.</p>
      <Button variant="soft" color="neutral" size="sm" :prefix-icon="Plus" @click="addView('chart')">Añadir un gráfico</Button>
    </template>
    <Select v-else-if="type !== 'calendar'" id="view-group" :label="type === 'board' ? 'Columnas por' : 'Agrupar por'" :options="groups" :model-value="view.groupBy ?? (type === 'board' ? 'status' : NONE)" size="sm" @update:model-value="choose('groupBy', $event)" />
    <Select v-else id="view-date" label="Colocar según" :options="list((property) => property.kind === 'date')" :model-value="view.dateBy ?? 'due'" size="sm" @update:model-value="choose('dateBy', $event)" />
    <template v-if="type === 'board'">
      <Select id="view-measure" label="Total" :options="measurable" :model-value="measured?.id ?? NONE" size="sm" @update:model-value="measure(String($event))" />
      <Select v-if="measured" id="view-measure-kind" label="Cálculo" :options="summariesFor(measured).map((kind) => ({ value: kind, label: SUMMARY_LABELS[kind] }))" :model-value="view.measure!.kind" size="sm" @update:model-value="setView({ measure: { property: measured!.id, kind: $event as SummaryKind } })" />
    </template>
    <Select v-if="type !== 'chart' && type !== 'dashboard'" id="view-color" label="Color según" :options="colors" :model-value="view.colorBy ?? (type === 'calendar' ? 'status' : NONE)" size="sm" @update:model-value="choose('colorBy', $event)" />
    <template v-if="type === 'board' || type === 'gallery'">
      <Select id="view-cover" label="Portada" :options="covers" :model-value="view.cover ?? NONE" size="sm" @update:model-value="choose('cover', $event)" />
      <div class="knote-panel-row"><span>Tamaño</span><SegmentedChoice label="Tamaño de las tarjetas" :options="[{ id: 'small', label: 'S' }, { id: 'medium', label: 'M' }, { id: 'large', label: 'L' }]" :value="view.size ?? 'medium'" @change="setView({ size: $event })" /></div>
    </template>
    <Checkbox v-if="['board', 'table'].includes(type) && (type === 'board' || view.groupBy)" id="view-hide-empty" label="Ocultar grupos vacíos" size="sm" :model-value="view.hideEmpty ?? false" @update:model-value="setView({ hideEmpty: $event === true || undefined })" />
    <Checkbox v-if="type === 'table'" id="view-totals" label="Fila de totales" size="sm" :model-value="showsTotals(view)" @update:model-value="setView({ totals: $event === true })" />
    <section v-if="usesProperties">
      <h3>Propiedades</h3>
      <ul class="knote-property-list">
        <li v-for="(property, index) in ordered" :key="property.id" :data-hidden="!shown(property) || undefined" :data-over="over === property.id || undefined" @dragover="dragged && ($event.preventDefault(), over = property.id)" @drop.prevent="move(dragged, property.id)">
          <button type="button" class="knote-property-grip" draggable="true" :aria-label="'Mover ' + property.name" title="Arrastra para mover · Alt + ↑ o ↓" @keydown="moveKey($event, index)" @dragstart="dragged = property.id; $event.dataTransfer?.setData('text/plain', property.name)" @dragend="dragged = over = ''"><Icon :icon="GripVertical" size="xs" /></button>
          <Icon :icon="PROPERTY_ICONS[property.type]" size="sm" /><span>{{ property.name }}</span>
          <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="Pencil" :aria-label="'Editar ' + property.name" @click="editProperty(property.id)" />
          <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="shown(property) ? Eye : EyeOff" :aria-pressed="shown(property)" :aria-label="'Mostrar ' + property.name" @click="toggle(property)" />
        </li>
      </ul>
    </section>
    <Button v-if="type !== 'dashboard'" variant="soft" color="neutral" size="sm" :prefix-icon="Plus" @click="editProperty()">Añadir propiedad</Button>
  </div>
</template>
