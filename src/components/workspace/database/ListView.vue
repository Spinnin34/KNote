<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronDown, ChevronRight, Plus } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Icon from '@/components/ui/Icon.vue';
import { useLiveEntries } from '@/domain/live/context';
import { applyStatus, pageStages, propertyValue } from '@/domain/database/properties';
import { entryTone, groupEntries, moveToGroup, type EntryGroup } from '@/domain/database/views';
import type { PageEntry } from '@/domain/workspace/types';
import { useDatabase } from './context';
import GroupTitle from './GroupTitle.vue';
import PropertyValue from './PropertyValue.vue';

const { page, view, entries, visible, readonly, open, create, touch, icon, iconStyle, state, setState, token } = useDatabase();
const { entryAttributes } = useLiveEntries();
const STEP = 150;
const limit = ref(STEP);
const groups = computed(() => groupEntries(page.value, entries.value.slice(0, limit.value), view.value.groupBy, view.value.hideEmpty ?? true));
const properties = computed(() => visible.value.filter((property) => property.id !== view.value.groupBy && property.id !== 'content' && property.type !== 'image'));
const done = (entry: PageEntry) => entry.status === 'Hecho';
const folded = (group: EntryGroup) => Boolean(group.name) && (state.value.collapsedGroups?.includes(view.value.id + ':' + group.id) ?? false);
function fold(group: EntryGroup): void {
  const key = view.value.id + ':' + group.id;
  const current = state.value.collapsedGroups ?? [];
  setState({ collapsedGroups: folded(group) ? current.filter((item) => item !== key) : [...current, key] });
}
function complete(entry: PageEntry, value: boolean): void {
  const stage = pageStages(page.value).find((item) => (item.status === 'Hecho') === value)!;
  applyStatus(entry, stage.status);
  if (page.value.database?.stages?.length) entry.stage = stage.id;
  touch();
}
function add(group: EntryGroup): void { create((entry) => { if (view.value.groupBy) moveToGroup(page.value, entry, view.value.groupBy, group.id); }); }
function hasValue(entry: PageEntry, property: (typeof properties.value)[number]): boolean {
  const value = propertyValue(page.value, entry, property);
  return value !== null && value !== false && !(Array.isArray(value) && !value.length);
}
</script>

<template>
  <div class="knote-list-view" :style="{ '--knote-values': properties.length }">
    <section v-for="group in groups" :key="group.id">
      <h2 v-if="group.name"><button type="button" class="knote-group-toggle" :aria-expanded="!folded(group)" @click="fold(group)"><Icon :icon="folded(group) ? ChevronRight : ChevronDown" size="xs" /><GroupTitle :group="group" /></button>
        <Button v-if="!readonly" variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="Plus" :aria-label="'Añadir en ' + group.name" :title="'Añadir en ' + group.name" @click="add(group)" /></h2>
      <ul v-if="!folded(group)">
        <li v-for="entry in group.entries" :key="entry.id" v-bind="entryAttributes(entry.id)" :data-tone="entryTone(page, entry, view.colorBy)" :data-done="done(entry) || undefined">
          <Checkbox v-if="!readonly" :id="'list-done-' + group.id + entry.id" :model-value="done(entry)" :label="'Completar ' + entry.title" size="sm" class="knote-cell-checkbox" @update:model-value="complete(entry, $event === true)" />
          <button type="button" class="knote-list-open" @click="open(entry)"><Icon :icon="icon(entry)" size="sm" :style="iconStyle(entry)" /><span>{{ entry.title || 'Sin título' }}</span></button>
          <span class="knote-list-values"><template v-for="property in properties" :key="property.id"><span v-if="hasValue(entry, property)" class="knote-list-value" :data-kind="property.kind" :title="property.name"><small v-if="property.type === 'number'">{{ property.name }}</small><PropertyValue :page="page" :entry="entry" :property="property" :token="token" /></span><i v-else aria-hidden="true" /></template></span>
        </li>
      </ul>
      <Button v-if="!readonly && !group.name" variant="soft" color="neutral" size="sm" class="knote-list-add" :prefix-icon="Plus" @click="add(group)">Nuevo</Button>
    </section>
    <p v-if="!entries.length" class="knote-view-empty">No hay nada que mostrar.</p>
    <Button v-if="entries.length > limit" variant="soft" color="neutral" size="sm" class="knote-more" @click="limit += STEP">Mostrar más ({{ entries.length - limit }})</Button>
  </div>
</template>
