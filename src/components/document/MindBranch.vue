<script setup lang="ts">
import type { Branch } from '@/domain/components/outline';
import RichText from './RichText.vue';

defineOptions({ name: 'MindBranch' });
defineProps<{ branches: readonly Branch[] }>();
</script>

<template>
  <ul><li v-for="(branch, index) in branches" :key="index"><RichText :text="branch.name" /><MindBranch v-if="branch.children.length" :branches="branch.children" /></li></ul>
</template>
