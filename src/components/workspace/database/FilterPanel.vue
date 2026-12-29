<script setup lang="ts">
import { computed } from 'vue';
import { Plus, X } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import { findProperty, pageStages, propertyChoices, type Property } from '@/domain/database/properties';
import { newFilter, operatorLabel, operatorNeedsValue, operatorsFor, ruleValues, withValues } from '@/domain/database/views';
import { makeId } from '@/domain/workspace/ids';
import type { FilterOperator, FilterRule } from '@/domain/workspace/types';
import SegmentedChoice from '../SegmentedChoice.vue';
import Icon from '@/components/ui/Icon.vue';
import ChoiceChip from './ChoiceChip.vue';
import { PROPERTY_ICONS, useDatabase, visibleFirst } from './context';

const { page, view, properties, visible, setView } = useDatabase();
const ordered = computed(() => visibleFirst(properties.value, visible.value));
const options = computed(() => ordered.value.map((property) => ({ value: property.id, label: property.name })));
const rules = computed(() => view.value.filters.map((rule) => ({ rule, property: findProperty(page.value, rule.property) })));
const isChoice = (property: Property) => property.kind === 'choice' || property.kind === 'choices';
const fresh = (property: Property, id = makeId()) => newFilter(page.value, property, id);
function add(): void {
  const used = new Set(view.value.filters.map((rule) => rule.property));
  const left = ordered.value.filter((item) => !used.has(item.id));
  const property = left.find(isChoice) ?? left[0] ?? ordered.value[0];
  setView({ filters: [...view.value.filters, fresh(property)] });
}
function change(rule: FilterRule, value: Partial<FilterRule>): void { setView({ filters: view.value.filters.map((item) => item.id === rule.id ? { ...item, ...value } : item) }); }
function setProperty(rule: FilterRule, id: string): void {
  const property = findProperty(page.value, id);
  if (property) setView({ filters: view.value.filters.map((item) => item.id === rule.id ? fresh(property, rule.id) : item) });
}
const BOX_OPTIONS = [{ value: 'true', label: 'marcada' }, { value: 'false', label: 'sin marcar' }];
/** What it means may be saved instead of the column, as «Hecho» in a board with columns of its own. */
function chosenOf(rule: FilterRule, property: Property): string[] {
  const known = ruleValues(rule);
  return property.type === 'status' ? known.flatMap((id) => { const stages = pageStages(page.value); return stages.some((stage) => stage.id === id) ? [id] : stages.filter((stage) => stage.status === id).map((stage) => stage.id); }) : known;
}
function toggleValue(rule: FilterRule, property: Property, id: string): void {
  const now = chosenOf(rule, property);
  const next = withValues(rule, now.includes(id) ? now.filter((item) => item !== id) : [...now, id]);
  setView({ filters: view.value.filters.map((item) => item.id === rule.id ? next : item) });
}
</script>

<template>
  <div class="knote-panel">
    <SegmentedChoice v-if="rules.length > 1" label="Cómo se combinan" :options="[{ id: 'all', label: 'Cumple todos' }, { id: 'any', label: 'Cumple alguno' }]" :value="view.match" @change="setView({ match: $event })" />
    <template v-if="!rules.length">
      <h3>Filtrar por</h3>
      <div class="knote-choice-list"><button v-for="property in ordered" :key="property.id" type="button" @click="setView({ filters: [fresh(property)] })"><Icon :icon="PROPERTY_ICONS[property.type]" size="sm" /><span>{{ property.name }}</span></button></div>
    </template>
    <ul v-else>
      <li v-for="({ rule, property }, index) in rules" :key="rule.id" class="knote-rule">
        <Select :id="'filter-property-' + index" label="Propiedad" :options="options" :model-value="rule.property" size="sm" @update:model-value="setProperty(rule, String($event))" />
        <template v-if="property">
          <Select :id="'filter-operator-' + index" label="Condición" :options="operatorsFor(property.kind).map((value) => ({ value, label: operatorLabel(value, property.kind) }))" :model-value="rule.operator" size="sm" @update:model-value="change(rule, { operator: $event as FilterOperator })" />
          <template v-if="operatorNeedsValue(rule.operator)">
            <div v-if="isChoice(property)" class="knote-rule-choices" role="group" :aria-label="'Valores de ' + property.name">
              <button v-for="choice in propertyChoices(page, property)" :key="choice.id" type="button" :aria-pressed="chosenOf(rule, property).includes(choice.id)" @click="toggleValue(rule, property, choice.id)"><ChoiceChip :name="choice.name" :color="choice.color" /></button>
              <p v-if="!propertyChoices(page, property).length">Todavía no hay opciones.</p>
            </div>
            <Select v-else-if="property.kind === 'checkbox'" :id="'filter-value-' + index" label="Valor" :options="BOX_OPTIONS" :model-value="rule.value" placeholder="Elige" size="sm" @update:model-value="change(rule, { value: String($event) })" />
            <Input v-else :id="'filter-value-' + index" label="Valor" :type="property.kind === 'date' ? 'date' : 'text'" :inputmode="property.kind === 'number' ? 'decimal' : undefined" placeholder="Valor" :model-value="rule.value ?? ''" size="sm" @update:model-value="change(rule, { value: String($event ?? '') })" />
          </template>
        </template>
        <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="X" aria-label="Quitar filtro" @click="setView({ filters: view.filters.filter((item) => item.id !== rule.id) })" />
      </li>
    </ul>
    <Button v-if="rules.length" variant="soft" color="neutral" size="sm" :prefix-icon="Plus" @click="add">Añadir filtro</Button>
  </div>
</template>
