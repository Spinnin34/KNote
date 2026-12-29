<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { LayoutTemplate } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import { applyKit, KIT_PIECES, kitProblem, splitNames, type Kit, type KitPiece, type KitPieceId } from '@/domain/database/kit';
import { pageProperties } from '@/domain/database/properties';
import { unseenProperties } from '@/domain/database/views';
import { makeId } from '@/domain/workspace/ids';
import { pageIconOptions } from '@/domain/workspace/page-icons';
import type { DatabaseViewType, WorkspacePage } from '@/domain/workspace/types';
import { PROPERTY_ICONS, viewIcon } from './context';

/** Choose the parts, name their choices, and see at once what comes out. */
const props = defineProps<{ page: WorkspacePage; /** Pieces to start with. */ start?: readonly KitPieceId[]; /** The page already has something: only what it lacks is offered. */ adding?: boolean }>();
const emit = defineEmits<{ build: [kit: Kit] }>();
const chosen = ref<KitPieceId[]>([...props.start ?? []]);
const names = reactive<Partial<Record<KitPieceId, string>>>({});
const item = ref('');
const without = ref<DatabaseViewType[]>([]);
const iconOf = (id: string) => pageIconOptions.find((option) => option.id === id)?.icon ?? LayoutTemplate;

const trial = (kit: Kit) => {
  const page = JSON.parse(JSON.stringify({ ...props.page, entries: props.adding ? [{ id: '-', title: '', content: '', tags: [], subtasks: [] }] : [] })) as WorkspacePage;
  const known = new Set(page.fields?.map((field) => field.id));
  const unseen = props.adding ? unseenProperties(page) : [];
  const views = applyKit(page, kit, makeId);
  const now = unseenProperties(page);
  const shown = pageProperties(page).filter((property) => unseen.includes(property.id) && !now.includes(property.id));
  return { views, fields: [...shown.map(({ name, type }) => ({ name, type })), ...(page.fields ?? []).filter((field) => !known.has(field.id)).map(({ name, type }) => ({ name, type }))] };
};
const pieces = computed(() => props.adding ? KIT_PIECES.filter((piece) => { const { fields, views } = trial({ pieces: [piece.id] }); return fields.length || views.length; }) : KIT_PIECES);
const textOf = (piece: KitPiece) => names[piece.id] ?? piece.asks!.start;
const asking = computed(() => pieces.value.filter((piece) => piece.asks && chosen.value.includes(piece.id)));
const kit = computed((): Kit => ({
  pieces: KIT_PIECES.map((piece) => piece.id).filter((id) => chosen.value.includes(id)), without: without.value,
  ...(item.value.trim() ? { item: item.value } : {}), choices: Object.fromEntries(asking.value.map((piece) => [piece.id, splitNames(textOf(piece))])),
}));
const problem = computed(() => kitProblem(kit.value));
const whole = computed(() => trial({ ...kit.value, without: [] }).views);
const result = computed(() => trial(kit.value));
function toggleView(type: DatabaseViewType): void { without.value = without.value.includes(type) ? without.value.filter((one) => one !== type) : [...without.value, type]; }
</script>

<template>
  <form class="knote-kit" @submit.prevent="problem || emit('build', kit)">
    <fieldset class="knote-kit-pieces"><legend>Piezas</legend>
      <label v-for="piece in pieces" :key="piece.id" :title="piece.description"><input v-model="chosen" type="checkbox" :value="piece.id" /><Icon :icon="iconOf(piece.icon)" size="sm" /><span>{{ piece.name }}<small>{{ piece.description }}</small></span></label>
      <p v-if="!pieces.length">Esta página ya tiene todas las piezas.</p>
    </fieldset>
    <div v-if="asking.length || !adding" class="knote-kit-names">
      <Input v-for="piece in asking" :id="'kit-' + piece.id" :key="piece.id" :label="piece.asks!.label" :hint="piece.asks!.hint" size="sm" :placeholder="piece.asks!.start || 'Ejemplo: Casa, Trabajo, Ocio'" :model-value="textOf(piece)" maxlength="600" @update:model-value="names[piece.id] = String($event)" />
      <Input v-if="!adding" id="kit-item" v-model="item" label="Cada elemento se llama" hint="Opcional. Es el título de la primera columna." placeholder="Ejemplo: Producto" size="sm" maxlength="120" />
    </div>
    <section v-if="chosen.length" class="knote-kit-result" aria-label="Lo que se va a crear" aria-live="polite">
      <div v-if="whole.length"><h3>Vistas</h3><ul><li v-for="view in whole" :key="view.name"><button type="button" :aria-pressed="!without.includes(view.type)" :title="without.includes(view.type) ? 'Añadir' : 'Quitar'" @click="toggleView(view.type)"><Icon :icon="viewIcon(view)" size="xs" />{{ view.name }}</button></li></ul></div>
      <div v-if="result.fields.length"><h3>Propiedades</h3><ul><li v-for="field in result.fields" :key="field.name"><span><Icon :icon="PROPERTY_ICONS[field.type]" size="xs" />{{ field.name }}</span></li></ul></div>
    </section>
    <footer><p role="status">{{ chosen.length && problem ? problem : 'Todo se puede cambiar después.' }}</p><Button type="submit" :disabled="Boolean(problem)">{{ adding ? 'Añadir a la página' : 'Crear' }}</Button></footer>
  </form>
</template>
