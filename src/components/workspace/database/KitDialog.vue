<script setup lang="ts">
import Modal from '@/components/ui/Modal.vue';
import type { Kit } from '@/domain/database/kit';
import type { WorkspacePage } from '@/domain/workspace/types';
import KitBuilder from './KitBuilder.vue';

const open = defineModel<boolean>({ required: true });
defineProps<{ page: WorkspacePage }>();
const emit = defineEmits<{ build: [kit: Kit] }>();
</script>

<template>
  <Modal id="database-kit-dialog" v-model="open" title="Añadir piezas" description="Cada una trae sus propiedades y las vistas que le van bien. Lo que ya tienes no cambia." size="lg" close-label="Cerrar">
    <KitBuilder v-if="open" adding :page="page" @build="emit('build', $event); open = false" />
  </Modal>
</template>
