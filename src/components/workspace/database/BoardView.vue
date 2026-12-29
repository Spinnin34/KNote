<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { ChevronsLeftRight, MoreHorizontal, Plus } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import Icon from '@/components/ui/Icon.vue';
import type { MenuItem, MenuSelection } from '@/components/ui/menu';
import { useLiveEntries } from '@/domain/live/context';
import { placeEntry } from '@/domain/database/entries';
import { findProperty, pageStages } from '@/domain/database/properties';
import { setStages } from '@/domain/database/schema';
import { canMoveBetweenGroups, entryTone, groupEntries, moveToGroup, summarize, SUMMARY_LABELS, type EntryGroup } from '@/domain/database/views';
import { announce } from '@/lib/accessibility';
import type { PageEntry } from '@/domain/workspace/types';
import { useDatabase } from './context';
import EntryCard from './EntryCard.vue';
import GroupTitle from './GroupTitle.vue';

const database = useDatabase();
const { page, view, entries, readonly, open, touch, setState, state } = database;
const { entryAttributes, useEntry } = useLiveEntries();
const STEP = 60;
const shown = ref<Record<string, number>>({});
const by = computed(() => findProperty(page.value, view.value.groupBy) ? view.value.groupBy! : 'status');
const property = computed(() => findProperty(page.value, by.value)!);
const movable = computed(() => !readonly && canMoveBetweenGroups(property.value));
// A column for what has no value only makes sense when there is something in it.
const groups = computed(() => groupEntries(page.value, entries.value, by.value, view.value.hideEmpty));
const folded = (group: EntryGroup) => state.value.collapsedGroups?.includes(view.value.id + ':' + group.id) ?? false;
const measured = computed(() => view.value.measure && view.value.measure.kind !== 'count' ? view.value.measure : null);
const measureName = computed(() => measured.value ? `${SUMMARY_LABELS[measured.value.kind]} de ${findProperty(page.value, measured.value.property)?.name ?? ''}` : '');

function fold(group: EntryGroup): void {
  const key = view.value.id + ':' + group.id;
  const current = state.value.collapsedGroups ?? [];
  setState({ collapsedGroups: folded(group) ? current.filter((item) => item !== key) : [...current, key] });
}
function columnMenu(group: EntryGroup): MenuItem[] {
  const ordered = (property.value.type === 'status' || property.value.field?.options) && group.id;
  const ids = property.value.type === 'status' ? pageStages(page.value).map((stage) => stage.id) : property.value.field?.options?.map((option) => option.id) ?? [];
  return [
    { id: 'fold', label: 'Plegar columna' },
    ...(ordered ? [
      { id: 'left', label: 'Mover a la izquierda', disabled: ids[0] === group.id },
      { id: 'right', label: 'Mover a la derecha', disabled: ids.at(-1) === group.id },
    ] : []),
    ...(property.value.type === 'status' || property.value.field ? [{ id: 'separator', type: 'separator' as const }, { id: 'edit', label: property.value.type === 'status' ? 'Editar columnas…' : `Editar «${property.value.name}»…` }] : []),
  ];
}
function moveColumn<T extends { id: string }>(items: readonly T[], id: string, step: number): T[] {
  const next = [...items];
  const from = next.findIndex((item) => item.id === id);
  if (from < 0 || !next[from + step]) return next;
  next.splice(from + step, 0, ...next.splice(from, 1));
  return next;
}
function onColumnMenu({ id }: MenuSelection, group: EntryGroup): void {
  if (id === 'fold') fold(group);
  else if (id === 'edit') editColumns();
  else {
    const step = id === 'left' ? -1 : 1;
    if (property.value.type === 'status') setStages(page.value, moveColumn(pageStages(page.value), group.id, step));
    else if (property.value.field?.options) property.value.field.options = moveColumn(property.value.field.options, group.id, step);
    touch();
  }
}
function editColumns(): void {
  if (property.value.type === 'status') database.editStages();
  else database.editProperty(property.value.id);
}

const dragged = ref<{ id: string; from: string } | null>(null);
const target = ref('');
const over = ref<string | null>(null);
function dragStart(entry: PageEntry, group: EntryGroup, event: DragEvent): void {
  dragged.value = { id: entry.id, from: group.id };
  if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', entry.id); lift(event); }
  useEntry(entry.id);
}
/** What travels with the pointer is the card itself, slightly tilted, as if picked up. */
function lift(event: DragEvent): void {
  const card = event.currentTarget as HTMLElement | null;
  if (!card || !event.dataTransfer?.setDragImage) return;
  const box = card.getBoundingClientRect();
  const holder = document.createElement('div');
  holder.className = 'knote-card-lifted';
  holder.style.width = `${box.width}px`;
  const copy = card.cloneNode(true) as HTMLElement;
  copy.removeAttribute('data-entry-id');
  holder.append(copy);
  (card.closest('.knote-shell') ?? document.body).append(holder);
  event.dataTransfer.setDragImage(holder, event.clientX - box.left + 16, event.clientY - box.top + 16);
  window.setTimeout(() => holder.remove());
}
function dragEnd(): void { dragged.value = null; target.value = ''; over.value = null; useEntry(null); }
function dragOver(group: EntryGroup, event: DragEvent, entry?: PageEntry): void {
  if (!dragged.value || (!movable.value && group.id !== dragged.value.from)) return;
  event.preventDefault();
  over.value = group.id;
  target.value = entry && entry.id !== dragged.value.id ? entry.id : '';
}
function drop(group: EntryGroup, event: DragEvent, next?: PageEntry): void {
  const moving = dragged.value;
  const entry = page.value.entries.find((item) => item.id === moving?.id);
  dragEnd();
  if (!moving || !entry) return;
  if (group.id !== moving.from) {
    if (!moveToGroup(page.value, entry, by.value, group.id, moving.from)) return;
    if (group.limit && group.entries.length >= group.limit) database.notify('Columna por encima de su límite', `«${group.name}» está pensada para ${group.limit} como máximo.`, 'warning');
  }
  if (next && next.id !== entry.id) {
    if (view.value.sorts.length) { if (group.id === moving.from) database.notify('La vista tiene un orden', 'Quita el orden de la vista para colocar las tarjetas a mano.', 'info'); }
    else {
      const bounds = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-entry-id]')?.getBoundingClientRect();
      placeEntry(page.value, entry.id, next.id, Boolean(bounds && event.clientY >= bounds.top + bounds.height / 2));
    }
  } else if (!next && !view.value.sorts.length) {
    const last = group.entries.filter((item) => item.id !== entry.id).at(-1);
    if (last) placeEntry(page.value, entry.id, last.id, true);
  }
  touch();
}

