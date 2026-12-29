<script setup lang="ts">
import type { AgentBrand } from '@/domain/live/agents';
import { AGENT_COLORS, AGENT_LOGOS } from './agent-logos';

defineProps<{ brand: AgentBrand; size?: 'xs' | 'sm' | 'md'; busy?: boolean }>();
</script>

<template>
  <span class="knote-agent-logo" :data-size="size ?? 'sm'" :data-busy="busy || undefined" :style="{ '--agent': AGENT_COLORS[brand] }" aria-hidden="true">
    <svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" clip-rule="evenodd"><path v-for="path in AGENT_LOGOS[brand]" :key="path" :d="path" /></svg>
  </span>
</template>
