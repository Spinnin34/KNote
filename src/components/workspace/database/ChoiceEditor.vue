<script setup lang="ts" generic="T extends { id: string; name: string; color: Tone }">
import { nextTick, ref } from 'vue';
import { ArrowDown, ArrowUp, Plus, Trash2 } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import type { Tone } from '@/domain/workspace/types';
import TonePicker from './TonePicker.vue';

/** Names, colours and order of a list of choices, with room for what else each one has. */
const items = defineModel<T[]>({ required: true });
const props = defineProps<{ id: string; what: string; add: string; create: () => T }>();
const list = ref<HTMLElement | null>(null);
function change(index: number, value: Partial<T>): void { items.value = items.value.map((item, place) => place === index ? { ...item, ...value } : item); }
function move(index: number, step: number): void {
  const next = [...items.value];
  next.splice(index + step, 0, ...next.splice(index, 1));
  items.value = next;
}
function addOne(): void {
  items.value = [...items.value, props.create()];
  void nextTick(() => [...list.value?.querySelectorAll<HTMLInputElement>('.knote-choice-name[data-balsa-control], .knote-choice-name input') ?? []].at(-1)?.focus());
}
</script>

<template>
  <div class="knote-choice-editor">
    <ul ref="list">
      <li v-for="(item, index) in items" :key="item.id">
        <TonePicker :id="id + '-tone-' + index" :label="'Color de ' + (item.name || what)" :value="item.color" @change="change(index, { color: $event } as Partial<T>)" />
        <Input :id="id + '-name-' + index" :label="'Nombre de ' + what + ' ' + (index + 1)" :model-value="item.name" size="sm" maxlength="120" class="knote-choice-name" @update:model-value="change(index, { name: String($event) } as Partial<T>)" @keydown.enter.prevent="addOne" />
        <slot :item="item" :index="index" :change="(value: Partial<T>) => change(index, value)" />
        <span class="knote-choice-actions">
          <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="ArrowUp" :disabled="index === 0" :aria-label="'Subir ' + item.name" @click="move(index, -1)" />
          <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="ArrowDown" :disabled="index === items.length - 1" :aria-label="'Bajar ' + item.name" @click="move(index, 1)" />
          <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="Trash2" :aria-label="'Quitar ' + item.name" @click="items = items.filter((_, place) => place !== index)" />
        </span>
      </li>
    </ul>
    <Button variant="soft" color="neutral" size="sm" :prefix-icon="Plus" @click="addOne">{{ add }}</Button>
  </div>
</template>
