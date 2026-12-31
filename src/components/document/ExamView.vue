<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { ClipboardCheck, Clock, Play, RotateCcw, Target } from '@lucide/vue';
import RibbedGlass from '@/components/home/RibbedGlass.vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import type { ComponentData } from '@/domain/components/catalog';
import { examMark, type ExamData } from '@/domain/components/exam';
import RichText from './RichText.vue';
import { tint, type ExamSummary } from './tools';

const props = defineProps<{ id: string; data: ComponentData; readonly?: boolean; summary?: ExamSummary }>();
const emit = defineEmits<{ change: [data: ComponentData, group?: string]; grade: []; retry: [failed?: boolean] }>();
const exam = computed(() => props.data as ExamData);
const state = computed(() => exam.value.state ?? 'open');
const count = computed(() => props.summary?.count ?? 0);
const missing = computed(() => count.value - (props.summary?.answered ?? 0));
const mark = computed(() => examMark(exam.value));
const scale = computed(() => exam.value.scale ?? 10);
const share = computed(() => mark.value === null ? 0 : mark.value / scale.value * 100);
const number = (value: number) => value.toLocaleString('es-ES', { maximumFractionDigits: 2 });
const tally = computed(() => (['right', 'partial', 'wrong', 'pending'] as const).map((id) => ({ id, label: { right: 'bien', partial: 'a medias', wrong: 'mal', pending: 'por corregir' }[id], count: props.summary?.results.filter((item) => item === id).length ?? 0 })).filter((item) => item.count));

const failed = computed(() => props.summary?.results.filter((item) => item === 'wrong' || item === 'partial').length ?? 0);
const now = ref(Date.now());
let clock = 0;
onMounted(() => { clock = window.setInterval(() => { now.value = Date.now(); }, 1000); });
onBeforeUnmount(() => window.clearInterval(clock));
const left = computed(() => {
  const start = Date.parse(exam.value.started ?? '');
  return exam.value.minutes && Number.isFinite(start) ? Math.max(0, Math.ceil((start + exam.value.minutes * 60_000 - now.value) / 1000)) : null;
});
const leftText = computed(() => left.value === null ? '' : left.value ? `${Math.floor(left.value / 60)}:${String(left.value % 60).padStart(2, '0')}` : 'Se acabó el tiempo');
const confirming = ref(false);
function hand(): void {
  if (missing.value && !confirming.value) { confirming.value = true; return; }
  confirming.value = false;
  emit('grade');
}
</script>

<template>
  <section class="knote-c-exam" :data-state="state" :style="tint(exam.color)" :aria-label="'Examen: ' + (exam.title ?? '')">
    <RibbedGlass :tone="exam.color" />
    <div class="knote-c-exam-head">
      <div><small v-if="exam.subject">{{ exam.subject }}</small><strong>{{ exam.title }}</strong><RichText block :text="exam.text" /></div>
      <div v-if="state !== 'open' && mark !== null" class="knote-c-mark-ring" role="img" :aria-label="`Nota: ${number(mark)} de ${number(scale)}`">
        <svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5" pathLength="100" /><circle cx="18" cy="18" r="15.5" pathLength="100" :stroke-dasharray="`${share} 100`" /></svg><b>{{ number(mark) }}</b><small>de {{ number(scale) }}</small>
      </div>
    </div>
    <p v-if="!count" class="knote-c-empty">Añade preguntas debajo: escribe / y elige «Pregunta».</p>
    <template v-else>
      <div v-if="state === 'open'" class="knote-c-exam-bar" role="progressbar" :aria-valuenow="count - missing" aria-valuemin="0" :aria-valuemax="count" aria-label="Preguntas contestadas" :style="{ '--share': (count - missing) / count * 100 + '%' }"><span class="knote-c-bar" /></div>
      <ul v-else class="knote-c-tally"><li v-for="item in tally" :key="item.id" :data-state="item.id"><b>{{ item.count }}</b> {{ item.label }}</li></ul>
      <RichText v-if="state !== 'open'" block class="knote-c-exam-note" :text="exam.feedback" />
      <p v-if="state === 'pending'" class="knote-c-exam-note">Quedan respuestas por leer. Compáralas con la respuesta modelo, o dile a tu IA «corrige el examen».</p>
      <footer>
        <span>{{ state === 'open' ? `${count - missing} de ${count} contestadas` : `${number(exam.score ?? 0)} de ${number(exam.total ?? 0)} ${exam.total === 1 ? 'punto' : 'puntos'}` }}<template v-if="state === 'open' && summary"> · {{ number(summary.points) }} {{ summary.points === 1 ? 'punto' : 'puntos' }}</template></span>
        <span v-if="exam.minutes && state === 'open'" class="knote-c-clock" :data-over="left === 0 || undefined"><Icon :icon="Clock" size="xs" />{{ leftText || `${exam.minutes} min` }}</span>
        <template v-if="!readonly">
          <Button v-if="exam.minutes && !exam.started && state === 'open'" size="sm" variant="soft" color="neutral" :prefix-icon="Play" @click="emit('change', { ...exam, started: new Date().toISOString() })">Empezar</Button>
          <Button v-if="state === 'open'" size="sm" :prefix-icon="ClipboardCheck" @click="hand">{{ confirming ? `Entregar sin ${missing === 1 ? 'una respuesta' : `${missing} respuestas`}` : 'Entregar y corregir' }}</Button>
          <Button v-else size="sm" variant="soft" color="neutral" :prefix-icon="RotateCcw" @click="emit('retry')">Repetir</Button>
          <Button v-if="state === 'graded' && failed && failed < count" size="sm" :prefix-icon="Target" @click="emit('retry', true)">Repetir {{ failed === 1 ? 'el fallo' : `los ${failed} fallos` }}</Button>
        </template>
      </footer>
    </template>
  </section>
</template>
