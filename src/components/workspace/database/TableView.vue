<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref } from 'vue';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, FileText, GripVertical, PanelRightOpen, Plus, X } from '@lucide/vue';
import PageIconPicker from '@/components/PageIconPicker.vue';
import Button from '@/components/ui/Button.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import Table from '@/components/ui/Table.vue';
import type { MenuItem, MenuSelection } from '@/components/ui/menu';
import { useLiveEntries } from '@/domain/live/context';
import { fitFilters, placeEntry } from '@/domain/database/entries';
import { propertyValue, type Property } from '@/domain/database/properties';
import { canMoveBetweenGroups, entryTone, groupEntries, moveToGroup, summariesFor, showsTotals, summarize, SUMMARY_LABELS, type EntryGroup } from '@/domain/database/views';
import { makeId } from '@/domain/workspace/ids';
import { pageIconOptions } from '@/domain/workspace/page-icons';
import type { PageEntry, SummaryKind } from '@/domain/workspace/types';
import DescriptionCell from '../DatabaseDescriptionCell.vue';
import { PROPERTY_ICONS, useDatabase } from './context';
import GroupTitle from './GroupTitle.vue';
import PropertyCell from './PropertyCell.vue';
import PropertyValue from './PropertyValue.vue';

const database = useDatabase();
const { page, view, entries, properties, visible, readonly, open, touch, setView, state, setState, children, filtering, icon, iconStyle, selectedId, token } = database;
const { entryAttributes, useEntry } = useLiveEntries();

