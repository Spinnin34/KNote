<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { Pause, Play, Volume2 } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import { wantsLessMotion } from '@/lib/accessibility';

const props = defineProps<{
  /** The film with its sound, in full quality. */
  src: string;
  /** A light silent cut that plays by itself until the film is asked for. */
  loop?: string;
  poster: string;
  title: string;
  duration: string;
}>();

const PAUSED_KEY = 'knote.home-film-paused.v1';
const video = ref<HTMLVideoElement | null>(null);
const watching = ref(false);
const playing = ref(false);
const failed = ref(false);
let visible = false;
let paused = !props.loop;
try { paused ||= localStorage.getItem(PAUSED_KEY) !== null; } catch { /* It plays, as on a first visit. */ }

function start(): void {
  // Browsers may refuse to play until something is pressed; the poster and its button stay in place.
  video.value?.play?.()?.catch?.(() => undefined);
}
function follow(): void {
  if (watching.value || !props.loop) return;
  if (visible && !paused && !document.hidden) start();
  else video.value?.pause?.();
}
function toggle(): void {
  paused = playing.value;
  try { if (paused) localStorage.setItem(PAUSED_KEY, 'yes'); else localStorage.removeItem(PAUSED_KEY); } catch { /* Only for this visit. */ }
  if (paused) video.value?.pause(); else start();
}
async function watchFilm(): Promise<void> {
  failed.value = false;
  watching.value = true;
  await nextTick();
  const element = video.value;
  if (!element) return;
  element.muted = false;
  element.load();
  start();
  element.focus({ preventScroll: true });
}
async function ended(): Promise<void> {
  if (!watching.value || document.fullscreenElement === video.value) return;
  watching.value = false;
  await nextTick();
  if (video.value) { video.value.muted = true; video.value.load(); }
  follow();
}

let observer: IntersectionObserver | undefined;
onMounted(() => {
  const saver = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  if (wantsLessMotion() || saver) paused = true;
  if (typeof IntersectionObserver === 'undefined' || !video.value || !props.loop) return;
  observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; follow(); }, { threshold: .25 });
  observer.observe(video.value);
  document.addEventListener('visibilitychange', follow);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  document.removeEventListener('visibilitychange', follow);
});
</script>

<template>
  <figure class="home-film" :data-watching="watching || undefined" :data-ambient="Boolean(loop) || undefined">
    <video
      ref="video" :src="watching ? src : loop" :poster="poster" :loop="!watching" :controls="watching" :muted="!watching"
      playsinline :preload="loop ? 'metadata' : 'none'" :aria-label="title" @play="playing = true" @pause="playing = false" @ended="ended" @error="failed = watching"
    />
    <div v-if="!watching" class="home-film-bar">
      <Button v-if="loop" variant="glass" color="neutral" size="sm" :prefix-icon="playing ? Pause : Play" :aria-label="playing ? 'Pausar el vídeo' : 'Reproducir el vídeo'" :title="playing ? 'Pausar' : 'Reproducir'" @click="toggle" />
      <Button variant="glass" color="neutral" size="sm" :prefix-icon="loop ? Volume2 : Play" class="home-film-watch" @click="watchFilm">{{ loop ? 'Ver con sonido' : 'Ver el vídeo' }}<small>{{ duration }}</small></Button>
    </div>
    <p v-if="failed" role="alert">No se pudo cargar el vídeo. Comprueba la conexión y vuelve a intentarlo.</p>
  </figure>
</template>

<style scoped>
/* Not quite opaque on purpose: without a graphics card, Chrome stops painting the glass around an opaque video. */
.home-film { opacity: .999; position: relative; overflow: hidden; margin: 0; border-radius: .9rem; background: #0a0a0b; box-shadow: 0 0 0 1px rgb(255 255 255 / .12), 0 1.4rem 3rem rgb(0 0 0 / .45); }
video { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; }
.home-film-bar { position: absolute; right: .6rem; bottom: .6rem; display: flex; gap: .4rem; }
.home-film-bar :deep([data-balsa="button"]) {
  border: 1px solid rgb(255 255 255 / .16) !important; background: rgb(10 10 11 / .74) !important; color: #fff !important; backdrop-filter: blur(10px); font-size: .8rem;
}
.home-film-bar :deep([data-balsa="button"]:hover) { background: rgb(38 38 41 / .92) !important; }
small { margin-left: .35rem; color: #c9c9ce; font-size: .74rem; font-variant-numeric: tabular-nums; }
p { margin: 0; padding: .7rem .9rem; font-size: .84rem; }
</style>
