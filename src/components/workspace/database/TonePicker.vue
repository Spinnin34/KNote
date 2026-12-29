<script setup lang="ts">
import { Check } from '@lucide/vue';
import Icon from '@/components/ui/Icon.vue';
import Popup from '@/components/ui/Popup.vue';
import { TONES, TONE_LABELS } from '@/domain/database/properties';
import type { Tone } from '@/domain/workspace/types';
defineProps<{ id: string; label: string; value: Tone }>();
const emit = defineEmits<{ change: [tone: Tone] }>();
</script>

<template>
  <Popup :id="id" :label="label" size="sm" align="start" class="knote-tone-panel" contained>
    <template #trigger><span class="knote-tone-dot" :data-tone="value" /><span class="sr-only">{{ label }}: {{ TONE_LABELS[value] }}</span></template>
    <template #default="{ close }">
      <button v-for="tone in TONES" :key="tone" type="button" :data-tone="tone" :aria-label="TONE_LABELS[tone]" :title="TONE_LABELS[tone]" :aria-pressed="tone === value" @click="emit('change', tone); close()"><Icon v-if="tone === value" :icon="Check" size="xs" /></button>
    </template>
  </Popup>
</template>
