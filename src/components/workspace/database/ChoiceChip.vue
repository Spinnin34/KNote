<script setup lang="ts">
import type { Tone } from '@/domain/workspace/types';
defineProps<{ name: string; color?: Tone }>();
</script>

<template><span class="knote-chip" :data-tone="color" :title="name">{{ name }}</span></template>
