<script lang="ts">
/** Drawings for the board's options, each one showing what it does. */
export const GLYPHS = {
  'fill-solid': '<rect x="4" y="4" width="16" height="16" rx="3.5" fill="currentColor"/>',
  'fill-hachure': '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M4.5 14.5l10-10M9.5 19.5l10-10"/>',
  'fill-cross': '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M4.5 14.5l10-10M9.5 19.5l10-10M9.5 4.5l10 10M4.5 9.5l10 10"/>',
  'width-1': '<path d="M4 12h16" stroke-width="1.6"/>',
  'width-2': '<path d="M4 12h16" stroke-width="3.6"/>',
  'width-3': '<path d="M5 12h14" stroke-width="6.5"/>',
  'line-solid': '<path d="M3 12h18" stroke-width="2.2"/>',
  'line-dashed': '<path d="M3 12h3.5M10.25 12h3.5M17.5 12H21" stroke-width="2.2"/>',
  'line-dotted': '<path d="M4 12h.01M9.3 12h.01M14.7 12h.01M20 12h.01" stroke-width="2.8"/>',
  'rough-0': '<path d="M3 15c3-8 6-8 9-3s6 5 9-3"/>',
  'rough-1': '<path d="M3 13.5c3-8 6-8 9-3s6 5 9-3"/><path d="M4 17c3-7 5.5-7.5 8.5-3s5.5 4 8-2" opacity=".55"/>',
  'rough-2': '<path d="M3 12c3-8 6-8 9-3s6 5 9-3"/><path d="M3 16c3-9 6-7 9-2.5s6 4 9-3.5" opacity=".75"/><path d="M4 19.5c3-7 5.5-8 8.5-3.5s5 3 7.5-1.5" opacity=".5"/>',
  'edge-sharp': '<path d="M5 20V5h15"/>',
  'edge-round': '<path d="M5 20v-5A10 10 0 0 1 15 5h5"/>',
  'arrow-sharp': '<path d="M5 19 19 5M9.5 5H19v9.5"/>',
  'arrow-round': '<path d="M4 19c0-7 4-11 11-11h5M15.5 3.5 20 8l-4.5 4.5"/>',
  'arrow-elbow': '<path d="M4 19v-8a3 3 0 0 1 3-3h13M15.5 3.5 20 8l-4.5 4.5"/>',
  'head-none': '<path d="M3 12h18"/>',
  'head-arrow': '<path d="M3 12h18M14.5 5.5 21 12l-6.5 6.5"/>',
  'head-triangle': '<path d="M3 12h8"/><path d="M11 6v12l10-6z" fill="currentColor"/>',
  'head-circle': '<path d="M3 12h8"/><circle cx="16" cy="12" r="4.75" fill="currentColor"/>',
  'head-bar': '<path d="M3 12h17M20 5.5v13"/>',
  'laser': '<path d="m4 20 5.5-5.5" stroke-width="4"/><path d="m12 12 2-2"/><circle cx="18" cy="6" r="2.5" fill="currentColor"/>',
} as const;
export type GlyphName = keyof typeof GLYPHS;
</script>
<script setup lang="ts">
defineProps<{ name: GlyphName; flip?: boolean }>();
</script>
<template>
  <!-- eslint-disable-next-line vue/no-v-html -- the drawings above, never what someone writes -->
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" :style="flip ? { transform: 'scaleX(-1)' } : undefined" v-html="GLYPHS[name]" />
</template>
