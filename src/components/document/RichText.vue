<script setup lang="ts">
import { computed } from 'vue';
import { lineHtml, textHtml } from '@/components/block-editor/content';

/** Writing inside a component: Markdown, always escaped first. */
const props = defineProps<{ text?: string; block?: boolean }>();
const html = computed(() => props.block ? textHtml(props.text ?? '') : lineHtml(props.text ?? ''));
</script>

<template>
  <div v-if="text && block" class="knote-c-text" v-html="html" />
  <span v-else-if="text" class="knote-c-line" v-html="html" />
</template>
