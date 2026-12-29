<script setup lang="ts">
import { computed, ref } from 'vue';
import { Plus } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import { useLiveEntries } from '@/domain/live/context';
import { entryTone, groupEntries, moveToGroup } from '@/domain/database/views';
import { useDatabase } from './context';
import EntryCard from './EntryCard.vue';
import GroupTitle from './GroupTitle.vue';

const { page, view, entries, readonly, open, create } = useDatabase();
const { entryAttributes } = useLiveEntries();
const STEP = 60;
const limit = ref(STEP);
const groups = computed(() => groupEntries(page.value, entries.value.slice(0, limit.value), view.value.groupBy, true));
</script>

<template>
  <div class="knote-gallery-view">
    <section v-for="group in groups" :key="group.id">
      <h2 v-if="group.name"><GroupTitle :group="group" /></h2>
      <div class="knote-gallery" :data-size="view.size ?? 'medium'">
        <Card v-for="entry in group.entries" :key="entry.id" v-bind="entryAttributes(entry.id)" :data-tone="entryTone(page, entry, view.colorBy)" variant="glass" padding="none" class="knote-card" role="button" tabindex="0" :aria-label="'Abrir ' + (entry.title || 'Sin título')"
          @click="open(entry)" @keydown.enter.self.prevent="open(entry)" @keydown.space.self.prevent="open(entry)">
          <EntryCard :entry="entry" :cover-space="Boolean(view.cover)" :without="view.groupBy" />
        </Card>
        <Button v-if="!readonly" variant="soft" color="neutral" class="knote-gallery-add" :prefix-icon="Plus" @click="create((entry) => { if (view.groupBy) moveToGroup(page, entry, view.groupBy, group.id); })">Nuevo</Button>
      </div>
    </section>
    <p v-if="!entries.length && readonly" class="knote-view-empty">No hay nada que mostrar.</p>
    <Button v-if="entries.length > limit" variant="soft" color="neutral" size="sm" class="knote-more" @click="limit += STEP">Mostrar más ({{ entries.length - limit }})</Button>
  </div>
</template>
