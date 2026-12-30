<script setup lang="ts">
import { computed, ref } from 'vue';
import { CircleCheck, CircleDashed } from '@lucide/vue';
import Badge from '@/components/ui/Badge.vue';
import Icon from '@/components/ui/Icon.vue';
import Modal from '@/components/ui/Modal.vue';
import { pageProperties, propertyValue } from '@/domain/database/properties';
import { entryTags } from '@/domain/workspace/normalizers';
import type { PageEntry, WorkspacePage } from '@/domain/workspace/types';
import PublicContent from '@/components/document/PublicContent.vue';
import { renderPublicContent } from '@/lib/public-content';
import PropertyValue from './database/PropertyValue.vue';
import PublicDatabase from './database/PublicDatabase.vue';

const props = defineProps<{ page: WorkspacePage; token: string }>();

const details = computed(() => detail.value ? pageProperties(props.page).filter((property) => {
  if (property.id === 'title' || property.id === 'content' || (property.id === 'status' && !hasStatus.value)) return false;
  const value = propertyValue(props.page, detail.value!, property);
  return property.field ? value !== null : Array.isArray(value) ? value.length > 0 : value !== null;
}) : []);

const path = ref<PageEntry[]>([]);
const detailOpen = ref(false);
const detail = computed(() => path.value.at(-1));
const detailHtml = computed(() => detail.value?.content ? renderPublicContent(detail.value.content, props.token) : '');
const hasStatus = computed(() => props.page.type === 'board' || props.page.type === 'database' || path.value.length > 1);
function open(entry: PageEntry): void {
  path.value = [entry];
  detailOpen.value = true;
}
</script>

<template>
  <div class="knote-public-entries">
    <PublicDatabase v-if="page.type === 'board' || page.type === 'database'" :page="page" :token="token" @open="open" />

    <template v-else>
      <p class="knote-public-progress">{{ page.entries.filter((entry) => entry.done).length }} de {{ page.entries.length }} completados</p>
      <ul class="knote-public-tasks">
        <li v-for="entry in page.entries" :key="entry.id" :data-done="entry.done">
          <Icon :icon="entry.done ? CircleCheck : CircleDashed" size="sm" :aria-label="entry.done ? 'Completado' : 'Pendiente'" role="img" />
          <Button variant="soft" color="neutral" size="sm" class="knote-public-entry-link" @click="open(entry)">{{ entry.title || 'Sin título' }}</Button>
          <Badge v-for="tag in entryTags(entry)" :key="tag" variant="outline" color="secondary" size="sm">{{ tag }}</Badge>
        </li>
        <li v-if="!page.entries.length" class="knote-empty-row">Esta lista está vacía.</li>
      </ul>
    </template>

    <Modal id="public-entry" v-model="detailOpen" :title="detail?.title || 'Sin título'" size="lg">
      <template v-if="detail">
        <Button v-if="path.length > 1" variant="soft" color="neutral" size="sm" @click="path = path.slice(0, -1)">Volver a {{ path.at(-2)?.title || 'Sin título' }}</Button>
        <dl class="knote-public-properties">
          <template v-if="page.type === 'tasks' && !hasStatus"><dt>Estado</dt><dd>{{ detail.done ? 'Completado' : 'Pendiente' }}</dd></template>
          <template v-for="property in details" :key="property.id"><dt>{{ property.name }}</dt><dd><PropertyValue :page="page" :entry="detail" :property="property" :token="token" /></dd></template>
        </dl>
        <PublicContent v-if="detailHtml" :key="detail?.id" :html="detailHtml" :token="token" />
        <section v-if="detail.subtasks?.length" class="knote-public-subtasks">
          <h3>Subtareas</h3>
          <ul class="knote-public-tasks">
            <li v-for="subtask in detail.subtasks" :key="subtask.id" :data-done="subtask.done">
              <Icon :icon="subtask.done ? CircleCheck : CircleDashed" size="sm" :aria-label="subtask.done ? 'Completada' : 'Pendiente'" role="img" />
              <Button variant="soft" color="neutral" size="sm" class="knote-public-entry-link" @click="path = [...path, subtask]">{{ subtask.title || 'Sin título' }}</Button>
            </li>
          </ul>
        </section>
      </template>
    </Modal>
  </div>
</template>
