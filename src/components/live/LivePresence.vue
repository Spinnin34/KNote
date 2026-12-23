<script setup lang="ts">
import { computed } from 'vue';
import Tooltip from '@/components/ui/Tooltip.vue';
import PersonAvatar from './PersonAvatar.vue';
import type { LiveMember, LivePerson } from '@/domain/live/protocol';
import { personColor } from '@/domain/live/shared-pages';

const props = defineProps<{ members: LiveMember[]; me: LivePerson | null; present: ReadonlySet<string>; compact?: boolean }>();
const emit = defineEmits<{ select: [person: LivePerson]; more: [] }>();
const everyone = computed(() => props.members.map((person) => person.id));
// Whoever is on the page comes first; an invitation still to be accepted is only listed in the dialog.
const people = computed(() => props.members.filter((person) => person.id !== props.me?.id && person.status === 'accepted')
  .sort((left, right) => Number(props.present.has(right.id)) - Number(props.present.has(left.id))));
const limit = 3;
// A single person left over takes the place its own counter would.
const shown = computed(() => people.value.slice(0, people.value.length > limit + 1 ? limit : limit + 1));
</script>

<template>
  <TransitionGroup v-if="people.length" tag="div" name="knote-person" class="knote-presence" role="group" :aria-label="'Personas con acceso: ' + people.map((person) => person.name).join(', ')">
    <Tooltip v-for="person in shown" :id="'person-' + person.id" :key="person.id" :label="person.name" side="bottom" :open-delay="150" :close-delay="60">
      <template #trigger>
        <button type="button" class="knote-presence-person" :data-away="!present.has(person.id) || undefined" :aria-label="person.name + (present.has(person.id) ? ', en esta página ahora' : ', con acceso')" @click="emit('select', person)">
          <PersonAvatar :person="person" :color="personColor(person.id, everyone)" :here="present.has(person.id)" />
        </button>
      </template>
      <span class="knote-presence-tip"><strong>{{ person.name }}</strong><span>{{ present.has(person.id) ? 'En esta página ahora' : 'Tiene acceso, pero no está aquí ahora' }}</span></span>
    </Tooltip>
    <button v-if="people.length > shown.length" key="more" type="button" class="knote-presence-more" :aria-label="`Ver ${people.length - shown.length} personas más`" @click="emit('more')">+{{ people.length - shown.length }}</button>
  </TransitionGroup>
</template>
