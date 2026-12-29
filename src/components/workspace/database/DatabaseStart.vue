<script setup lang="ts">
import { ref } from 'vue';
import { Blocks, LayoutTemplate } from '@lucide/vue';
import Icon from '@/components/ui/Icon.vue';
import { KIT_BASES, type Kit } from '@/domain/database/kit';
import { pageIconOptions } from '@/domain/workspace/page-icons';
import type { WorkspacePage } from '@/domain/workspace/types';
import KitBuilder from './KitBuilder.vue';

defineProps<{ page: WorkspacePage }>();
const emit = defineEmits<{ build: [kit: Kit] }>();
const iconOf = (id: string) => pageIconOptions.find((option) => option.id === id)?.icon ?? LayoutTemplate;
const bases = [...KIT_BASES.map((base) => ({ ...base, icon: iconOf(base.icon) })), { id: 'propia', name: 'A mi manera', description: 'Elige tú cada pieza', icon: Blocks, pieces: [] }];
const base = ref<typeof bases[number] | null>(null);
</script>

<template>
  <section class="knote-database-start" aria-labelledby="database-start-title">
    <h2 id="database-start-title">Monta la página con piezas</h2>
    <p>Parte de una base y pon o quita lo que quieras, o escribe directamente debajo.</p>
    <div class="knote-kit-bases"><button v-for="item in bases" :key="item.id" type="button" :aria-pressed="base?.id === item.id" @click="base = base?.id === item.id ? null : item"><Icon :icon="item.icon" size="md" /><strong>{{ item.name }}</strong><small>{{ item.description }}</small></button></div>
    <KitBuilder v-if="base" :key="base.id" :page="page" :start="base.pieces" @build="emit('build', $event)" />
  </section>
</template>
