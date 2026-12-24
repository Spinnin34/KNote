<script setup lang="ts">
import { LogIn, RotateCw } from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import Popup from '@/components/ui/Popup.vue';
import SaveCloudGlyph from './SaveCloudGlyph.vue';

export type SaveCloudState = 'saved' | 'saving' | 'pending' | 'offline' | 'conflict' | 'error' | 'local';

const props = withDefaults(defineProps<{ id: string; state: SaveCloudState; canRetry?: boolean; canSignIn?: boolean }>(), { canRetry: true, canSignIn: false });
const emit = defineEmits<{ retry: []; resolve: []; signIn: [] }>();

const online = ref(navigator.onLine);
const updateOnline = () => { online.value = navigator.onLine; };

/** Most saves take an instant: the arrow stays long enough to be seen instead of blinking. */
const lingering = ref(false);
let lingerTimer: number | undefined;
/** After a failure the notice stays through the retries, until one works. */
const failing = ref(props.state === 'pending');
watch(() => props.state, (state, previous) => {
  window.clearTimeout(lingerTimer);
  if (state !== 'saving') failing.value = state === 'pending';
  lingering.value = previous === 'saving' && state === 'saved';
  if (lingering.value) lingerTimer = window.setTimeout(() => { lingering.value = false; }, 600);
}, { flush: 'sync' });
onMounted(() => { window.addEventListener('online', updateOnline); window.addEventListener('offline', updateOnline); });
onBeforeUnmount(() => {
  window.clearTimeout(lingerTimer);
  window.removeEventListener('online', updateOnline);
  window.removeEventListener('offline', updateOnline);
});

const shown = computed<SaveCloudState>(() => {
  if (lingering.value) return 'saving';
  return !online.value && ['saved', 'saving', 'pending'].includes(props.state) ? 'offline'
    : props.state === 'saving' && failing.value ? 'pending' : props.state;
});
/** The short text only accompanies the cloud when something is not as it should be. */
const looks: Record<SaveCloudState, { title: string; text: string; short?: string }> = {
  saved: { title: 'Todo guardado', text: 'Tus cambios están en la nube.' },
  saving: { title: 'Guardando…', text: 'Subiendo los últimos cambios a la nube.' },
  pending: { title: 'Cambios sin subir', text: 'Están a salvo en este dispositivo y se subirán solos en cuanto se pueda.', short: 'Sin subir' },
  offline: { title: 'Sin conexión con la nube', text: 'Puedes seguir escribiendo. Los cambios se guardan aquí y se subirán al recuperarla.', short: 'Sin conexión' },
  conflict: { title: 'Hay dos versiones', text: 'Se cambió lo mismo en otro dispositivo. Elige cuál quieres conservar.', short: 'Conflicto' },
  error: { title: 'No se pudo guardar', text: 'Los últimos cambios aún no están guardados. No cierres KNote y vuelve a intentarlo.', short: 'Sin guardar' },
  local: { title: 'Guardado en este dispositivo', text: 'Tus notas no están en la nube.' },
};
const look = computed(() => looks[shown.value]);
</script>

<template>
  <Popup :id="id" :label="'Estado de guardado: ' + look.title" side="bottom" align="end" size="sm" rounded="xl" class="knote-save-cloud" :data-state="shown">
    <template #trigger>
      <span class="knote-save-cloud-trigger" :data-state="shown" :title="look.title">
        <SaveCloudGlyph :state="shown" />
        <span v-if="look.short" class="knote-save-cloud-short">{{ look.short }}</span>
      </span>
    </template>
    <template #default="{ close }">
      <div class="knote-save-cloud-panel" :data-state="shown">
        <SaveCloudGlyph :state="shown" />
        <div>
          <strong>{{ look.title }}</strong>
          <p>{{ look.text }}</p>
          <Button v-if="shown === 'conflict'" variant="solid" color="primary" size="sm" @click="close(); emit('resolve')">Revisar conflicto</Button>
          <Button v-else-if="canRetry && (shown === 'error' || shown === 'pending')" variant="soft" color="neutral" size="sm" :prefix-icon="RotateCw" :loading="state === 'saving'" @click="emit('retry')">Reintentar</Button>
          <Button v-else-if="canSignIn && shown === 'local'" variant="soft" color="neutral" size="sm" :prefix-icon="LogIn" @click="close(); emit('signIn')">Iniciar sesión</Button>
        </div>
      </div>
    </template>
  </Popup>
  <span class="sr-only" role="status">{{ shown === 'saving' ? '' : look.title }}</span>
