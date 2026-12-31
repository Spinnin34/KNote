<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { followLink } from '@/lib/open-link';
import { componentHost } from './mount';

/** A published document: its writing as it is and its components alive, but nothing can be changed. */
const props = defineProps<{ html: string; token: string }>();
const root = ref<HTMLElement | null>(null);
const host = componentHost(() => root.value, { id: 'public', readonly: true, token: props.token });
onMounted(() => host.mount());
watch(() => props.html, () => { host.unmount(); void nextTick(() => host.mount()); });
onBeforeUnmount(() => host.unmount());
</script>

<template><div ref="root" class="knote-public-content" @click="followLink" v-html="html" /></template>
