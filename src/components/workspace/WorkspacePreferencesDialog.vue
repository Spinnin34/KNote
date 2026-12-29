<script setup lang="ts">
import { ref } from 'vue';
import { applyAccessibility, contrastOptions, defaultAccessibility, motionOptions, readAccessibility, readingOptions, type AccessibilitySettings } from '@/lib/accessibility';
import { canInstall, installApp, installSteps } from '@/lib/install-app';
import { applyTextSize, readTextSize, textSizeOptions, type TextSize } from '@/lib/text-size';
import Button from '@/components/ui/Button.vue';
import Modal from '@/components/ui/Modal.vue';
import SegmentedChoice from '@/components/workspace/SegmentedChoice.vue';
import { densityOptions, glassOptions, widthOptions } from '@/domain/workspace/constants';
import type { CanvasWidth, GlassStrength, ReadingDensity, SidebarMode, WorkspacePreferences } from '@/domain/workspace/types';
import { Download, Keyboard, LockKeyhole } from '@lucide/vue';

defineProps<{ preferences: WorkspacePreferences; sidebarMode: SidebarMode }>();
const sidebarOptions: { id: SidebarMode; label: string; description: string }[] = [
  { id: 'fixed', label: 'Fija', description: 'Siempre visible, en su propia columna' },
  { id: 'floating', label: 'Flotante', description: 'Aparece al acercarte al borde' },
];
const isOpen = defineModel<boolean>({ required: true });
const textSize = ref(readTextSize());
function setTextSize(size: TextSize): void {
  textSize.value = size;
  applyTextSize(size);
}
const accessibility = ref(readAccessibility());
function setAccessibility(change: Partial<AccessibilitySettings>): void {
  accessibility.value = { ...accessibility.value, ...change };
  applyAccessibility(accessibility.value);
}
const emit = defineEmits<{
  'set-preference': [key: 'glass', value: GlassStrength];
  'set-sidebar-mode': [value: SidebarMode];
  'set-width': [value: CanvasWidth];
  'set-density': [value: ReadingDensity];
  reset: [];
  'open-transfer': [];
  'open-shortcuts': [];
}>();
</script>

<template>
  <Modal id="workspace-preferences" v-model="isOpen" title="Ajustes" description="Los cambios se aplican al momento." presentation="dialog" variant="surface" size="lg" close-label="Cerrar ajustes">
    <div class="knote-settings">
      <section aria-labelledby="settings-sidebar">
        <h4 id="settings-sidebar">Barra lateral</h4>
        <div class="knote-settings-cards" role="group" aria-labelledby="settings-sidebar">
          <button v-for="option in sidebarOptions" :key="option.id" type="button" class="knote-settings-card" :aria-pressed="sidebarMode === option.id" @click="emit('set-sidebar-mode', option.id)">
            <span class="knote-settings-thumb" :data-mode="option.id" aria-hidden="true"><i /><b /></span>
            <strong>{{ option.label }}</strong><small>{{ option.description }}</small>
          </button>
        </div>
      </section>
      <section aria-labelledby="settings-view">
        <h4 id="settings-view">Apariencia y lectura</h4>
        <div class="knote-settings-list">
          <div class="knote-settings-row">
            <div><strong>Ancho de página</strong><small>{{ widthOptions.find((option) => option.id === preferences.width)?.description }}</small></div>
            <SegmentedChoice label="Ancho de página" :options="widthOptions" :value="preferences.width" @change="emit('set-width', $event)" />
          </div>
          <div class="knote-settings-row">
            <div><strong>Densidad de listas</strong><small>{{ densityOptions.find((option) => option.id === preferences.density)?.description }}</small></div>
            <SegmentedChoice label="Densidad de listas" :options="densityOptions" :value="preferences.density" @change="emit('set-density', $event)" />
          </div>
          <div class="knote-settings-row">
            <div><strong>Efecto cristal</strong><small>{{ glassOptions.find((option) => option.id === preferences.glass)?.description }}</small></div>
            <SegmentedChoice label="Efecto cristal" :options="glassOptions" :value="preferences.glass" @change="emit('set-preference', 'glass', $event)" />
          </div>
        </div>
      </section>
      <section aria-labelledby="settings-accessibility">
        <h4 id="settings-accessibility">Accesibilidad en este dispositivo</h4>
        <div class="knote-settings-list">
          <div class="knote-settings-row">
            <div><strong>Tamaño del texto</strong><small>Agranda toda la interfaz.</small></div>
            <SegmentedChoice label="Tamaño del texto" :options="textSizeOptions" :value="textSize" @change="setTextSize" />
          </div>
          <div class="knote-settings-row">
            <div><strong>Contraste</strong><small>Textos más claros y bordes bien marcados.</small></div>
            <SegmentedChoice label="Contraste" :options="contrastOptions" :value="accessibility.contrast" @change="setAccessibility({ contrast: $event })" />
          </div>
          <div class="knote-settings-row">
            <div><strong>Animaciones</strong><small>Mínimas quita los movimientos y los rebotes.</small></div>
            <SegmentedChoice label="Animaciones" :options="motionOptions" :value="accessibility.motion" @change="setAccessibility({ motion: $event })" />
          </div>
          <div class="knote-settings-row">
            <div><strong>Lectura</strong><small>Cómoda separa letras y líneas y subraya los enlaces.</small></div>
            <SegmentedChoice label="Lectura" :options="readingOptions" :value="accessibility.reading" @change="setAccessibility({ reading: $event })" />
          </div>
          <div class="knote-settings-row knote-settings-row--shortcuts">
            <div><strong>Atajos de teclado</strong><small>Todo lo que se puede hacer sin ratón.</small></div>
            <Button variant="soft" color="neutral" size="sm" :prefix-icon="Keyboard" aria-label="Ver atajos de teclado" @click="emit('open-shortcuts')">Ver atajos</Button>
          </div>
        </div>
      </section>
      <section v-if="canInstall || installSteps" aria-labelledby="settings-app">
        <h4 id="settings-app">Aplicación</h4>
        <div class="knote-settings-list">
          <div class="knote-settings-row">
            <div><strong>Instalar KNote</strong><small>{{ canInstall ? 'Ábrelo desde su propio icono, en una ventana aparte.' : installSteps }}</small></div>
            <Button v-if="canInstall" variant="soft" color="neutral" size="sm" :prefix-icon="Download" aria-label="Instalar KNote" @click="installApp">Instalar</Button>
          </div>
        </div>
      </section>
      <section aria-labelledby="settings-data">
        <h4 id="settings-data">Datos</h4>
        <div class="knote-settings-list">
          <div class="knote-settings-row">
            <div><strong>Copia cifrada</strong><small>Exporta o importa tus notas entre la web y Windows.</small></div>
            <Button variant="soft" color="neutral" size="sm" :prefix-icon="LockKeyhole" @click="emit('open-transfer')">Abrir</Button>
          </div>
        </div>
      </section>
    </div>
    <template #footer>
      <div class="knote-settings-footer">
        <Button variant="soft" color="neutral" size="sm" @click="setTextSize('normal'); setAccessibility(defaultAccessibility); emit('reset')">Restablecer</Button>
        <Button variant="solid" color="primary" size="sm" @click="isOpen = false">Listo</Button>
      </div>
    </template>
  </Modal>
</template>
