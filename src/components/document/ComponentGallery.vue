<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import Modal from '@/components/ui/Modal.vue';
import { COMPONENT_GROUPS, COMPONENTS, newComponent, type ComponentShape } from '@/domain/components/catalog';
import ComponentView from './ComponentView.vue';
import { iconOf } from './tools';

/** Every component as it will look, to choose with the eyes instead of by name. */
const props = defineProps<{ id: string }>();
const open = defineModel<boolean>({ default: false });
const emit = defineEmits<{ select: [type: string] }>();
const query = ref('');
const group = ref<ComponentShape['group'] | ''>('');
const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const shown = computed(() => COMPONENTS.filter((item) => (!group.value || item.group === group.value) && fold([item.name, item.description, ...item.keywords].join(' ')).includes(fold(query.value.trim()))));
const groups = [['', 'Todos'], ...Object.entries(COMPONENT_GROUPS)] as ['' | ComponentShape['group'], string][];
const samples = new Map(COMPONENTS.map((item) => [item.id, newComponent(item.id)]));
/** These show pictures of the web or a moving background: their icon says enough. */
const PLAIN = new Set(['video', 'gallery', 'beforeafter']);
watch(open, (value) => { if (value) { query.value = ''; group.value = ''; } });
function choose(type: string): void { open.value = false; emit('select', type); }
</script>

<template>
  <Modal :id="props.id" v-model="open" title="Componentes" description="Elige uno: se añade con un ejemplo que puedes cambiar." size="lg">
    <div class="knote-choose">
      <Input :id="`${id}-search`" v-model="query" label="Buscar un componente" placeholder="Examen, precios, mapa mental…" variant="surface" autocomplete="off" />
      <div role="group" aria-label="Clase de componente"><button v-for="[key, name] in groups" :key="key" type="button" :aria-pressed="group === key" @click="group = key">{{ name }}</button></div>
      <ul><li v-for="item in shown" :key="item.id"><button type="button" :aria-label="`${item.name}: ${item.description}`" @click="choose(item.id)">
        <span class="knote-choose-view" aria-hidden="true"><Icon v-if="PLAIN.has(item.id)" :icon="iconOf(item.icon)!" size="lg" /><span v-else inert class="knote-block-editor knote-cv"><ComponentView :id="`${id}-${item.id}`" :data="samples.get(item.id)!" readonly /></span></span>
        <b>{{ item.name }}</b><small>{{ item.description }}</small>
      </button></li></ul>
      <p v-if="!shown.length">No hay ningún componente así.</p>
    </div>
  </Modal>
</template>