// ── Columns ─────────────────────────────────────────────────────────────────
const WIDTHS: Partial<Record<Property['type'], number>> = { title: 280, content: 242, status: 140, priority: 130, due: 145, tags: 174, number: 120, currency: 125, percent: 110, progress: 150, rating: 125, checkbox: 112, select: 145, multiselect: 180, date: 145, url: 190, email: 190, phone: 145, image: 116, formula: 135 };
const ADD_WIDTH = readonly ? 0 : 44;
const titled = computed(() => properties.value.find((property) => property.id === 'title')!);
const columns = computed(() => {
  const available = [titled.value, ...visible.value];
  const order = view.value.columnOrder ?? [];
  return [...new Set([...order, ...available.map(({ id }) => id)])].flatMap((id) => available.find((column) => column.id === id) ?? []);
});
const root = ref<HTMLElement | null>(null);
const availableWidth = ref(0);
let observer: ResizeObserver | undefined;
onMounted(() => {
  if (!root.value || typeof ResizeObserver !== 'function') return;
  observer = new ResizeObserver(([entry]) => {
    const width = Math.floor(entry.contentRect.width) - 2 - ADD_WIDTH;
    if (availableWidth.value === width) return;
    availableWidth.value = width;
    const focused = document.activeElement;
    if (focused instanceof HTMLInputElement && focused.classList.contains('knote-draft-name') && entry.target.contains(focused)) {
      void nextTick(() => { if (document.activeElement === focused) focused.closest('th')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
    }
  });
  observer.observe(root.value);
});
onUnmounted(() => observer?.disconnect());

const resizing = ref<{ id: string; startX: number; startWidth: number; width: number }>();
const saved = computed(() => view.value.columnWidths ?? {});
/** Enough for the name of the column to be read whole, within reason. */
const headingWidth = (name: string) => Math.min(230, Math.round(name.length * 7.4) + 74);
const minWidth = (id: string) => id === 'title' ? 160 : 96;
const widths = computed(() => {
  const values = Object.fromEntries(columns.value.map((column) => [column.id, saved.value[column.id] ?? (column.id === 'title' && availableWidth.value > 0 && availableWidth.value < 520 ? 195 : Math.max(WIDTHS[column.type] ?? 155, headingWidth(column.name)))]));
  const moving = resizing.value;
  if (moving) values[moving.id] = moving.width;
  const unused = availableWidth.value - Object.values(values).reduce((sum, value) => sum + value, 0);
  const flexible = columns.value.filter((column) => saved.value[column.id] === undefined && moving?.id !== column.id);
  if (unused > 0 && flexible.length) {
    // Names and texts make better use of the room left than figures and ticks.
    const wide = flexible.filter((column) => column.kind === 'text' || column.kind === 'choices');
    const takers = wide.length ? wide : flexible;
    const extra = Math.floor(unused / takers.length);
    takers.forEach((column, index) => { values[column.id] = Math.min(700, values[column.id] + extra + Number(index < unused % takers.length)); });
  } else if (unused < 0 && availableWidth.value >= 520) {
    // Text columns give up a little room first, so a few pixels never force a sideways scroll.
    const minimums: Record<string, number> = { content: 150, title: 230 };
    const shrinkable = ['content', 'title'].flatMap((id) => flexible.find((column) => column.id === id) ?? []);
    const room = shrinkable.reduce((sum, column) => sum + Math.max(0, values[column.id] - minimums[column.id]), 0);
    let missing = room >= -unused ? -unused : 0;
    for (const column of shrinkable) {
      const taken = Math.min(missing, Math.max(0, values[column.id] - minimums[column.id]));
      values[column.id] -= taken;
      missing -= taken;
    }
  }
  return values;
});
const totalWidth = computed(() => Object.values(widths.value).reduce((sum, value) => sum + value, ADD_WIDTH));
const clampWidth = (id: string, value: number) => Math.max(minWidth(id), Math.min(Math.round(value), 700));
function resizeStart(event: PointerEvent, id: string, width: number): void {
  if (event.button !== 0) return;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  resizing.value = { id, startX: event.clientX, startWidth: width, width };
}
function resizeMove(event: PointerEvent): void {
  const moving = resizing.value;
  if (moving) moving.width = clampWidth(moving.id, moving.startWidth + event.clientX - moving.startX);
}
function resizeEnd(save: boolean): void {
  if (save && resizing.value) setView({ columnWidths: { ...saved.value, [resizing.value.id]: resizing.value.width } });
  resizing.value = undefined;
}
function resizeKey(event: KeyboardEvent, id: string, current: number): void {
  const steps: Record<string, number> = { ArrowLeft: -12, ArrowRight: 12, Home: -700, End: 700 };
  if (!Object.hasOwn(steps, event.key)) return;
  event.preventDefault();
  setView({ columnWidths: { ...saved.value, [id]: clampWidth(id, current + steps[event.key]) } });
}
const draggingColumn = ref('');
const overColumn = ref('');
function moveColumn(id: string, target: string): void {
  if (!id || id === target) return;
  const order = [...new Set([...view.value.columnOrder ?? [], ...columns.value.map((column) => column.id)])];
  const from = order.indexOf(id);
  const to = order.indexOf(target);
  if (from < 0 || to < 0) return;
  order.splice(from, 1);
  order.splice(to, 0, id);
  setView({ columnOrder: order });
}
function direction(id: string): 'ascending' | 'descending' | 'none' {
  const rule = view.value.sorts[0];
  return rule?.property !== id ? 'none' : rule.direction === 'desc' ? 'descending' : 'ascending';
}
/** Ascending, descending and back to the order made by hand. */
function sortColumn(id: string): void {
  const now = direction(id);
  setView({ sorts: now === 'descending' ? [] : [{ property: id, direction: now === 'none' ? 'asc' : 'desc' }] });
}
function columnMenu(column: Property, index: number): MenuItem[] {
  return [
    { id: 'edit', label: column.field ? 'Editar propiedad…' : 'Cambiar nombre…' },
    { id: 'separator-1', type: 'separator' },
    { id: 'asc', label: 'Orden ascendente', disabled: direction(column.id) === 'ascending' },
    { id: 'desc', label: 'Orden descendente', disabled: direction(column.id) === 'descending' },
    ...(column.id !== 'title' && column.id !== 'content' && column.type !== 'image' ? [{ id: 'group', label: view.value.groupBy === column.id ? 'Dejar de agrupar' : 'Agrupar por esta propiedad' }] : []),
    ...(column.type !== 'image' ? [{ id: 'filter', label: 'Filtrar por esta propiedad…' }] : []),
    ...(column.id === 'title' ? [] : [{ id: 'total', label: summaries.value[column.id] ? 'Quitar el total' : 'Calcular el total' }]),
    { id: 'separator-2', type: 'separator' },
    { id: 'left', label: 'Mover a la izquierda', disabled: index === 0 },
    { id: 'right', label: 'Mover a la derecha', disabled: index === columns.value.length - 1 },
    { id: 'reset', label: 'Restablecer ancho', disabled: saved.value[column.id] === undefined },
    ...(column.id === 'title' ? [] : [{ id: 'hide', label: 'Ocultar en esta vista' }]),
  ];
}
function onColumnMenu({ id }: MenuSelection, column: Property, index: number): void {
  if (id === 'edit') database.editProperty(column.id);
  else if (id === 'asc' || id === 'desc') setView({ sorts: [{ property: column.id, direction: id }] });
  else if (id === 'filter') database.filterBy(column);
  else if (id === 'group') setView({ groupBy: view.value.groupBy === column.id ? undefined : column.id });
  else if (id === 'total') setSummary(column, { id: summaries.value[column.id] ? 'none' : summariesFor(column)[0] } as MenuSelection);
  else if (id === 'hide') setView({ hidden: [...view.value.hidden, column.id] });
  else if (id === 'reset') { const { [column.id]: _width, ...rest } = saved.value; setView({ columnWidths: rest }); }
  else { const target = columns.value[index + (id === 'left' ? -1 : 1)]; if (target) moveColumn(column.id, target.id); }
}

/** A formula may give words instead of figures, and words are read from the left. */
const wordy = computed(() => new Set(columns.value.filter((column) => column.type === 'formula' && typeof entries.value.map((entry) => propertyValue(page.value, entry, column)).find((value) => value !== null) === 'string').map(({ id }) => id)));
const kindOf = (column: Property) => wordy.value.has(column.id) ? 'text' : column.kind;

// ── Totals ──────────────────────────────────────────────────────────────────
const totals = computed(() => showsTotals(view.value));
const summaries = computed(() => totals.value ? view.value.summaries ?? {} : {});
const hasSummaries = computed(() => columns.value.some((column) => summaries.value[column.id]));
const summaryItems = (column: Property): MenuItem[] => [
  { id: 'none', label: 'Sin cálculo', type: 'radio', group: 'summary', checked: !summaries.value[column.id] },
  ...summariesFor(column).map((kind): MenuItem => ({ id: kind, label: SUMMARY_LABELS[kind], type: 'radio', group: 'summary', checked: summaries.value[column.id] === kind })),
];
function setSummary(column: Property, { id }: MenuSelection): void {
  const { [column.id]: _former, ...rest } = summaries.value;
  // Somebody who calculates something wants to see it, even if the row had been put away.
  setView({ summaries: id === 'none' ? rest : { ...rest, [column.id]: id as SummaryKind }, ...(id !== 'none' && view.value.totals === false ? { totals: undefined } : {}) });
}
const summaryText = (list: readonly PageEntry[], column: Property) => summaries.value[column.id] ? summarize(page.value, list, { property: column.id, kind: summaries.value[column.id] }).text : '';

// ── Rows ────────────────────────────────────────────────────────────────────
const STEP = 200;
const limit = ref(STEP);
type TaskRow = { kind: 'task' | 'draft'; key: string; group: EntryGroup; entry: PageEntry; depth: number; siblings: readonly PageEntry[]; index: number; expanded: boolean };
type Row = TaskRow | { kind: 'group'; key: string; group: EntryGroup };
const manual = computed(() => !readonly && !view.value.sorts.length);
const groups = computed(() => groupEntries(page.value, entries.value, view.value.groupBy, view.value.hideEmpty));
const grouped = computed(() => Boolean(properties.value.find((property) => property.id === view.value.groupBy)));
const groupProperty = computed(() => properties.value.find((property) => property.id === view.value.groupBy));
const groupKey = (group: EntryGroup) => view.value.id + ':' + group.id;
const folded = (group: EntryGroup) => grouped.value && (state.value.collapsedGroups?.includes(groupKey(group)) ?? false);
function foldGroup(group: EntryGroup): void {
  const current = state.value.collapsedGroups ?? [];
  setState({ collapsedGroups: folded(group) ? current.filter((key) => key !== groupKey(group)) : [...current, groupKey(group)] });
}
const subtasks = (entry: PageEntry) => entry.subtasks ?? [];
function toggleBranch(id: string): void {
  const current = state.value.collapsedEntryIds;
  setState({ collapsedEntryIds: current.includes(id) ? current.filter((item) => item !== id) : [...current, id] });
}
const rows = computed(() => {
  const list: Row[] = [];
  function append(group: EntryGroup, siblings: readonly PageEntry[], depth: number): void {
    siblings.forEach((entry, index) => {
      const expanded = filtering.value || !state.value.collapsedEntryIds.includes(entry.id);
      const row = { group, entry, siblings, index, expanded };
      list.push({ ...row, kind: 'task', key: group.id + entry.id, depth });
      if (expanded) append(group, children(entry), depth + 1);
      if (draftParent.value === entry.id) list.push({ ...row, kind: 'draft', key: group.id + 'draft-' + entry.id, depth: depth + 1 });
    });
  }
  for (const group of groups.value) {
    if (grouped.value) list.push({ kind: 'group', key: 'group-' + group.id, group });
    if (!folded(group)) append(group, group.entries, 0);
  }
  return list;
});
const rowDrag = ref<TaskRow | null>(null);
const rowTarget = ref('');
function dropRow(row: Row): void {
  const moving = rowDrag.value;
  rowDrag.value = null;
  rowTarget.value = '';
  if (!moving || moving.key === row.key) return;
  let changed = false;
  if (grouped.value && moving.depth === 0 && row.group.id !== moving.group.id && canMoveBetweenGroups(groupProperty.value)) changed = moveToGroup(page.value, moving.entry, view.value.groupBy!, row.group.id, moving.group.id);
  if (row.kind !== 'group' && manual.value) changed = placeEntry(page.value, moving.entry.id, row.entry.id, moving.siblings === row.siblings && moving.index < row.index) || changed;
  if (changed) touch();
}
function rowKey(event: KeyboardEvent, row: TaskRow): void {
  if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key) || !manual.value) return;
  event.preventDefault();
  const target = row.siblings[row.index + (event.key === 'ArrowUp' ? -1 : 1)];
  if (target && placeEntry(page.value, row.entry.id, target.id, event.key === 'ArrowDown')) touch();
}

