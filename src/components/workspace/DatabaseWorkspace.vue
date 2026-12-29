<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, provide, reactive, ref } from 'vue';
import type { LucideIcon } from '@lucide/vue';
import { ArrowUpDown, Copy, Download, Filter, ListTree, MoreHorizontal, MoveLeft, MoveRight, Pencil, Plus, Search, SlidersHorizontal, Tag, Trash2, Upload, Columns3 } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import Modal from '@/components/ui/Modal.vue';
import Popup from '@/components/ui/Popup.vue';
import Tabs from '@/components/ui/Tabs.vue';
import type { MenuItem, MenuSelection } from '@/components/ui/menu';
import { exportCsv, importCsv } from '@/domain/database/csv';
import { fitFilters, visibleEntries } from '@/domain/database/entries';
import { pageProperties } from '@/domain/database/properties';
import { buildDatabaseTemplate, type DatabaseTemplateId } from '@/domain/database/templates';
import { activeViewOf, newView, pageViews, VIEW_TYPE_LABELS, VIEW_TYPES } from '@/domain/database/views';
import { makeId } from '@/domain/workspace/ids';
import { walkTasks } from '@/domain/workspace/task-tree';
import type { DatabaseView, DatabaseViewState, DatabaseViewType, PageEntry, WorkspacePage } from '@/domain/workspace/types';
import { countLabel, databaseContextKey, VIEW_ICONS } from './database/context';
import DatabaseStart from './database/DatabaseStart.vue';
import FilterPanel from './database/FilterPanel.vue';
import SortPanel from './database/SortPanel.vue';
import { VIEW_COMPONENTS } from './database/view-components';
import ViewSettings from './database/ViewSettings.vue';

const props = defineProps<{
  page: WorkspacePage; state: DatabaseViewState; selectedEntryId: string | null;
  entryIcon: (entry: PageEntry) => LucideIcon; entryIconStyle: (entry: PageEntry) => Record<string, string>;
}>();
const emit = defineEmits<{
  change: []; state: [change: Partial<DatabaseViewState>]; open: [entry: PageEntry];
  setIcon: [entry: PageEntry, icon: string | undefined]; setIconColor: [entry: PageEntry, color: string];
  notify: [title: string, description: string, color?: 'info' | 'warning'];
}>();
const PropertyDialog = defineAsyncComponent(() => import('./database/PropertyDialog.vue'));
const StagesDialog = defineAsyncComponent(() => import('./database/StagesDialog.vue'));
const TagsDialog = defineAsyncComponent(() => import('./database/TagsDialog.vue'));

const page = computed(() => props.page);
const views = computed(() => pageViews(props.page, props.state));
const view = computed(() => activeViewOf(props.page, props.state));
const activeId = computed({ get: () => view.value.id, set: (id: string) => selectView(id) });
const properties = computed(() => pageProperties(props.page));
const visible = computed(() => {
  const order = view.value.columnOrder ?? [];
  const list = properties.value.filter((property) => property.id !== 'title' && !view.value.hidden.includes(property.id));
  return [...new Set([...order, ...list.map(({ id }) => id)])].flatMap((id) => list.find((property) => property.id === id) ?? []);
});
const result = computed(() => visibleEntries(props.page, view.value, props.state.query));
const entries = computed(() => result.value.entries);
const filtering = computed(() => Boolean(props.state.query.trim() || view.value.filters.length));
const query = computed({ get: () => props.state.query, set: (value: string) => emit('state', { query: value.slice(0, 240) }) });
const untouched = computed(() => !props.page.entries.length && !props.page.fields?.length && !props.page.views?.length);

