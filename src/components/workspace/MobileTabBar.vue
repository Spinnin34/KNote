<script setup lang="ts">
import { House, Menu, Plus, Search } from '@lucide/vue';
import Icon from '@/components/ui/Icon.vue';

defineProps<{ home: boolean; menuOpen: boolean }>();
const emit = defineEmits<{ home: []; search: []; create: []; menu: [] }>();
</script>

<template>
  <nav class="knote-tabbar" aria-label="Accesos rápidos">
    <button type="button" :aria-current="home ? 'page' : undefined" @click="emit('home')"><Icon :icon="House" /><span>Inicio</span></button>
    <button type="button" aria-haspopup="dialog" @click="emit('search')"><Icon :icon="Search" /><span>Buscar</span></button>
    <button type="button" class="knote-tabbar-create" aria-haspopup="dialog" @click="emit('create')"><i><Icon :icon="Plus" /></i><span>Nueva</span></button>
    <button type="button" aria-haspopup="dialog" :aria-expanded="menuOpen" @click="emit('menu')"><Icon :icon="Menu" /><span>Páginas</span></button>
  </nav>
</template>