const draftParent = ref<string | null>(null);
const drafts = reactive(new Map<string, string>());
const draftTitle = computed({ get: () => drafts.get(draftParent.value ?? '') ?? '', set: (title: string) => { if (draftParent.value) drafts.set(draftParent.value, title); } });
function focusDraft(id: string): void {
  void nextTick(() => {
    const input = document.getElementById('table-new-subtask-' + id);
    input?.closest('th')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    input?.focus({ preventScroll: true });
  });
}
function openDraft(entry: PageEntry): void {
  draftParent.value = entry.id;
  if (state.value.collapsedEntryIds.includes(entry.id)) toggleBranch(entry.id);
  focusDraft(entry.id);
}
function cancelDraft(entry: PageEntry): void {
  drafts.delete(entry.id);
  draftParent.value = null;
  void nextTick(() => document.getElementById('add-subtask-' + entry.id)?.focus());
}
function saveDraft(entry: PageEntry): void {
  const title = draftTitle.value.trim();
  if (!title) return;
  if (subtasks(entry).length >= 100) { database.notify('Límite de subtareas alcanzado', 'Cada elemento admite hasta 100 subtareas directas.', 'warning'); return; }
  entry.subtasks = [...subtasks(entry), { id: makeId(), title, status: 'Por hacer', done: false }];
  drafts.delete(entry.id);
  touch();
  focusDraft(entry.id);
}