function touch(): void { emit('change'); }
const copyOf = (value: DatabaseView): DatabaseView => JSON.parse(JSON.stringify(value));
/** The first change to a view is what makes them part of the page. */
function ownViews(): DatabaseView[] {
  const target = page.value;
  target.views = target.views?.length ? target.views : views.value.map(copyOf);
  return target.views;
}
function setView(change: Partial<DatabaseView>): void {
  const id = view.value.id;
  const target = ownViews().find((item) => item.id === id);
  if (!target) return;
  for (const [key, value] of Object.entries(change) as [keyof DatabaseView, never][]) { if (value === undefined) delete target[key]; else target[key] = value; }
  if (props.state.activeViewId !== id) emit('state', { activeViewId: id });
  touch();
}
function selectView(id: string): void {
  const chosen = views.value.find((item) => item.id === id);
  if (chosen) emit('state', { activeViewId: id, view: chosen.type === 'table' ? 'table' : 'board' });
}
function create(fill?: (entry: PageEntry) => void): void {
  const entry: PageEntry = reactive({ id: makeId(), title: '', status: 'Por hacer', done: false, content: '', tags: [], subtasks: [] });
  fitFilters(props.page, entry, view.value);
  fill?.(entry);
  page.value.entries.push(entry);
  touch();
  const added = page.value.entries.at(-1);
  if (!added) return;
  emit('open', added);
  void nextTick(() => window.setTimeout(() => document.getElementById('entry-detail-title')?.focus(), 60));
}

const propertyDialog = ref(false);
const propertyId = ref<string>();
const stagesDialog = ref(false);
const tagsDialog = ref(false);
const used = reactive({ property: false, stages: false, tags: false });
const filterOpen = ref(false);
const sortOpen = ref(false);
const settingsOpen = ref(false);
function editProperty(id?: string): void { settingsOpen.value = false; propertyId.value = id; used.property = true; void nextTick(() => { propertyDialog.value = true; }); }
function editStages(): void { used.stages = true; void nextTick(() => { stagesDialog.value = true; }); }
function editTags(): void { used.tags = true; void nextTick(() => { tagsDialog.value = true; }); }
/** A new property has to be seen where it was asked for. */
function showAdded(id: string): void {
  if (props.page.views?.length) for (const item of props.page.views) if (item.id !== view.value.id && item.columnOrder) item.hidden = [...item.hidden, id];
}
const notify = (title: string, description: string, color?: 'info' | 'warning') => emit('notify', title, description, color);
provide(databaseContextKey, {
  page, view, entries, properties, visible, readonly: false, selectedId: computed(() => props.selectedEntryId), icon: (entry) => props.entryIcon(entry), iconStyle: (entry) => props.entryIconStyle(entry),
  open: (entry) => emit('open', entry), touch, create, setView, children: (entry) => result.value.children(entry), filtering, state: computed(() => props.state), setState: (change) => emit('state', change),
  setIcon: (entry, icon) => emit('setIcon', entry, icon), setIconColor: (entry, color) => emit('setIconColor', entry, color), editProperty, editStages, notify,
});

