<script setup lang="ts">
import { BOARD_TEMPLATES, type BoardTemplateId } from '@/lib/board-templates';

const emit = defineEmits<{ pick: [id: BoardTemplateId] }>();
</script>

<template>
  <div class="board-empty">
    <strong>¿Qué vas a dibujar?</strong>
    <p>Elige una plantilla o empieza directamente en el lienzo.</p>
    <div class="board-starters">
      <button v-for="{ id, label, hint } in BOARD_TEMPLATES" :key="id" type="button" @click="emit('pick', id)">
        <svg viewBox="0 0 120 70" fill="none" aria-hidden="true">
          <template v-if="id === 'ideas'">
            <path d="M46 29 32 19M74 29l14-10M46 41 32 51M74 41l14 10" class="line" />
            <rect x="8" y="10" width="26" height="13" rx="4" class="soft" /><rect x="86" y="10" width="26" height="13" rx="4" class="soft" />
            <rect x="8" y="47" width="26" height="13" rx="4" class="soft" /><rect x="86" y="47" width="26" height="13" rx="4" class="soft" />
            <ellipse cx="60" cy="35" rx="19" ry="11" class="ink" />
          </template>
          <template v-else-if="id === 'flow'">
            <path d="M60 17v7M60 49v6M74 37h12" class="line" />
            <rect x="44" y="5" width="32" height="12" rx="6" class="soft" /><path d="m60 24 15 12.500-15 12.500-15-12.500z" class="ink" />
            <rect x="86" y="31" width="26" height="12" rx="4" class="soft" /><rect x="44" y="55" width="32" height="12" rx="6" class="soft" />
          </template>
          <template v-else-if="id === 'kanban'">
            <rect v-for="x in [12, 46, 80]" :key="x" :x="x" y="7" width="28" height="56" rx="5" class="line" />
            <rect x="16" y="16" width="20" height="10" rx="2.500" class="soft" /><rect x="16" y="29" width="20" height="10" rx="2.500" class="soft" /><rect x="16" y="42" width="20" height="10" rx="2.500" class="soft" />
            <rect x="50" y="16" width="20" height="10" rx="2.500" class="ink" /><rect x="50" y="29" width="20" height="10" rx="2.500" class="soft" /><rect x="84" y="16" width="20" height="10" rx="2.500" class="soft" />
          </template>
          <template v-else>
            <rect x="22" y="9" width="24" height="23" rx="4" class="soft" /><rect x="49" y="9" width="24" height="23" rx="4" class="ink" /><rect x="76" y="9" width="24" height="23" rx="4" class="soft" />
            <rect x="22" y="36" width="24" height="23" rx="4" class="soft" /><rect x="49" y="36" width="24" height="23" rx="4" class="soft" /><rect x="76" y="36" width="24" height="23" rx="4" class="soft" />
          </template>
        </svg>
        <b>{{ label }}</b><small>{{ hint }}</small>
      </button>
    </div>
  </div>
</template>
