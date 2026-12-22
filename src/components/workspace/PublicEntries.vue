<script setup lang="ts">
import { computed, ref } from 'vue';
import { CircleCheck, CircleDashed } from '@lucide/vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Calendar from '@/components/ui/Calendar.vue';
import Card from '@/components/ui/Card.vue';
import Icon from '@/components/ui/Icon.vue';
import Modal from '@/components/ui/Modal.vue';
import Table from '@/components/ui/Table.vue';
import type { CalendarModelValue } from '@/components/ui/Calendar.vue';
import { BOARD_STATUSES } from '@/domain/workspace/constants';
import { entryDateLabel, entryDescription } from '@/domain/workspace/entry-text';
import { entryTags } from '@/domain/workspace/normalizers';
import type { DatabaseField, PageEntry, WorkspacePage } from '@/domain/workspace/types';
import { renderPublicContent } from '@/lib/public-content';

const props = defineProps<{ page: WorkspacePage; token: string }>();

const rows = computed(() => {
  const result: { entry: PageEntry; depth: number }[] = [];
  const visit = (entries: readonly PageEntry[], depth: number) => entries.forEach((entry) => {
    result.push({ entry, depth });
    visit(entry.subtasks ?? [], depth + 1);
  });
  visit(props.page.entries, 0);
  return result;
});
const fields = computed(() => props.page.fields ?? []);
function fieldValue(entry: PageEntry, field: DatabaseField): string {
  const value = entry.fields?.[field.id];
  if (field.type === 'checkbox') return value ? 'Sí' : 'No';
  return value === undefined || value === '' ? '—' : String(value);
}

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
    <div v-if="page.type === 'board'" class="knote-board" aria-label="Tablero por estado">
      <section v-for="status in BOARD_STATUSES" :key="status" class="knote-board-column" :data-status="status">
        <div class="knote-board-column-title">
          <span class="knote-property-value" :data-value="status" aria-hidden="true" />
          <h2>{{ status }}</h2>
          <Badge variant="outline" color="secondary" size="sm">{{ page.entries.filter((entry) => entry.status === status).length }}</Badge>
        </div>
        <div class="knote-board-cards">
          <Card
            v-for="entry in page.entries.filter((item) => item.status === status)" :key="entry.id" variant="glass" padding="sm" class="knote-board-card"
            role="button" tabindex="0" :aria-label="'Abrir ' + entry.title"
            @click="open(entry)" @keydown.enter.prevent="open(entry)" @keydown.space.prevent="open(entry)"
          >
            <h3>{{ entry.title || 'Sin título' }}</h3>
            <p v-if="entryDescription(entry)" class="knote-board-card-content">{{ entryDescription(entry) }}</p>
            <div v-if="entryTags(entry).length || entry.due" class="knote-board-card-meta">
              <div class="knote-board-card-tags"><Badge v-for="tag in entryTags(entry)" :key="tag" variant="soft" color="secondary" size="sm">{{ tag }}</Badge></div>
              <span v-if="entry.due" class="knote-board-card-date">{{ entryDateLabel(entry) }}</span>
            </div>
            <div v-if="entry.priority" class="knote-entry-priority" :data-priority="entry.priority"><span class="knote-priority-dot" />{{ entry.priority }} prioridad</div>
          </Card>
        </div>
      </section>
    </div>

    <Table
      v-else-if="page.type === 'database'" class="knote-public-database" :caption="'Elementos de ' + page.title" variant="surface" :hover="false"
      :empty="!rows.length" empty-text="La tabla todavía no tiene tareas." :column-count="5 + fields.length"
    >
      <template #header>
        <tr>
          <th scope="col">Nombre</th><th scope="col">Estado</th><th scope="col">Prioridad</th><th scope="col">Fecha</th><th scope="col">Etiquetas</th>
          <th v-for="field in fields" :key="field.id" scope="col">{{ field.name }}</th>
        </tr>
      </template>
      <tr v-for="{ entry, depth } in rows" :key="entry.id">
        <th scope="row" :style="{ paddingInlineStart: .5 + Math.min(depth, 4) * 1.25 + 'rem' }">
          <Button variant="soft" color="neutral" size="sm" class="knote-public-entry-link" @click="open(entry)">{{ entry.title || 'Sin título' }}</Button>
        </th>
        <td><span class="knote-property-value" :data-value="entry.status">{{ entry.status }}</span></td>
        <td>{{ entry.priority || '—' }}</td>
        <td>{{ entry.due ? entryDateLabel(entry) : '—' }}</td>
        <td><span class="knote-board-card-tags"><Badge v-for="tag in entryTags(entry)" :key="tag" variant="soft" color="secondary" size="sm">{{ tag }}</Badge></span></td>
        <td v-for="field in fields" :key="field.id">{{ fieldValue(entry, field) }}</td>
      </tr>
    </Table>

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
          <template v-if="hasStatus"><dt>Estado</dt><dd>{{ detail.status }}</dd></template>
          <template v-else-if="page.type === 'tasks'"><dt>Estado</dt><dd>{{ detail.done ? 'Completado' : 'Pendiente' }}</dd></template>
          <template v-if="detail.priority"><dt>Prioridad</dt><dd>{{ detail.priority }}</dd></template>
          <template v-if="detail.due"><dt>Fecha</dt><dd>{{ entryDateLabel(detail) }}</dd></template>
          <template v-if="entryTags(detail).length"><dt>Etiquetas</dt><dd>{{ entryTags(detail).join(', ') }}</dd></template>
          <template v-for="field in fields" :key="field.id"><dt>{{ field.name }}</dt><dd>{{ fieldValue(detail, field) }}</dd></template>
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
