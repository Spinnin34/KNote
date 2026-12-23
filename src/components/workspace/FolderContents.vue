<script setup lang="ts">
import { computed } from 'vue';
import { Plus } from '@lucide/vue';
import type { LucideIcon } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import { folderPreview } from '@/domain/workspace/folder-preview';
import type { WorkspacePage } from '@/domain/workspace/types';

const props = defineProps<{
  pages: readonly WorkspacePage[];
  allPages: readonly WorkspacePage[];
  icon: (page: WorkspacePage) => LucideIcon;
  iconColor: (page: WorkspacePage) => string;
  typeLabel: (page: WorkspacePage) => string;
  time: (timestamp: number) => string;
  banner: (page: WorkspacePage) => Record<string, string>;
  editable: boolean;
}>();
const emit = defineEmits<{ open: [id: string]; create: [] }>();

/** Folders come first, the way people look for them; everything else keeps the order of the sidebar. */
const cards = computed(() => [...props.pages]
  .sort((a, b) => Number(b.type === 'folder') - Number(a.type === 'folder'))
  .map((page) => ({ page, cover: props.banner(page), preview: folderPreview(page, props.allPages) })));
</script>

<template>
  <section class="knote-folder" aria-labelledby="knote-folder-title">
    <header class="knote-folder-bar">
      <h2 id="knote-folder-title">Contenido</h2>
      <span class="knote-folder-count">{{ pages.length }}</span>
      <Button v-if="editable" variant="soft" color="neutral" size="sm" :prefix-icon="Plus" @click="emit('create')">Nueva página</Button>
    </header>

    <ul v-if="cards.length" class="knote-folder-grid">
      <li v-for="{ page, cover, preview } in cards" :key="page.id">
        <a class="knote-folder-card" :href="'#' + page.id" :data-type="page.type" @click.prevent="emit('open', page.id)">
          <span v-if="cover.backgroundImage" class="knote-folder-preview is-cover" :style="cover" aria-hidden="true" />
          <span v-else class="knote-folder-preview" :data-kind="preview.kind" aria-hidden="true">
            <span v-if="preview.kind === 'text'" class="knote-folder-text">{{ preview.text }}</span>
            <template v-else-if="preview.kind === 'columns'">
              <span v-for="column in preview.columns" :key="column.status" class="knote-folder-column" :data-status="column.status">
                <i v-for="index in Math.min(column.count, 3)" :key="index" />
              </span>
            </template>
            <template v-else-if="preview.kind === 'rows'">
              <span v-for="(row, index) in preview.rows" :key="index" class="knote-folder-row" :data-done="row.done || undefined"><i /><span>{{ row.label }}</span></span>
            </template>
            <Icon v-else :icon="icon(page)" size="lg" class="knote-folder-ghost" />
          </span>
          <span class="knote-folder-info">
            <Icon :icon="icon(page)" size="sm" :style="{ color: iconColor(page) }" />
            <strong>{{ page.title || 'Sin título' }}</strong>
            <small>{{ preview.summary || typeLabel(page) }} · {{ time(page.updatedAt) }}</small>
          </span>
        </a>
      </li>
    </ul>

    <div v-else class="knote-folder-empty">
      <strong>Esta carpeta está vacía</strong>
      <p>{{ editable ? 'Crea aquí su primera página o arrastra una desde la barra lateral.' : 'Todavía no hay páginas dentro.' }}</p>
    </div>
  </section>
</template>
