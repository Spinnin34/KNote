<script setup lang="ts">
import { computed, watchEffect } from 'vue';
import { Check } from '@lucide/vue';
import ColorPicker from '@/components/ui/ColorPicker.vue';
import Icon from '@/components/ui/Icon.vue';
import Popup from '@/components/ui/Popup.vue';
import { PASTEL_TONES, readTone, STRONG_TONES, toneLabel } from '@/domain/database/properties';
import type { Tone } from '@/domain/workspace/types';
import { useTone } from '@/lib/tones';

const props = defineProps<{ id: string; label: string; value: Tone }>();
const emit = defineEmits<{ change: [tone: Tone] }>();
const rows = [{ name: 'Fuertes', tones: STRONG_TONES }, { name: 'Pastel', tones: PASTEL_TONES }];
watchEffect(() => { for (const tone of [props.value, ...STRONG_TONES, ...PASTEL_TONES]) useTone(tone); });
const custom = computed(() => props.value.startsWith('#') ? props.value : '#338ced');
</script>

<template>
  <Popup :id="id" :label="label" size="sm" align="start" class="knote-tone-panel">
    <template #trigger><span class="knote-tone-dot" :data-tone="value" /><span class="sr-only">{{ label }}: {{ toneLabel(value) }}</span></template>
    <template #default="{ close }">
      <div v-for="row in rows" :key="row.name" role="group" :aria-label="row.name"><small>{{ row.name }}</small>
        <button v-for="tone in row.tones" :key="tone" type="button" :data-tone="tone" :aria-label="row.name + ' ' + tone" :title="tone" :aria-pressed="tone === value" @click="emit('change', tone); close()"><Icon v-if="tone === value" :icon="Check" size="xs" /></button>
      </div>
      <ColorPicker :id="id + '-custom'" label="Otro color" accessible-label="Elegir otro color" label-position="inside" size="sm" variant="glass" rounded="lg" :model-value="custom" @update:model-value="emit('change', readTone($event))" />
    </template>
  </Popup>
</template>