const newTitle = ref('');
function addRow(): void {
  const title = newTitle.value.trim();
  if (!title) return;
  const entry: PageEntry = reactive({ id: makeId(), title, status: 'Por hacer', done: false, content: '', subtasks: [] });
  fitFilters(page.value, entry, view.value);
  page.value.entries.push(entry);
  newTitle.value = '';
  touch();
  limit.value = Math.max(limit.value, rows.value.length);
  if (!entries.value.some((item) => item.id === entry.id)) database.notify('Elemento creado', 'La búsqueda o los filtros ocultan esta fila.', 'info');
  void nextTick(() => document.getElementById('table-new-entry')?.focus());
}

const renaming = ref<string | null>(null);
const nameDraft = ref('');
function rename(row: TaskRow): void {
  renaming.value = row.key;
  nameDraft.value = row.entry.title;
  void nextTick(() => document.querySelector<HTMLInputElement>('#database-rename')?.select());
}
function finishRename(row: TaskRow, save = true, restoreFocus = false): void {
  if (renaming.value !== row.key) return;
  renaming.value = null;
  const name = nameDraft.value.trim();
  if (save && name && name !== row.entry.title) { row.entry.title = name; touch(); }
  if (restoreFocus) void nextTick(() => document.getElementById('rename-' + row.key)?.focus());
}
function renameKey(event: KeyboardEvent, row: TaskRow): void {
  if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
  event.preventDefault();
  event.stopPropagation();
  finishRename(row, event.key === 'Enter', true);
}
/** Leaving a row, unless its page has been opened: that one is still in use. */
function release(): void {
  window.setTimeout(() => { if (root.value && !document.activeElement?.closest('.knote-table-entry-row')) useEntry(selectedId.value); });
}
</script>

