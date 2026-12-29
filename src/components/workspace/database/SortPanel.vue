<script setup lang="ts">
import { computed } from 'vue';
import { ArrowDown, ArrowUp, Plus, X } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Select from '@/components/ui/Select.vue';
import { findProperty } from '@/domain/database/properties';
import type { SortRule } from '@/domain/workspace/types';
import Icon from '@/components/ui/Icon.vue';
import { PROPERTY_ICONS, useDatabase, visibleFirst } from './context';

const { page, view, properties, visible, setView } = useDatabase();
const sortable = computed(() => visibleFirst(properties.value, visible.value).filter((property) => property.type !== 'image'));
const free = computed(() => sortable.value.filter((property) => !view.value.sorts.some((rule) => rule.property === property.id)));
/** What each direction means for that kind of value. */
function directionLabel({ property, direction }: SortRule): string {
  const kind = findProperty(page.value, property)?.kind;
  const [up, down] = property === 'status' || kind === 'choice' || kind === 'choices' ? ['En su orden', 'Al revés'] : kind === 'text' ? ['De la A a la Z', 'De la Z a la A'] : kind === 'date' ? ['Antes primero', 'Después primero'] : kind === 'checkbox' ? ['Sin marcar antes', 'Marcadas antes'] : ['De menos a más', 'De más a menos'];
  return direction === 'desc' ? down : up;
}
function change(index: number, value: Partial<SortRule>): void { setView({ sorts: view.value.sorts.map((rule, place) => place === index ? { ...rule, ...value } : rule) }); }
</script>

<template>
  <div class="knote-panel">
    <template v-if="!view.sorts.length">
      <h3>Ordenar por</h3>
      <div class="knote-choice-list"><button v-for="property in sortable" :key="property.id" type="button" @click="setView({ sorts: [{ property: property.id, direction: 'asc' }] })"><Icon :icon="PROPERTY_ICONS[property.type]" size="sm" /><span>{{ property.name }}</span></button></div>
    </template>
    <ul v-else>
      <li v-for="(rule, index) in view.sorts" :key="rule.property" class="knote-rule">
        <Select :id="'sort-property-' + index" :label="index ? 'Y después por' : 'Ordenar por'" :options="sortable.map((property) => ({ value: property.id, label: property.name, disabled: property.id !== rule.property && !free.includes(property) }))" :model-value="rule.property" size="sm" @update:model-value="change(index, { property: String($event) })" />
        <Button variant="soft" color="neutral" size="sm" class="knote-rule-direction" :prefix-icon="rule.direction === 'desc' ? ArrowDown : ArrowUp" @click="change(index, { direction: rule.direction === 'desc' ? 'asc' : 'desc' })">{{ directionLabel(rule) }}</Button>
        <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="X" aria-label="Quitar orden" @click="setView({ sorts: view.sorts.filter((_, place) => place !== index) })" />
      </li>
    </ul>
    <Button v-if="view.sorts.length && free.length && view.sorts.length < 5" variant="soft" color="neutral" size="sm" :prefix-icon="Plus" @click="setView({ sorts: [...view.sorts, { property: free[0].id, direction: 'asc' }] })">Añadir orden</Button>
  </div>
</template>