</template>

<style>
[data-balsa="popup"].knote-save-cloud, .knote-save-cloud { flex: none; }
button:has(> .knote-save-cloud-trigger) {
  width: auto !important;
  min-width: var(--knote-control-height, 2.1rem) !important;
  height: var(--knote-control-height, 2.1rem) !important;
  min-height: 0 !important;
  padding: 0 !important;
  border: 1px solid transparent !important;
  border-radius: .6rem !important;
  background: transparent !important;
  box-shadow: none !important;
  color: color-mix(in oklab, var(--balsa-role-foreground) 78%, transparent) !important;
  transition: background-color 120ms ease, color 120ms ease;
}
button:has(> .knote-save-cloud-trigger):is(:hover, [aria-expanded="true"]) { background: var(--knote-hover-wash-strong) !important; color: var(--balsa-role-foreground) !important; }
.knote-save-cloud-trigger { display: inline-flex; align-items: center; justify-content: center; gap: .4rem; height: 100%; font-size: .78rem; font-weight: 550; white-space: nowrap; }
.knote-save-cloud-trigger:has(.knote-save-cloud-short) { padding-inline: .55rem .65rem; }
.knote-save-cloud-trigger > .knote-save-cloud-glyph { width: 1.3rem !important; height: 1.15rem !important; }
.knote-save-cloud-trigger[data-state="offline"] { color: var(--balsa-role-foreground); }
.knote-save-cloud-trigger:is([data-state="error"], [data-state="conflict"]) { color: var(--knote-red); }
.knote-save-cloud-glyph[data-state="saved"] > g path { stroke-dasharray: 10; animation: knote-cloud-check 320ms ease-out both; }
.knote-save-cloud-glyph[data-state="saving"] > g { animation: knote-cloud-up 900ms ease-in-out infinite; }
@keyframes knote-cloud-check { from { stroke-dashoffset: 10; } to { stroke-dashoffset: 0; } }
@keyframes knote-cloud-up { 0% { opacity: 0; transform: translateY(2px); } 45%, 60% { opacity: 1; transform: none; } 100% { opacity: 0; transform: translateY(-2px); } }
[data-balsa="popup-panel"]:has(> .knote-save-cloud-panel), [data-balsa="popup-panel"]:has(.knote-save-cloud-panel) { width: min(17.5rem, calc(100vw - 1.5rem)); padding: .85rem; }
.knote-save-cloud-panel { display: flex; gap: .7rem; }
.knote-save-cloud-panel > svg { flex: none; width: 1.4rem; height: 1.25rem; }
.knote-save-cloud-panel:is([data-state="error"], [data-state="conflict"]) > :first-child { color: var(--knote-red); }
.knote-save-cloud-panel strong { display: block; font-size: .87rem; font-weight: 620; line-height: 1.4; }
.knote-save-cloud-panel p { margin: .15rem 0 0; color: var(--balsa-role-secondary); font-size: .79rem; line-height: 1.45; }
.knote-save-cloud-panel [data-balsa="button"] { min-height: 2rem; margin-top: .7rem; font-size: .8rem; }
.knote-save-cloud-panel [data-balsa="button"] svg { margin: 0; width: .9rem; height: .9rem; }
@media (max-width: 680px) {
  .knote-save-cloud-short { display: none; }
  .knote-save-cloud-trigger:has(.knote-save-cloud-short) { padding: 0; }
  .knote-save-cloud-panel [data-balsa="button"] { min-height: 2.6rem; }
}
@media (prefers-reduced-motion: reduce) { .knote-save-cloud-glyph > g, .knote-save-cloud-glyph > g path { animation: none !important; } }
</style>