// ── Views ───────────────────────────────────────────────────────────────────
const tabs = computed(() => views.value.map(({ id, name, type }) => ({ id, label: name, icon: VIEW_ICONS[type] })));
const addItems: MenuItem[] = VIEW_TYPES.map((type) => ({ id: type, label: VIEW_TYPE_LABELS[type], icon: VIEW_ICONS[type] }));
function uniqueName(name: string): string {
  const names = new Set(views.value.map((item) => item.name));
  let next = name;
  for (let count = 2; names.has(next); count += 1) next = `${name} ${count}`;
  return next;
}
function addView({ id }: MenuSelection): void {
  const type = id as DatabaseViewType;
  const added = newView(type, 'view-' + makeId(), props.page, uniqueName(VIEW_TYPE_LABELS[type]));
  ownViews().push(added);
  touch();
  selectView(added.id);
}
const viewItems = computed((): MenuItem[] => {
  const index = views.value.findIndex((item) => item.id === view.value.id);
  return [
    { id: 'rename', label: 'Cambiar nombre…', icon: Pencil }, { id: 'duplicate', label: 'Duplicar vista', icon: Copy },
    { id: 'type', label: 'Mostrar como', type: 'submenu', icon: VIEW_ICONS[view.value.type], children: VIEW_TYPES.map((type) => ({ id: 'type:' + type, label: VIEW_TYPE_LABELS[type], type: 'radio' as const, group: 'type', checked: view.value.type === type })) },
    { id: 'left', label: 'Mover a la izquierda', icon: MoveLeft, disabled: index === 0 }, { id: 'right', label: 'Mover a la derecha', icon: MoveRight, disabled: index === views.value.length - 1 },
    { id: 'separator', type: 'separator' }, { id: 'delete', label: 'Eliminar vista', icon: Trash2, destructive: true, disabled: views.value.length < 2 },
  ];
});
const renameDialog = ref(false);
const viewName = ref('');
function onViewMenu({ id }: MenuSelection): void {
  if (id === 'rename') { viewName.value = view.value.name; renameDialog.value = true; return; }
  if (id.startsWith('type:')) {
    const type = id.slice(5) as DatabaseViewType;
    const base = newView(type, view.value.id, props.page, view.value.name);
    const plain = Object.values(VIEW_TYPE_LABELS).includes(view.value.name);
    setView({ type, ...(plain ? { name: uniqueName(VIEW_TYPE_LABELS[type]) } : {}), ...Object.fromEntries((['groupBy', 'dateBy', 'cover', 'size', 'measure'] as const).flatMap((key) => base[key] !== undefined && view.value[key] === undefined ? [[key, base[key]]] : [])) });
    return;
  }
  const list = ownViews();
  const index = list.findIndex((item) => item.id === view.value.id);
  if (id === 'duplicate') {
    const copy = { ...copyOf(list[index]), id: 'view-' + makeId(), name: uniqueName(list[index].name) };
    list.splice(index + 1, 0, copy);
    touch();
    selectView(copy.id);
  } else if (id === 'delete' && list.length > 1) {
    const [gone] = list.splice(index, 1);
    touch();
    selectView(list[Math.max(0, index - 1)].id);
    notify('Vista eliminada', `«${gone.name}» ya no está. Los elementos siguen intactos.`, 'info');
  } else if (id === 'left' || id === 'right') {
    list.splice(index + (id === 'left' ? -1 : 1), 0, ...list.splice(index, 1));
    touch();
  }
}
function saveViewName(): void {
  if (!viewName.value.trim()) return;
  setView({ name: viewName.value.trim().slice(0, 120) });
  renameDialog.value = false;
}

