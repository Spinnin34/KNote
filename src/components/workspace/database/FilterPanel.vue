<script setup lang="ts">
import { computed } from 'vue';
import { Plus, X } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import { findProperty, propertyChoices, type Property } from '@/domain/database/properties';
import { operatorLabel, operatorNeedsValue, operatorsFor } from '@/domain/database/views';
import { makeId } from '@/domain/workspace/ids';
import type { FilterOperator, FilterRule } from '@/domain/workspace/types';
import SegmentedChoice from '../SegmentedChoice.vue';
import Icon from '@/components/ui/Icon.vue';
import { PROPERTY_ICONS, useDatabase } from './context';

const { page, view, properties, setView } = useDatabase();
const options = computed(() => properties.value.map((property) => ({ value: property.id, label: property.name })));
const rules = computed(() => view.value.filters.map((rule) => ({ rule, property: findProperty(page.value, rule.property) })));
function firstValue(property: Property): string {
  return property.kind === 'choice' || property.kind === 'choices' ? propertyChoices(page.value, property)[0]?.id ?? '' : property.kind === 'checkbox' ? 'true' : '';
}
function fresh(property: Property, id = makeId()): FilterRule { return { id, property: property.id, operator: operatorsFor(property.kind)[0], value: firstValue(property) }; }
function add(): void {
  const used = new Set(view.value.filters.map((rule) => rule.property));
  const property = ['status', ...properties.value.map((item) => item.id)].map((id) => findProperty(page.value, id)!).find((item) => !used.has(item.id)) ?? properties.value[0];
  setView({ filters: [...view.value.filters, fresh(property)] });
}
function change(rule: FilterRule, value: Partial<FilterRule>): void { setView({ filters: view.value.filters.map((item) => item.id === rule.id ? { ...item, ...value } : item) }); }
function setProperty(rule: FilterRule, id: string): void {
  const property = findProperty(page.value, id);
  if (property) setView({ filters: view.value.filters.map((item) => item.id === rule.id ? fresh(property, rule.id) : item) });
}
function valueOptions(property: Property) {
  return property.kind === 'checkbox' ? [{ value: 'true', label: 'marcada' }, { value: 'false', label: 'sin marcar' }] : propertyChoices(page.value, property).map((choice) => ({ value: choice.id, label: choice.name }));
}
</script>

<template>
  <div class="knote-panel">
    <SegmentedChoice v-if="rules.length > 1" label="Cómo se combinan" :options="[{ id: 'all', label: 'Se cumplen todos' }, { id: 'any', label: 'Se cumple alguno' }]" :value="view.match" @change="setView({ match: $event })" />
    <template v-if="!rules.length">
      <h3>Filtrar por</h3>
      <div class="knote-choice-list"><button v-for="property in properties" :key="property.id" type="button" @click="setView({ filters: [fresh(property)] })"><Icon :icon="PROPERTY_ICONS[property.type]" size="sm" /><span>{{ property.name }}</span></button></div>
    </template>
    <ul v-else>
      <li v-for="({ rule, property }, index) in rules" :key="rule.id" class="knote-rule">
        <Select :id="'filter-property-' + index" label="Propiedad" :options="options" :model-value="rule.property" size="sm" @update:model-value="setProperty(rule, String($event))" />
        <template v-if="property">
          <Select :id="'filter-operator-' + index" label="Condición" :options="operatorsFor(property.kind).map((value) => ({ value, label: operatorLabel(value, property.kind) }))" :model-value="rule.operator" size="sm" @update:model-value="change(rule, { operator: $event as FilterOperator })" />
          <template v-if="operatorNeedsValue(rule.operator)">
            <Select v-if="['choice', 'choices', 'checkbox'].includes(property.kind)" :id="'filter-value-' + index" label="Valor" :options="valueOptions(property)" :model-value="rule.value" placeholder="Elige" size="sm" @update:model-value="change(rule, { value: String($event) })" />
            <Input v-else :id="'filter-value-' + index" label="Valor" :type="property.kind === 'date' ? 'date' : 'text'" :inputmode="property.kind === 'number' ? 'decimal' : undefined" placeholder="Valor" :model-value="rule.value ?? ''" size="sm" @update:model-value="change(rule, { value: String($event ?? '') })" />
          </template>
        </template>
        <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="X" aria-label="Quitar filtro" @click="setView({ filters: view.filters.filter((item) => item.id !== rule.id) })" />
      </li>
    </ul>
    <Button v-if="rules.length" variant="soft" color="neutral" size="sm" :prefix-icon="Plus" @click="add">Añadir filtro</Button>
  </div>
</template>
