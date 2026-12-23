<script setup lang="ts">
import { computed } from 'vue';
import Tooltip from '@/components/ui/Tooltip.vue';
import PersonAvatar from './PersonAvatar.vue';
import type { LiveMember, LivePerson } from '@/domain/live/protocol';
import { personColor } from '@/domain/live/shared-pages';

const props = defineProps<{ members: LiveMember[]; me: LivePerson | null; present: ReadonlySet<string>; compact?: boolean }>();
const emit = defineEmits<{ select: [person: LivePerson] }>();
const everyone = computed(() => props.members.map((person) => person.id));
// Whoever is on the page comes first; an invitation still to be accepted is only listed in the dialog.
const people = computed(() => props.members.filter((person) => person.id !== props.me?.id && person.status === 'accepted')
  .sort((left, right) => Number(props.present.has(right.id)) - Number(props.present.has(left.id))));
const limit = 4;
</script>

<template>
  <TransitionGroup v-if="people.length" tag="div" name="knote-person" class="knote-presence" role="group" :aria-label="'Personas con acceso: ' + people.map((person) => person.name).join(', ')">
    <Tooltip v-for="person in people.slice(0, limit)" :id="'person-' + person.id" :key="person.id" :label="person.name" side="bottom" :open-delay="150" :close-delay="60">
      <template #trigger>
        <span class="knote-presence-person" :data-away="!present.has(person.id) || undefined" @click="emit('select', person)">
          <PersonAvatar :person="person" :color="personColor(person.id, everyone)" :here="present.has(person.id)" />
        </span>
      </template>
      <span class="knote-presence-tip"><strong>{{ person.name }}</strong><span>{{ present.has(person.id) ? 'En esta página ahora' : 'Sin conexión en esta página' }}</span></span>
    </Tooltip>
    <span v-if="people.length > limit" key="more" class="knote-presence-more">+{{ people.length - limit }}</span>
  </TransitionGroup>
</template>
