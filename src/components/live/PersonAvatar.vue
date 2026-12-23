<script setup lang="ts">
import { computed } from 'vue';
import Avatar from '@/components/ui/Avatar.vue';
import type { LivePerson } from '@/domain/live/protocol';

const props = withDefaults(defineProps<{ person: LivePerson; color: string; size?: 'sm' | 'md' | 'lg'; here?: boolean }>(), { size: 'sm' });
const initials = computed(() => (props.person.username || props.person.name).slice(0, 2).toLocaleUpperCase('es'));
</script>

<template>
  <span class="knote-person" :data-here="here || undefined" :data-size="size" :style="{ '--knote-person': color }">
    <Avatar :src="person.picture ?? undefined" :label="person.name" :fallback="initials" :size="size" shape="circle" loading="eager" />
    <span v-if="here" class="knote-person-dot" aria-hidden="true" />
  </span>
</template>