<template>
  <div ref="root" class="knote-table-view">
    <Table class="knote-database-table knote-sheet" :class="{ 'knote-public-database': readonly }" :caption="'Elementos de ' + page.title" variant="surface" density="compact" :column-count="columns.length + 1" :hover="false" :style="{ '--knote-sheet-width': totalWidth + 'px' }">
      <template #header>
        <thead><tr>
          <th v-for="(column, index) in columns" :key="column.id" scope="col" :data-column="column.id" :data-kind="kindOf(column)" :data-drop="overColumn === column.id || undefined" :style="{ width: widths[column.id] + 'px' }" :aria-sort="direction(column.id)"
            @dragover="draggingColumn && ($event.preventDefault(), overColumn = column.id)" @dragleave="overColumn = ''" @drop.prevent="moveColumn(draggingColumn, column.id); draggingColumn = overColumn = ''">
            <div class="knote-column-heading">
              <span v-if="readonly" class="knote-column-label"><Icon :icon="PROPERTY_ICONS[column.type]" size="xs" /><span>{{ column.name }}</span></span>
              <Button v-else variant="soft" color="neutral" size="sm" class="knote-column-label" :title="'Ordenar por ' + column.name.toLowerCase()" :aria-label="'Ordenar por ' + column.name.toLowerCase()" :prefix-icon="PROPERTY_ICONS[column.type]" @click="sortColumn(column.id)">
                <span>{{ column.name }}</span><Icon v-if="direction(column.id) !== 'none'" :icon="direction(column.id) === 'ascending' ? ArrowUp : ArrowDown" size="xs" />
              </Button>
              <span v-if="!readonly" class="knote-column-drag" draggable="true" @dragstart="draggingColumn = column.id; $event.dataTransfer?.setData('text/plain', column.name)" @dragend="draggingColumn = overColumn = ''">
                <DropdownMenu :id="'column-menu-' + column.id" :label="'Opciones de columna ' + column.name" :items="columnMenu(column, index)" :press-to-select="false" variant="surface" align="end" class="knote-column-menu" @select="onColumnMenu($event, column, index)">
                  <template #trigger><Icon :icon="GripVertical" size="xs" /></template>
                </DropdownMenu>
              </span>
            </div>
            <span v-if="!readonly" class="knote-column-resizer" role="separator" aria-orientation="vertical" tabindex="0" :aria-label="'Ancho de ' + column.name" :aria-valuenow="widths[column.id]" :aria-valuemin="minWidth(column.id)" :aria-valuemax="700"
              @keydown="resizeKey($event, column.id, widths[column.id])" @pointerdown.stop.prevent="resizeStart($event, column.id, widths[column.id])" @pointermove="resizeMove" @pointerup="resizeEnd(true)" @pointercancel="resizeEnd(false)" @lostpointercapture="resizeEnd(false)" />
          </th>
          <th v-if="!readonly" scope="col" class="knote-column-add" :style="{ width: ADD_WIDTH + 'px' }"><Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="Plus" aria-label="Añadir propiedad" title="Añadir propiedad" @click="database.editProperty()" /></th>
        </tr></thead>
      </template>
      <tbody>
        <tr v-if="!rows.length && (readonly || !page.entries.length)"><td :colspan="columns.length + 1" class="knote-empty-cell">{{ page.entries.length ? 'Nada coincide con la búsqueda o los filtros.' : 'Todavía no hay elementos.' }}</td></tr>
        <template v-for="row in rows.slice(0, limit)" :key="row.key">
          <tr v-if="row.kind === 'group'" class="knote-sheet-group" @dragover="rowDrag && $event.preventDefault()" @drop.prevent="dropRow(row)">
            <th v-for="(column, index) in columns" :key="column.id" :scope="index === 0 ? 'rowgroup' : undefined" :data-column="column.id" :data-kind="kindOf(column)">
              <span v-if="index === 0" class="knote-group-cell">
                <button type="button" class="knote-group-toggle" :aria-expanded="!folded(row.group)" @click="foldGroup(row.group)"><Icon :icon="folded(row.group) ? ChevronRight : ChevronDown" size="xs" /><GroupTitle :group="row.group" /></button>
                <Button v-if="!readonly" variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="Plus" :aria-label="'Añadir en ' + row.group.name" @click="database.create((entry) => moveToGroup(page, entry, view.groupBy!, row.group.id))" />
              </span>
              <span v-else class="knote-group-summary">{{ summaryText(row.group.entries, column) }}</span>
            </th>
            <td v-if="!readonly" />
          </tr>
          <tr v-else-if="row.kind === 'task'" v-bind="entryAttributes(row.entry.id)" class="knote-table-entry-row" :class="{ 'knote-sheet-child-row': row.depth > 0, 'knote-table-entry-row--selected': selectedId === row.entry.id }"
            :data-tone="entryTone(page, row.entry, view.colorBy)" :data-drop="rowTarget === row.key || undefined" @focusin="readonly || useEntry(row.entry.id)" @focusout="readonly || release()" @dragover="rowDrag && ($event.preventDefault(), rowTarget = row.key)" @drop.prevent="dropRow(row)">
            <template v-for="column in columns" :key="column.id">
              <th v-if="column.id === 'title'" scope="row" data-column="title">
                <div class="knote-row-title" :style="{ '--knote-task-depth': Math.min(row.depth, 4) }">
                  <template v-if="readonly">
                    <Icon :icon="icon(row.entry)" size="sm" :style="iconStyle(row.entry)" />
                    <Button variant="soft" color="neutral" size="sm" class="knote-row-name knote-public-entry-link" @click="open(row.entry)"><span>{{ row.entry.title || 'Sin título' }}</span></Button>
                  </template>
                  <template v-else>
                    <Button v-if="manual" variant="soft" color="neutral" size="sm" :prefix-icon="GripVertical" class="knote-row-grip" :aria-label="'Mover ' + row.entry.title" title="Arrastra para mover · Alt + ↑ o ↓" draggable="true"
                      @keydown="rowKey($event, row)" @dragstart="rowDrag = row; $event.dataTransfer?.setData('text/plain', row.entry.title)" @dragend="rowDrag = null; rowTarget = ''" />
                    <Button v-if="subtasks(row.entry).length" variant="soft" color="neutral" size="sm" class="knote-row-toggle" :prefix-icon="row.expanded ? ChevronDown : ChevronRight" :aria-expanded="row.expanded" :disabled="filtering" :aria-label="'Subtareas de ' + row.entry.title" @click="toggleBranch(row.entry.id)" />
                    <Button v-else :id="'add-subtask-' + row.entry.id" variant="soft" color="neutral" size="sm" class="knote-row-toggle knote-row-add" :prefix-icon="Plus" :aria-label="'Añadir subtarea a ' + row.entry.title" @click="openDraft(row.entry)" />
                    <PageIconPicker compact :id="'table-task-icon-' + row.key" :label="'Personalizar icono de ' + (row.entry.title || 'Sin título')" :icon="icon(row.entry)" :icon-id="row.entry.icon" :options="pageIconOptions" :color="row.entry.iconColor" subject="tarea"
                      @update:icon-id="database.setIcon(row.entry, $event)" @update:color="database.setIconColor(row.entry, $event)" />
                    <Input v-if="renaming === row.key" id="database-rename" v-model="nameDraft" label="Nombre" size="sm" variant="surface" class="knote-row-rename" maxlength="500" @blur="finishRename(row)" @keydown="renameKey($event, row)" />
                    <Button v-else :id="'rename-' + row.key" variant="soft" color="neutral" size="sm" class="knote-row-name" :title="row.entry.title" :aria-label="'Renombrar ' + row.entry.title" @click="rename(row)"><span>{{ row.entry.title || 'Sin título' }}</span></Button>
                    <Button v-if="subtasks(row.entry).length" :id="'add-subtask-' + row.entry.id" variant="soft" color="neutral" size="sm" :prefix-icon="Plus" class="knote-row-add-child" :aria-label="'Añadir subtarea a ' + row.entry.title" title="Añadir subtarea" @click="openDraft(row.entry)" />
                    <Button variant="soft" color="neutral" size="sm" :prefix-icon="PanelRightOpen" class="knote-row-page" :aria-label="'Abrir ' + row.entry.title" title="Abrir como página" @click="open(row.entry)" />
                  </template>
                </div>
              </th>
              <td v-else :data-column="column.id" :data-kind="kindOf(column)">
                <PropertyValue v-if="readonly" :page="page" :entry="row.entry" :property="column" :token="token" />
                <DescriptionCell v-else-if="column.id === 'content'" :id="'description-' + row.key" :title="row.entry.title" :content="row.entry.content || ''" @change="row.entry.content = $event; touch()" @conflict="database.notify('Se actualizó la descripción', 'Abre la celda de nuevo para editar la última versión.', 'warning')" />
                <PropertyCell v-else :id="'cell-' + column.id + '-' + row.key" :page="page" :entry="row.entry" :property="column" @change="touch" />
              </td>
            </template>
            <td v-if="!readonly" aria-hidden="true" />
          </tr>
          <tr v-else class="knote-sheet-draft-row">
            <template v-for="column in columns" :key="column.id">
              <th v-if="column.id === 'title'" scope="row" data-column="title">
                <form class="knote-row-title knote-draft-form" :class="{ 'knote-draft-form--manual': manual }" :style="{ '--knote-task-depth': Math.min(row.depth, 4) }" @submit.prevent="saveDraft(row.entry)" @keydown.escape.stop.prevent="cancelDraft(row.entry)">
                  <Icon :icon="FileText" size="sm" class="knote-draft-icon" aria-hidden="true" />
                  <Input :id="'table-new-subtask-' + row.entry.id" v-model="draftTitle" :label="'Nueva subtarea de ' + row.entry.title" placeholder="Nueva subtarea" size="sm" variant="surface" maxlength="500" class="knote-draft-name" />
                  <Button type="submit" variant="soft" color="neutral" size="sm" :prefix-icon="Plus" class="knote-draft-action" :disabled="!draftTitle.trim()" aria-label="Crear subtarea" title="Crear subtarea (Intro)" />
                  <Button variant="soft" color="neutral" size="sm" :prefix-icon="X" class="knote-draft-action" aria-label="Cerrar nueva subtarea" title="Cancelar (Esc)" @click="cancelDraft(row.entry)" />
                </form>
              </th>
              <td v-else :data-column="column.id" />
            </template>
            <td aria-hidden="true" />
          </tr>
        </template>
        <tr v-if="rows.length > limit" class="knote-sheet-footer"><td :colspan="columns.length + 1"><Button variant="soft" color="neutral" size="sm" @click="limit += STEP">Mostrar más ({{ rows.length - limit }})</Button></td></tr>
        <tr v-if="!readonly" class="knote-sheet-footer"><td :colspan="columns.length + 1">
          <form class="knote-sheet-inline-form" @submit.prevent="addRow">
            <Icon :icon="Plus" size="sm" />
            <Input id="table-new-entry" v-model="newTitle" label="Nueva fila" placeholder="Nueva fila" size="sm" variant="surface" maxlength="500" @keydown.escape.stop.prevent="newTitle = ''" />
            <Button v-if="newTitle.trim()" type="submit" variant="soft" color="neutral" size="sm">Crear</Button>
          </form>
        </td></tr>
      </tbody>
      <template v-if="entries.length && totals && (!readonly || hasSummaries)" #footer>
        <tr class="knote-sheet-totals" :data-used="hasSummaries || undefined">
          <td v-for="column in columns" :key="column.id" :data-column="column.id" :data-kind="kindOf(column)">
            <DropdownMenu v-if="!readonly" :id="'summary-' + column.id" :label="'Cálculo de ' + column.name" :items="summaryItems(column)" align="end" variant="surface" @select="setSummary(column, $event)">
              <template #trigger><template v-if="summaries[column.id]"><small>{{ SUMMARY_LABELS[summaries[column.id]] }}</small><b>{{ summaryText(entries, column) }}</b></template><small v-else>Calcular</small></template>
            </DropdownMenu>
            <span v-else-if="summaries[column.id]" class="knote-summary"><small>{{ SUMMARY_LABELS[summaries[column.id]] }}</small><b>{{ summaryText(entries, column) }}</b></span>
          </td>
          <td v-if="!readonly" />
        </tr>
      </template>
    </Table>
  </div>
</template>
