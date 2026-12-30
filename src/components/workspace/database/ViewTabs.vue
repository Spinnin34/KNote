<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ChevronDown, ChevronLeft, ChevronRight } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import CommandMenu from '@/components/ui/CommandMenu.vue';
import Icon from '@/components/ui/Icon.vue';
import Popup from '@/components/ui/Popup.vue';
import Tabs from '@/components/ui/Tabs.vue';
import { VIEW_TYPE_LABELS } from '@/domain/database/views';
import type { DatabaseView } from '@/domain/workspace/types';
import { viewIcon } from './context';

/** The tabs of the views. With many, they scroll with arrows and there is a list with a search to jump to any of them. */
const props = defineProps<{ tabs: readonly DatabaseView[]; tucked: readonly DatabaseView[] }>();
const active = defineModel<string>({ required: true });
const emit = defineEmits<{ move: [id: string, target: string, after: boolean] }>();
const items = computed(() => props.tabs.map((item) => ({ id: item.id, label: item.name, icon: viewIcon(item) })));
const PREFIX = 'page-view-tabs-';
const root = ref<HTMLElement | null>(null);
const more = ref({ before: false, after: false });
const list = () => root.value?.querySelector<HTMLElement>('[data-balsa="tabs-list"]') ?? null;
const tabOf = (id: string) => document.getElementById(`${PREFIX}${id}-tab`);
function measure(): void {
  const strip = list();
  if (strip) more.value = { before: strip.scrollLeft > 2, after: strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 2 };
}
function reveal(): void {
  const strip = list();
  const tab = tabOf(active.value);
  if (!strip || !tab) return;
  // A little of the next one stays in sight, to see that there are more.
  const [left, right] = [tab.offsetLeft - 40, tab.offsetLeft + tab.offsetWidth + 40];
  if (left < strip.scrollLeft) strip.scrollLeft = left; else if (right > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = right - strip.clientWidth;
}
function scroll(by: number): void { const strip = list(); strip?.scrollBy({ left: by * strip.clientWidth * .7, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
function onWheel(event: WheelEvent): void {
  const strip = list();
  if (!strip || Math.abs(event.deltaX) > Math.abs(event.deltaY) || strip.scrollWidth <= strip.clientWidth) return;
  const former = strip.scrollLeft;
  strip.scrollLeft += event.deltaY;
  if (strip.scrollLeft !== former) event.preventDefault();
}
let observer: ResizeObserver | undefined;
function prepare(): void {
  for (const tab of root.value?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []) tab.draggable = props.tabs.length > 1;
  reveal();
  measure();
}
onMounted(() => {
  prepare();
  const strip = list();
  if (!strip) return;
  strip.addEventListener('scroll', measure, { passive: true });
  strip.addEventListener('wheel', onWheel, { passive: false });
  observer = new ResizeObserver(() => { reveal(); measure(); });
  observer.observe(strip);
});
onBeforeUnmount(() => observer?.disconnect());
watch([active, items], () => { void nextTick(prepare); });

const dragged = ref('');
const drop = ref<{ id: string; after: boolean; left: number } | null>(null);
const idOf = (event: Event) => (event.target as HTMLElement).closest('[role="tab"]')?.id.slice(PREFIX.length, -4) ?? '';
function onDragStart(event: DragEvent): void { dragged.value = idOf(event); event.dataTransfer?.setData('text/plain', items.value.find((item) => item.id === dragged.value)?.label ?? ''); }
function onDragOver(event: DragEvent): void {
  const id = idOf(event);
  const tab = tabOf(id);
  if (!dragged.value || !tab || !root.value) return;
  event.preventDefault();
  const box = tab.getBoundingClientRect();
  const after = event.clientX > box.left + box.width / 2;
  drop.value = { id, after, left: (after ? box.right : box.left) - root.value.getBoundingClientRect().left };
}
function onDrop(): void {
  if (drop.value && dragged.value && drop.value.id !== dragged.value) emit('move', dragged.value, drop.value.id, drop.value.after);
  dragged.value = '';
  drop.value = null;
}

const open = ref(false);
const query = ref('');
watch(open, () => { query.value = ''; });
const many = computed(() => props.tabs.length + props.tucked.length > 4 || more.value.before || more.value.after);
const command = (view: DatabaseView) => ({ id: view.id, label: view.name, icon: viewIcon(view), keywords: [VIEW_TYPE_LABELS[view.type]], ...(view.id === active.value ? { shortcut: 'Abierta' } : {}) });
const groups = computed(() => [{ id: 'tabs', label: 'Pestañas', items: props.tabs.map(command) }, ...(props.tucked.length ? [{ id: 'tucked', label: 'Sin pestaña', items: props.tucked.map(command) }] : [])]);
</script>

<template>
  <div ref="root" class="knote-view-tabs" :data-before="more.before || undefined" :data-after="more.after || undefined" @dragstart="onDragStart" @dragover="onDragOver" @drop.prevent="onDrop" @dragend="dragged = ''; drop = null">
    <Button v-if="more.before || more.after" variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="ChevronLeft" :disabled="!more.before" aria-label="Pestañas anteriores" @click="scroll(-1)" />
    <Tabs id="page-view-tabs" v-model="active" :items="items" label="Vistas de la página" type="underline" size="sm" :panel-surface="false" />
    <Button v-if="more.before || more.after" variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="ChevronRight" :disabled="!more.after" aria-label="Pestañas siguientes" @click="scroll(1)" />
    <Popup v-if="many" id="all-views" v-model="open" label="Todas las vistas" align="end" size="sm"><template #trigger><span>{{ tabs.length + tucked.length }}</span><Icon :icon="ChevronDown" size="xs" /></template>
      <CommandMenu id="all-views-list" :model-value="true" v-model:query="query" label="Buscar una vista" placeholder="Buscar una vista…" :groups="groups" size="sm" variant="surface" rounded="lg" panel class="knote-view-list" @select="active = $event.id; open = false"><template #empty>No hay ninguna vista así.</template></CommandMenu>
    </Popup>
    <i v-if="drop && drop.id !== dragged" class="knote-view-drop" :style="{ left: drop.left + 'px' }" aria-hidden="true" />
  </div>
</template>
