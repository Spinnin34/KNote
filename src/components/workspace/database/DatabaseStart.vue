<script setup lang="ts">
import { LayoutTemplate } from '@lucide/vue';
import Icon from '@/components/ui/Icon.vue';
import { DATABASE_TEMPLATES, type DatabaseTemplateId } from '@/domain/database/templates';
import { pageIconOptions } from '@/domain/workspace/page-icons';
const emit = defineEmits<{ choose: [id: DatabaseTemplateId] }>();
const iconOf = (id: string) => pageIconOptions.find((option) => option.id === id)?.icon ?? LayoutTemplate;
</script>

<template>
  <section class="knote-database-start" aria-labelledby="database-start-title">
    <h2 id="database-start-title">Empieza con una plantilla</h2>
    <p>Trae propiedades, vistas y unos ejemplos que puedes borrar. O sigue en blanco y constrúyela a tu manera.</p>
    <div>
      <button v-for="template in DATABASE_TEMPLATES" :key="template.id" type="button" @click="emit('choose', template.id)">
        <Icon :icon="iconOf(template.icon)" size="md" /><strong>{{ template.name }}</strong><small>{{ template.description }}</small>
      </button>
    </div>
  </section>
</template>
