<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowUpRight, EyeOff, GripVertical, MoreHorizontal, MoveLeft, MoveRight, Plus, Settings2 } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import Icon from '@/components/ui/Icon.vue';
import type { MenuItem, MenuSelection } from '@/components/ui/menu';
import { visibleEntries } from '@/domain/database/entries';
import { CHART_SIZE_LABELS, CHART_SPANS, dashboardPanels, dashboardSpans, sizeOfSpan } from '@/domain/database/views';
import type { ChartSize, DatabaseView } from '@/domain/workspace/types';
import { useDatabase } from './context';
import ChartFigure from './chart/ChartFigure.vue';

/** The charts of the page together, each with its own filters and also with those of the dashboard. */
const { page, view, entries, state, open, setState, setView, setViewOf, addView, readonly } = useDatabase();
const shown = computed(() => dashboardPanels(page.value, view.value));
const root = ref<HTMLElement | null>(null);
/** The width while its edge is being dragged, before it is kept. */
const pulled = ref<{ id: string; size: ChartSize } | null>(null);
const spans = computed(() => dashboardSpans(shown.value.map((item) => pulled.value?.id === item.id ? { ...item, size: pulled.value.size } : item)));
const panels = computed(() => {
  const kept = new Set(entries.value.map((entry) => entry.id));
  return shown.value.map((item) => ({ item, entries: visibleEntries(page.value, item, state.value.query).entries.filter((entry) => kept.has(entry.id)) }));
});
function openEntry(id: string): void { const entry = page.value.entries.find((item) => item.id === id); if (entry) open(entry); }

// ── Width ───────────────────────────────────────────────────────────────────
function pull(event: PointerEvent, item: DatabaseView): void {
  const figure = (event.currentTarget as HTMLElement).closest('figure');
  if (!figure || !root.value || event.button) return;
  event.preventDefault();
  const handle = event.currentTarget as HTMLElement;
  const left = figure.getBoundingClientRect().left;
  const column = root.value.clientWidth / 6;
  const before = sizeOfSpan(spans.value[shown.value.findIndex((chart) => chart.id === item.id)]);
  handle.setPointerCapture(event.pointerId);
  pulled.value = { id: item.id, size: before };
  const move = (next: PointerEvent) => { pulled.value = { id: item.id, size: sizeOfSpan((next.clientX - left) / column) }; };
  const stop = (end: PointerEvent) => {
    handle.removeEventListener('pointermove', move);
    const size = pulled.value?.size;
    pulled.value = null;
    if (end.type === 'pointerup' && size && size !== before) setViewOf(item.id, { size });
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', stop, { once: true });
  handle.addEventListener('pointercancel', stop, { once: true });
}

// ── Order ───────────────────────────────────────────────────────────────────
const dragged = ref('');
const over = ref<{ id: string; after: boolean } | null>(null);
const ids = () => shown.value.map((item) => item.id);
function place(id: string, target: string, after: boolean): void {
  dragged.value = '';
  over.value = null;
  if (!id || id === target) return;
  const list = ids().filter((item) => item !== id);
  list.splice(list.indexOf(target) + (after ? 1 : 0), 0, id);
  if (list.join() !== ids().join()) setView({ panels: list });
}
function step(id: string, by: number): void {
  const list = ids();
  const target = list[list.indexOf(id) + by];
  if (target) place(id, target, by > 0);
}
function hover(event: DragEvent, id: string): void {
  if (!dragged.value) return;
  event.preventDefault();
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  over.value = { id, after: event.clientX > box.left + box.width / 2 };
}
function onKey(event: KeyboardEvent, id: string): void {
  if (!event.altKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  step(id, ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1);
}
const items = (item: DatabaseView, index: number): MenuItem[] => [
  { id: 'width', type: 'label', label: 'Ancho' },
  { id: 'size:auto', label: 'Automático', type: 'radio', group: 'size', checked: !item.size },
  ...(Object.keys(CHART_SPANS) as ChartSize[]).map((size) => ({ id: 'size:' + size, label: CHART_SIZE_LABELS[size], type: 'radio' as const, group: 'size', checked: item.size === size })),
  { id: 'separator', type: 'separator' }, { id: 'before', label: 'Mover antes', icon: MoveLeft, disabled: !index }, { id: 'after', label: 'Mover después', icon: MoveRight, disabled: index === shown.value.length - 1 },
  { id: 'separator-open', type: 'separator' }, { id: 'open', label: 'Abrir y cambiar el gráfico', icon: Settings2 }, { id: 'hide', label: 'Quitar del panel', icon: EyeOff },
];
function onMenu({ id }: MenuSelection, item: DatabaseView): void {
  if (id.startsWith('size:')) setViewOf(item.id, { size: id === 'size:auto' ? undefined : id.slice(5) as ChartSize });
  else if (id === 'before' || id === 'after') step(item.id, id === 'before' ? -1 : 1);
  else if (id === 'open') setState({ activeViewId: item.id });
  else if (id === 'hide') setView({ panels: ids().filter((other) => other !== item.id) });
}
</script>

<template>
  <div v-if="panels.length" ref="root" class="knote-dashboard" :data-pulling="pulled ? true : undefined">
    <ChartFigure
      v-for="(panel, index) in panels" :key="panel.item.id" :page="page" :view="panel.item" :entries="panel.entries" compact :style="{ '--knote-span': spans[index] }"
      :data-dragged="dragged === panel.item.id || undefined" :data-over="over?.id === panel.item.id && dragged !== panel.item.id ? over.after ? 'after' : 'before' : undefined"
      @open="openEntry" @dragover="hover($event, panel.item.id)" @drop.prevent="place(dragged, panel.item.id, over?.after ?? false)"
    >
      <template #title><div class="knote-dashboard-title">
        <button v-if="!readonly && panels.length > 1" type="button" class="knote-dashboard-grip" draggable="true" :aria-label="`Mover «${panel.item.name}»`" title="Arrastra para mover · Alt + flechas" @keydown="onKey($event, panel.item.id)" @dragstart="dragged = panel.item.id; $event.dataTransfer?.setData('text/plain', panel.item.name)" @dragend="dragged = ''; over = null"><Icon :icon="GripVertical" size="sm" /></button>
        <h3><button type="button" :title="'Abrir «' + panel.item.name + '»'" @click="setState({ activeViewId: panel.item.id })">{{ panel.item.name }}<Icon :icon="ArrowUpRight" size="xs" /></button></h3>
        <DropdownMenu v-if="!readonly" :id="'panel-' + panel.item.id" :label="`Ancho y orden de «${panel.item.name}»`" :items="items(panel.item, index)" align="end" variant="surface" @select="onMenu($event, panel.item)"><template #trigger><Icon :icon="MoreHorizontal" size="sm" /></template></DropdownMenu>
      </div></template>
      <template v-if="!readonly" #end><span class="knote-dashboard-edge" title="Arrastra para cambiar el ancho" aria-hidden="true" @pointerdown="pull($event, panel.item)"><b v-if="pulled?.id === panel.item.id">{{ CHART_SIZE_LABELS[pulled.size] }}</b></span></template>
    </ChartFigure>
  </div>
  <div v-else class="knote-view-empty knote-dashboard-empty"><p>Un panel reúne los gráficos de la página. Todavía no hay ninguno.</p><Button v-if="!readonly" variant="soft" color="neutral" size="sm" :prefix-icon="Plus" @click="addView('chart')">Añadir un gráfico</Button></div>
</template>
