<script setup lang="ts">
import { computed, ref } from 'vue';
import { CircleCheck, CircleDashed } from '@lucide/vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Calendar from '@/components/ui/Calendar.vue';
import Icon from '@/components/ui/Icon.vue';
import Modal from '@/components/ui/Modal.vue';
import type { CalendarModelValue } from '@/components/ui/Calendar.vue';
import { pageProperties, propertyValue } from '@/domain/database/properties';
import { entryDateLabel } from '@/domain/workspace/entry-text';
import { entryTags } from '@/domain/workspace/normalizers';
import type { PageEntry, WorkspacePage } from '@/domain/workspace/types';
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

function dateKey(date: Date): string {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}
const selectedDate = ref<CalendarModelValue>(null);
const events = computed(() => [...props.page.entries].sort((left, right) => (left.due || '9999').localeCompare(right.due || '9999')));
const eventDates = computed(() => new Set(events.value.map((entry) => entry.due)));
const today = dateKey(new Date());
const dated = events.value.filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry.due ?? ''));
const nearest = dated.find((entry) => entry.due! >= today) ?? dated.at(-1);
const month = nearest ? new Date(nearest.due + 'T12:00:00') : new Date();
const visibleEvents = computed(() => {
  const date = selectedDate.value;
  return date instanceof Date ? events.value.filter((entry) => entry.due === dateKey(date)) : events.value;
});
</script>

<template>
  <div class="knote-public-entries">
    <PublicDatabase v-if="page.type === 'board' || page.type === 'database'" :page="page" :token="token" @open="open" />

    <div v-else-if="page.type === 'calendar'" class="knote-calendar-view">
      <Calendar
        id="public-calendar" v-model="selectedDate" label="Días con eventos" mode="single" locale="es-ES" :week-starts-on="1" :month="month"
        :disabled-dates="(date) => !eventDates.has(dateKey(date))" :marked-dates="(date) => eventDates.has(dateKey(date))"
      />
      <section class="knote-calendar-agenda">
        <div class="knote-agenda-heading">
          <h2>{{ selectedDate instanceof Date ? selectedDate.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Todos los eventos' }}</h2>
          <Button v-if="selectedDate" variant="soft" color="neutral" size="sm" @click="selectedDate = null">Ver todos</Button>
        </div>
        <ul class="knote-agenda-list">
          <li v-for="entry in visibleEvents" :key="entry.id" tabindex="0" role="button" :aria-label="'Abrir ' + entry.title" @click="open(entry)" @keydown.enter.prevent="open(entry)" @keydown.space.prevent="open(entry)">
            <span class="knote-agenda-dot" /><div><strong>{{ entry.title || 'Sin título' }}</strong><small>{{ entryDateLabel(entry) }}</small></div>
          </li>
          <li v-if="!events.length" class="knote-empty-row">Todavía no hay eventos.</li>
        </ul>
      </section>
    </div>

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
        <div v-if="detailHtml" class="knote-public-content" v-html="detailHtml" />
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
