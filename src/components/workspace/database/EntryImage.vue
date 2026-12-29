<script setup lang="ts">
import { ref, watch } from 'vue';
import { entryImageUrl } from '@/lib/entry-images';

const props = withDefaults(defineProps<{ source: string; alt?: string; token?: string }>(), { alt: '', token: undefined });
const url = ref('');
const failed = ref(false);
watch(() => [props.source, props.token], async (_, __, onCleanup) => {
  let current = true;
  onCleanup(() => { current = false; });
  failed.value = false;
  const next = await entryImageUrl(props.source, props.token);
  if (current) { url.value = next ?? ''; failed.value = !next; }
}, { immediate: true });
</script>

<template>
  <img v-if="url && !failed" :src="url" :alt="alt" loading="lazy" decoding="async" referrerpolicy="no-referrer" draggable="false" @error="failed = true" />
  <span v-else-if="failed" class="knote-image-missing">Imagen no disponible</span>
</template>