const root = ref<HTMLElement | null>(null);
/** The keyboard's way of dragging a card to the column next to it. */
async function moveCard(entry: PageEntry, group: EntryGroup, step: 1 | -1): Promise<void> {
  const next = groups.value[groups.value.findIndex((item) => item.id === group.id) + step];
  if (!movable.value || !next || !moveToGroup(page.value, entry, by.value, next.id, group.id)) return;
  touch();
  await nextTick();
  root.value?.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(entry.id)}"]`)?.focus();
  announce(`${entry.title} pasa a la columna ${next.name}`);
}
onBeforeUnmount(() => { if (dragged.value) useEntry(null); });
</script>

<template>
  <div ref="root" class="knote-kanban" :data-size="view.size ?? 'medium'" :data-dragging="dragged ? true : undefined" :aria-label="'Tablero por ' + property.name.toLowerCase()">
    <template v-for="group in groups" :key="group.id">
      <Button v-if="folded(group)" variant="soft" color="neutral" class="knote-kanban-folded" :data-tone="group.color" :aria-label="'Desplegar ' + group.name" :title="'Desplegar ' + group.name" @click="fold(group)"
        @dragover="dragOver(group, $event)" @drop.prevent="drop(group, $event)">
        <Icon :icon="ChevronsLeftRight" size="xs" /><small>{{ group.entries.length }}</small><span>{{ group.name }}</span>
      </Button>
      <section v-else class="knote-kanban-column" :data-tone="group.color" :data-over="over === group.id && dragged?.from !== group.id || undefined" :aria-label="group.name" @dragover="dragOver(group, $event)" @drop.prevent="drop(group, $event)">
        <header>
          <h2><GroupTitle :group="group" /></h2>
          <template v-if="!readonly">
            <DropdownMenu :id="'column-options-' + (group.id || 'none')" :label="'Opciones de ' + group.name" :items="columnMenu(group)" align="end" variant="surface" @select="onColumnMenu($event, group)">
              <template #trigger><Icon :icon="MoreHorizontal" size="sm" /></template>
            </DropdownMenu>
          </template>
        </header>
        <p v-if="measured" class="knote-kanban-total" :title="measureName"><span class="sr-only">{{ measureName }}: </span>{{ summarize(page, group.entries, measured).text }}</p>
        <TransitionGroup tag="div" name="knote-card" class="knote-kanban-cards">
          <Card v-for="entry in group.entries.slice(0, shown[group.id] ?? STEP)" :key="entry.id" v-bind="entryAttributes(entry.id)" :data-tone="entryTone(page, entry, view.colorBy)" variant="glass" padding="none" class="knote-card"
            :data-dragging="dragged?.id === entry.id || undefined" :data-drop="target === entry.id || undefined" :data-done="entry.status === 'Hecho' || undefined" role="button" tabindex="0" :draggable="!readonly" :aria-label="'Abrir ' + (entry.title || 'Sin título')"
            :aria-description="movable ? 'Alt y flecha izquierda o derecha la pasan a otra columna' : undefined"
            @keydown.alt.left.prevent="moveCard(entry, group, -1)" @keydown.alt.right.prevent="moveCard(entry, group, 1)" @click="open(entry)" @keydown.enter.self.prevent="open(entry)" @keydown.space.self.prevent="open(entry)"
            @dragstart.stop="dragStart(entry, group, $event)" @dragover.stop="dragOver(group, $event, entry)" @drop.stop.prevent="drop(group, $event, entry)" @dragend="dragEnd">
            <EntryCard :entry="entry" :without="by" />
          </Card>
          <p v-if="!group.entries.length && (dragged || readonly || !movable)" key="empty" class="knote-kanban-empty">{{ dragged && movable ? 'Suelta aquí' : 'Sin elementos' }}</p>
          <Button v-if="group.entries.length > (shown[group.id] ?? STEP)" key="more" variant="soft" color="neutral" size="sm" @click="shown[group.id] = (shown[group.id] ?? STEP) + STEP">Mostrar más ({{ group.entries.length - (shown[group.id] ?? STEP) }})</Button>
        </TransitionGroup>
        <Button v-if="!readonly && movable" variant="soft" color="neutral" size="sm" class="knote-kanban-new" :prefix-icon="Plus" :aria-label="'Añadir tarjeta en ' + group.name" @click="database.create((entry) => moveToGroup(page, entry, by, group.id))">Nueva</Button>
      </section>
    </template>
    <Button v-if="!readonly && (property.type === 'status' || property.field?.options)" variant="soft" color="neutral" class="knote-kanban-add" :prefix-icon="Plus" @click="editColumns">Columna</Button>
  </div>
</template>