// ── More ────────────────────────────────────────────────────────────────────
const branches = computed(() => view.value.type === 'table' ? [...walkTasks(props.page.entries)].filter((entry) => entry.subtasks?.length).map((entry) => entry.id) : []);
const moreItems = computed((): MenuItem[] => [
  { id: 'stages', label: 'Columnas del tablero…', icon: Columns3 }, { id: 'tags', label: 'Etiquetas…', icon: Tag },
  ...(branches.value.length && !filtering.value ? [{ id: 'branches', label: props.state.collapsedEntryIds.length ? 'Desplegar subtareas' : 'Plegar subtareas', icon: ListTree }] : []),
  { id: 'separator', type: 'separator' as const }, { id: 'import', label: 'Importar CSV…', icon: Upload }, { id: 'export', label: 'Exportar esta vista a CSV', icon: Download, disabled: !entries.value.length },
]);
const file = ref<HTMLInputElement | null>(null);
function onMore({ id }: MenuSelection): void {
  if (id === 'stages') editStages();
  else if (id === 'tags') editTags();
  else if (id === 'branches') emit('state', { collapsedEntryIds: props.state.collapsedEntryIds.length ? [] : branches.value });
  else if (id === 'import') file.value?.click();
  else if (id === 'export') {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([exportCsv(props.page, entries.value, view.value)], { type: 'text/csv;charset=utf-8' }));
    link.download = `${(props.page.title || 'tabla').replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 80)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  }
}
async function readFile(): Promise<void> {
  const chosen = file.value?.files?.[0];
  if (!chosen) return;
  try {
    if (chosen.size > 10_000_000) throw new Error('El archivo ocupa más de 10 MB.');
    const added = importCsv(props.page, await chosen.text(), makeId);
    touch();
    notify('Archivo importado', `${countLabel(added.rows)}${added.fields ? ` y ${added.fields} ${added.fields === 1 ? 'propiedad nueva' : 'propiedades nuevas'}` : ''}.`, 'info');
  } catch (error) { notify('No se pudo importar', error instanceof Error ? error.message : 'El archivo no se puede leer.', 'warning'); }
  finally { if (file.value) file.value.value = ''; }
}
function useTemplate(id: DatabaseTemplateId): void {
  if (!untouched.value) return;
  const target = props.page;
  Object.assign(target, buildDatabaseTemplate(id, makeId));
  touch();
  if (target.views?.[0]) selectView(target.views[0].id);
}
</script>

<template>
  <div class="knote-database-shell knote-db">
    <div class="knote-db-bar">
      <div class="knote-db-tabs">
        <Tabs id="page-view-tabs" v-model="activeId" :items="tabs" label="Vistas de la página" type="underline" size="sm" :panel-surface="false" />
        <DropdownMenu id="view-options" :label="'Opciones de la vista ' + view.name" :items="viewItems" align="start" variant="surface" @select="onViewMenu"><template #trigger><Icon :icon="MoreHorizontal" size="sm" /></template></DropdownMenu>
        <DropdownMenu id="add-view" label="Añadir vista" :items="addItems" align="start" variant="surface" @select="addView"><template #trigger><Icon :icon="Plus" size="sm" /></template></DropdownMenu>
      </div>
      <div class="knote-db-tools">
        <span v-if="page.entries.length" class="knote-db-count">{{ countLabel(entries.length) }}</span>
        <label class="knote-db-search"><Icon :icon="Search" size="sm" /><input v-model="query" type="search" placeholder="Buscar" aria-label="Buscar elementos" /></label>
        <Popup id="database-filter" v-model="filterOpen" label="Filtros" align="end" :size="view.filters.length ? 'lg' : 'sm'" :initial-focus="false"><template #trigger><Icon :icon="Filter" size="sm" /><span>Filtrar</span><b v-if="view.filters.length">{{ view.filters.length }}</b></template><FilterPanel /></Popup>
        <Popup id="database-sort" v-model="sortOpen" label="Orden" align="end" :size="view.sorts.length ? 'lg' : 'sm'" :initial-focus="false"><template #trigger><Icon :icon="ArrowUpDown" size="sm" /><span>Ordenar</span><b v-if="view.sorts.length">{{ view.sorts.length }}</b></template><SortPanel /></Popup>
        <Popup id="database-settings" v-model="settingsOpen" label="Personalizar la vista" align="end" size="md" :initial-focus="false"><template #trigger><Icon :icon="SlidersHorizontal" size="sm" /><span>Personalizar</span></template><ViewSettings /></Popup>
        <DropdownMenu id="database-more" label="Más opciones" :items="moreItems" align="end" variant="surface" @select="onMore"><template #trigger><Icon :icon="MoreHorizontal" size="sm" /></template></DropdownMenu>
        <Button variant="solid" color="primary" size="sm" :prefix-icon="Plus" @click="create()"><span class="knote-db-new">Nuevo</span></Button>
        <input ref="file" type="file" accept=".csv,.tsv,.txt,text/csv" hidden @change="readFile" />
      </div>
    </div>
    <DatabaseStart v-if="untouched" @choose="useTemplate" />
    <component :is="VIEW_COMPONENTS[view.type]" :key="view.id + view.type" />

    <Modal id="database-view-name" v-model="renameDialog" title="Nombre de la vista" size="sm" close-label="Cerrar">
      <form id="view-name-form" @submit.prevent="saveViewName"><Input id="view-name" v-model="viewName" label="Nombre" maxlength="120" /></form>
      <template #footer><Button variant="soft" color="neutral" @click="renameDialog = false">Cancelar</Button><Button type="submit" form="view-name-form" :disabled="!viewName.trim()">Guardar</Button></template>
    </Modal>
    <PropertyDialog v-if="used.property" v-model="propertyDialog" :page="page" :property-id="propertyId" @change="touch" @added="showAdded" @stages="editStages" @tags="editTags" />
    <StagesDialog v-if="used.stages" v-model="stagesDialog" :page="page" @change="touch" />
    <TagsDialog v-if="used.tags" v-model="tagsDialog" :page="page" @change="touch" />
  </div>
</template>
