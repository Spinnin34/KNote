<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronLeft, ChevronRight, Plus } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import { findProperty, propertyValue, setPropertyValue } from '@/domain/database/properties';
import { entryTone } from '@/domain/database/views';
import { announce } from '@/lib/accessibility';
import type { PageEntry } from '@/domain/workspace/types';
import { countLabel, dayText, entryDay, useDatabase } from './context';

const { page, view, entries, readonly, open, create, touch } = useDatabase();
const property = computed(() => findProperty(page.value, view.value.dateBy) ?? findProperty(page.value, 'due')!);
const editable = computed(() => !readonly && property.value.type !== 'formula');
const byDay = computed(() => {
  const days = new Map<string, PageEntry[]>();
  for (const entry of entries.value) {
    const date = entryDay(entry, property.value.id, propertyValue(page.value, entry, property.value));
    const key = date ? dayText(date) : '';
    days.set(key, [...days.get(key) ?? [], entry]);
  }
  return days;
});
const now = new Date();
const today = dayText(now);
// The month with something to see: this one, or the nearest that has entries.
const keys = [...byDay.value.keys()].filter(Boolean).sort();
const first = keys.some((key) => key.startsWith(today.slice(0, 7))) || !keys.length ? now : new Date((keys.find((key) => key > today) ?? keys.at(-1)) + 'T12:00:00');
const month = ref(new Date(first.getFullYear(), first.getMonth(), 1, 12));
const selected = ref(dayText(first));
const title = computed(() => month.value.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }));
const WEEKDAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const days = computed(() => {
  const start = new Date(month.value);
  start.setDate(1 - (start.getDay() + 6) % 7);
  const last = new Date(month.value.getFullYear(), month.value.getMonth() + 1, 0, 12);
  const weeks = Math.ceil((last.getDate() + (month.value.getDay() + 6) % 7) / 7);
  return Array.from({ length: weeks * 7 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const key = dayText(date);
    return { key, number: date.getDate(), outside: date.getMonth() !== month.value.getMonth(), entries: byDay.value.get(key) ?? [], label: date.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }) };
  });
});
const undated = computed(() => byDay.value.get('') ?? []);
const agenda = computed(() => byDay.value.get(selected.value) ?? []);
const selectedLabel = computed(() => new Date(selected.value + 'T12:00:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }));
function step(by: number): void { month.value = new Date(month.value.getFullYear(), month.value.getMonth() + by, 1, 12); }
function goToday(): void { month.value = new Date(now.getFullYear(), now.getMonth(), 1, 12); selected.value = today; }

const dragged = ref<string | null>(null);
const over = ref('');
function setDay(entry: PageEntry | undefined, day: string): void {
  if (!entry || !editable.value || !setPropertyValue(page.value, entry, property.value, day)) return;
  touch();
  announce(day ? `${entry.title} pasa al ${new Date(day + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}` : `${entry.title} se queda sin fecha`);
}
function drop(day: string): void {
  setDay(entries.value.find((entry) => entry.id === dragged.value), day);
  dragged.value = null;
  over.value = '';
}
/** Alt and the arrows move an entry one day or one week. */
function moveKey(event: KeyboardEvent, entry: PageEntry): void {
  const shift = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
  const day = entryDay(entry, property.value.id, propertyValue(page.value, entry, property.value));
  if (!event.altKey || !shift || !day) return;
  event.preventDefault();
  day.setDate(day.getDate() + shift);
  setDay(entry, dayText(day));
}
const createOn = (day: string) => create((entry) => { setPropertyValue(page.value, entry, property.value, day); });
</script>

<template>
  <div class="knote-month">
    <header>
      <h2 aria-live="polite">{{ title }}</h2>
      <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="ChevronLeft" aria-label="Mes anterior" @click="step(-1)" />
      <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button knote-month-today" @click="goToday">Hoy</Button>
      <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="ChevronRight" aria-label="Mes siguiente" @click="step(1)" />
    </header>
    <div class="knote-month-grid">
      <span v-for="day in WEEKDAYS" :key="day" class="knote-month-weekday" :aria-label="day">{{ day.slice(0, 3) }}</span>
      <section v-for="day in days" :key="day.key" class="knote-month-day" :data-outside="day.outside || undefined" :data-today="day.key === today || undefined" :data-selected="day.key === selected || undefined" :data-over="over === day.key || undefined" :aria-label="day.label"
        @dragover="dragged && ($event.preventDefault(), over = day.key)" @drop.prevent="drop(day.key)">
        <button type="button" class="knote-month-number" :aria-label="day.label + ', ' + countLabel(day.entries.length)" :aria-pressed="day.key === selected" @click="selected = day.key"><span>{{ day.number }}</span><i v-if="day.entries.length" aria-hidden="true">{{ day.entries.length }}</i></button>
        <Button v-if="editable" variant="soft" color="neutral" size="sm" class="knote-month-add" :prefix-icon="Plus" :aria-label="'Añadir el ' + day.label" @click="createOn(day.key)" />
        <div>
          <button v-for="entry in day.entries.slice(0, 4)" :key="entry.id" type="button" :data-entry-id="entry.id" class="knote-month-entry" :data-tone="entryTone(page, entry, view.colorBy ?? 'status')" :data-done="entry.status === 'Hecho' || undefined" :draggable="editable" :title="entry.title"
            @click="open(entry)" @keydown="moveKey($event, entry)" @dragstart="dragged = entry.id; $event.dataTransfer?.setData('text/plain', entry.id)" @dragend="dragged = null; over = ''"><span>{{ entry.title || 'Sin título' }}</span></button>
          <button v-if="day.entries.length > 4" type="button" class="knote-month-more" @click="selected = day.key">+{{ day.entries.length - 4 }} más</button>
        </div>
      </section>
    </div>
    <section class="knote-month-agenda" :data-always="agenda.length > 4 || undefined">
      <h3>{{ selectedLabel }}</h3>
      <button v-for="entry in agenda" :key="entry.id" type="button" :data-entry-id="entry.id" class="knote-month-entry" :data-tone="entryTone(page, entry, view.colorBy ?? 'status')" @click="open(entry)"><span>{{ entry.title || 'Sin título' }}</span></button>
      <p v-if="!agenda.length">Nada este día.</p>
      <Button v-if="editable" variant="soft" color="neutral" size="sm" :prefix-icon="Plus" @click="createOn(selected)">Añadir</Button>
    </section>
    <section v-if="undated.length" class="knote-month-undated" @dragover="dragged && $event.preventDefault()" @drop.prevent="drop('')">
      <h3>Sin {{ property.name.toLocaleLowerCase('es') }} · {{ undated.length }}</h3>
      <div>
        <button v-for="entry in undated.slice(0, 40)" :key="entry.id" type="button" :data-entry-id="entry.id" class="knote-month-entry" :data-tone="entryTone(page, entry, view.colorBy ?? 'status')" :draggable="editable" @click="open(entry)" @dragstart="dragged = entry.id; $event.dataTransfer?.setData('text/plain', entry.id)" @dragend="dragged = null; over = ''"><span>{{ entry.title || 'Sin título' }}</span></button>
        <small v-if="undated.length > 40">y {{ undated.length - 40 }} más</small>
      </div>
    </section>
  </div>
</template>
