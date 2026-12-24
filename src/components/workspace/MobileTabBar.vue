<script setup lang="ts">
import { House, Menu, Plus, Search } from '@lucide/vue';
import Icon from '@/components/ui/Icon.vue';

defineProps<{ home: boolean; menuOpen: boolean }>();
const emit = defineEmits<{ home: []; search: []; create: []; menu: [] }>();

/** Pulling the bar up brings the pages with it. */
let start: number | null = null;
function begin(event: TouchEvent): void { start = event.touches.length === 1 ? event.touches[0].clientY : null; }
function move(event: TouchEvent): void {
  if (start === null || start - event.touches[0].clientY < 28) return;
  start = null;
  emit('menu');
}
</script>

<template>
  <nav class="knote-tabbar" aria-label="Accesos rápidos" @touchstart.passive="begin" @touchmove.passive="move">
    <button type="button" :aria-current="home ? 'page' : undefined" @click="emit('home')"><Icon :icon="House" /><span>Inicio</span></button>
    <button type="button" aria-haspopup="dialog" @click="emit('search')"><Icon :icon="Search" /><span>Buscar</span></button>
    <button type="button" class="knote-tabbar-create" aria-haspopup="dialog" @click="emit('create')"><i><Icon :icon="Plus" /></i><span>Nueva</span></button>
    <button type="button" aria-haspopup="dialog" :aria-expanded="menuOpen" @click="emit('menu')"><Icon :icon="Menu" /><span>Páginas</span></button>
  </nav>
</template>
