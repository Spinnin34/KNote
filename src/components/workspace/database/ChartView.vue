<script setup lang="ts">
import { useDatabase } from './context';
import ChartFigure from './chart/ChartFigure.vue';

const { page, view, entries, open } = useDatabase();
function openEntry(id: string): void { const entry = entries.value.find((item) => item.id === id); if (entry) open(entry); }
</script>

<template><ChartFigure :page="page" :view="view" :entries="entries" @open="openEntry" /></template>
