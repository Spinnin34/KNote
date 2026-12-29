<script setup lang="ts">
import { computed, provide, ref } from 'vue';
import { FileText } from '@lucide/vue';
import Tabs from '@/components/ui/Tabs.vue';
import { visibleEntries } from '@/domain/database/entries';
import { pageProperties } from '@/domain/database/properties';
import { usePageTones } from '@/lib/tones';
import { activeViewOf, pageViews, tabViews } from '@/domain/database/views';
import { pageIconOptions } from '@/domain/workspace/page-icons';
import type { DatabaseViewState, PageEntry, WorkspacePage } from '@/domain/workspace/types';
import { databaseContextKey, READ_ONLY_CONTEXT, viewIcon } from './context';
import { VIEW_COMPONENTS } from './view-components';

/** A published board or table: the same views, to look at. */
const props = defineProps<{ page: WorkspacePage; token: string }>();
const emit = defineEmits<{ open: [entry: PageEntry] }>();
const state = ref<DatabaseViewState>({ view: props.page.type === 'database' ? 'table' : 'board', query: '', filter: 'Todas', sort: 'manual', properties: ['content', 'status', 'priority', 'due', 'tags'], collapsedEntryIds: [] });
const page = computed(() => props.page);
usePageTones(() => props.page);
const views = computed(() => tabViews(pageViews(props.page), view.value.id));
const view = computed(() => activeViewOf(props.page, state.value));
const properties = computed(() => pageProperties(props.page));
const visible = computed(() => {
  const list = properties.value.filter((property) => property.id !== 'title' && !view.value.hidden.includes(property.id));
  return [...new Set([...view.value.columnOrder ?? [], ...list.map(({ id }) => id)])].flatMap((id) => list.find((property) => property.id === id) ?? []);
});
const result = computed(() => visibleEntries(props.page, view.value, ''));
const active = computed({ get: () => view.value.id, set: (id: string) => { state.value = { ...state.value, activeViewId: id, view: views.value.find((item) => item.id === id)?.type === 'table' ? 'table' : 'board' }; } });
provide(databaseContextKey, {
  ...READ_ONLY_CONTEXT, page, view, properties, visible, state: computed(() => state.value), entries: computed(() => result.value.entries), children: (entry) => result.value.children(entry), filtering: computed(() => view.value.filters.length > 0),
  readonly: true, token: props.token, selectedId: computed(() => null), open: (entry) => emit('open', entry), setState: (change) => { state.value = { ...state.value, ...change }; },
  icon: (entry) => pageIconOptions.find((option) => option.id === entry.icon)?.icon ?? FileText, iconStyle: (entry) => ({ color: entry.iconColor || 'var(--knote-icon)' }),
});
</script>

<template>
  <div class="knote-database-shell knote-db">
    <div v-if="views.length > 1" class="knote-db-bar"><div class="knote-db-tabs"><Tabs id="public-view-tabs" v-model="active" :items="views.map((item) => ({ id: item.id, label: item.name, icon: viewIcon(item) }))" label="Vistas" type="underline" size="sm" :panel-surface="false" /></div></div>
    <component :is="VIEW_COMPONENTS[view.type]" :key="view.id" />
  </div>
</template>
