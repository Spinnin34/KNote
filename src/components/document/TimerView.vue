<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { Pause, Play, RotateCcw } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import type { ComponentData } from '@/domain/components/catalog';
import { tint } from './tools';

/** A clock to work with: minutes of work and, when there is one, a rest after each. */
const props = defineProps<{ data: ComponentData }>();
const resting = ref(false);
const rounds = ref(0);
const total = computed(() => Number((resting.value ? props.data.rest : props.data.minutes) ?? 25) * 60);
const left = ref<number | null>(null);
const ends = ref(0);
let clock = 0;
let audio: AudioContext | undefined;
const shown = computed(() => left.value ?? total.value);
const text = computed(() => `${Math.floor(shown.value / 60)}:${String(Math.floor(shown.value % 60)).padStart(2, '0')}`);
function stop(): void { window.clearInterval(clock); ends.value = 0; }
function ring(): void {
  if (!audio) return;
  for (const [at, pitch] of [[0, 660], [.22, 880]]) {
    const [tone, volume] = [audio.createOscillator(), audio.createGain()];
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(.12, audio.currentTime + at);
    volume.gain.exponentialRampToValueAtTime(.001, audio.currentTime + at + .5);
    tone.connect(volume).connect(audio.destination);
    tone.start(audio.currentTime + at);
    tone.stop(audio.currentTime + at + .5);
  }
}
function tick(): void {
  left.value = Math.max(0, Math.ceil((ends.value - Date.now()) / 1000));
  if (left.value) return;
  stop();
  ring();
  if (!resting.value) rounds.value += 1;
  resting.value = Boolean(props.data.rest) && !resting.value;
  left.value = null;
}
function toggle(): void {
  if (ends.value) { stop(); return; }
  // Browsers only let a page make a sound after the person has touched something.
  try { audio ??= new AudioContext(); } catch { audio = undefined; }
  ends.value = Date.now() + shown.value * 1000;
  clock = window.setInterval(tick, 250);
}
function reset(): void { stop(); left.value = null; resting.value = false; }
onBeforeUnmount(() => { stop(); void audio?.close(); });
</script>

<template>
  <div class="knote-c-timer" :style="tint(data.color)">
    <div class="knote-c-dial" role="timer" :aria-label="`${resting ? 'Descanso' : 'Trabajo'}: ${text}`"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5" pathLength="100" /><circle cx="18" cy="18" r="15.5" pathLength="100" :stroke-dasharray="`${shown / total * 100} 100`" /></svg><b>{{ text }}</b></div>
    <div><strong>{{ data.title }}</strong><small aria-live="polite">{{ resting ? 'Descanso' : ends ? 'En marcha' : left === null ? `${data.minutes ?? 25} min${data.rest ? ` y ${data.rest} de descanso` : ''}` : 'En pausa' }}<template v-if="rounds"> · {{ rounds }} {{ rounds === 1 ? 'ronda' : 'rondas' }}</template></small>
      <footer><Button size="sm" :prefix-icon="ends ? Pause : Play" @click="toggle">{{ ends ? 'Pausar' : left === null ? 'Empezar' : 'Seguir' }}</Button><Button v-if="left !== null || resting" size="sm" variant="soft" color="neutral" :prefix-icon="RotateCcw" @click="reset">Reiniciar</Button></footer>
    </div>
  </div>
</template>
