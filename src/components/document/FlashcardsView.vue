<script setup lang="ts">
import { computed, ref } from 'vue';
import { Check, ChevronLeft, ChevronRight, Filter, RotateCw, Shuffle, Undo2 } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import type { ComponentData } from '@/domain/components/catalog';
import RichText from './RichText.vue';
import { tint } from './tools';

type Card = { front?: string; back?: string; known?: boolean };
const props = defineProps<{ data: ComponentData; readonly?: boolean }>();
const emit = defineEmits<{ change: [data: ComponentData] }>();
const all = computed(() => props.data.items as Card[]);
/** The order is only of whoever is studying: it is not written in the document. */
const order = ref<number[] | null>(null);
const onlyUnknown = ref(false);
const places = computed(() => {
  const list = order.value?.length === all.value.length ? order.value : all.value.map((_, place) => place);
  const unknown = list.filter((place) => !all.value[place].known);
  return onlyUnknown.value && unknown.length ? unknown : list;
});
const cards = computed(() => places.value.map((place) => all.value[place]));
function shuffle(): void {
  const next = all.value.map((_, place) => place);
  for (let place = next.length - 1; place > 0; place -= 1) { const other = Math.floor(Math.random() * (place + 1)); [next[place], next[other]] = [next[other], next[place]]; }
  order.value = next;
  at.value = 0;
  turned.value = false;
}
const at = ref(0);
const turned = ref(false);
const index = computed(() => Math.min(at.value, Math.max(0, cards.value.length - 1)));
const card = computed<Card | undefined>(() => cards.value[index.value]);
const known = computed(() => all.value.filter((item) => item.known).length);
function go(step: number): void {
  turned.value = false;
  at.value = (index.value + step + cards.value.length) % cards.value.length;
}
function mark(value: boolean): void {
  const position = places.value[index.value];
  const leaves = onlyUnknown.value && value;
  emit('change', { ...props.data, items: all.value.map((item, place) => place === position ? { ...item, known: value } : item) });
  if (leaves) turned.value = false;
  else if (value) go(1);
}
</script>

<template>
  <section class="knote-c-flash" :style="tint(data.color)" :aria-label="String(data.title || 'Tarjetas de estudio')">
    <header><strong class="knote-c-title">{{ data.title || 'Tarjetas de estudio' }}</strong><small>{{ known }} de {{ all.length }} aprendidas</small></header>
    <span v-if="all.length" class="knote-c-bar" :style="{ '--share': known / all.length * 100 + '%' }" />
    <template v-if="card">
      <button type="button" class="knote-c-card" :data-turned="turned || undefined" :aria-label="turned ? 'Volver a la pregunta' : 'Girar para ver la respuesta'" @click="turned = !turned" @keydown.left.prevent="go(-1)" @keydown.right.prevent="go(1)">
        <span :key="index + String(turned)"><small>{{ turned ? 'Respuesta' : 'Pregunta' }}</small><RichText block :text="turned ? card.back : card.front" /></span>
        <i aria-hidden="true"><Icon v-if="card.known" :icon="Check" size="xs" /><Icon v-else :icon="RotateCw" size="xs" /></i>
      </button>
      <footer>
        <Button variant="soft" color="neutral" size="sm" shape="rounded" :prefix-icon="ChevronLeft" aria-label="Anterior" @click="go(-1)" /><span>{{ index + 1 }} / {{ cards.length }}</span><Button variant="soft" color="neutral" size="sm" shape="rounded" :prefix-icon="ChevronRight" aria-label="Siguiente" @click="go(1)" />
        <Button v-if="!readonly" variant="soft" color="neutral" size="sm" :prefix-icon="card.known ? Undo2 : Check" @click="mark(!card.known)">{{ card.known ? 'Repasar otra vez' : 'Me la sé' }}</Button>
        <Button v-if="all.length > 2" variant="soft" color="neutral" size="sm" :prefix-icon="Shuffle" @click="shuffle">Barajar</Button>
        <Button v-if="onlyUnknown || (known && known < all.length)" variant="soft" color="neutral" size="sm" :aria-pressed="onlyUnknown" :prefix-icon="onlyUnknown ? Check : Filter" @click="onlyUnknown = !onlyUnknown; at = 0; turned = false">Solo las que no sé</Button>
      </footer>
    </template>
    <p v-else class="knote-c-empty">Todavía no hay tarjetas.</p>
  </section>
</template>
