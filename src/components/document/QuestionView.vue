<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowDown, ArrowUp, Check, CircleDashed, Lightbulb, Minus, RotateCcw, X } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Textarea from '@/components/ui/Textarea.vue';
import EntryImage from '@/components/workspace/database/EntryImage.vue';
import { blanksOf, type ComponentData } from '@/domain/components/catalog';
import { clearQuestion, gradeQuestion, isAnswered, sameAnswer, shuffled, worthOf, type QuestionData, type QuestionResult, type ResultState } from '@/domain/components/exam';
import RichText from './RichText.vue';
import type { ExamPlace } from './tools';

const props = defineProps<{ id: string; data: ComponentData; readonly?: boolean; token?: string; place?: ExamPlace }>();
const emit = defineEmits<{ change: [data: ComponentData, group?: string] }>();

const question = computed(() => props.data as QuestionData);
const kind = computed(() => question.value.kind ?? 'single');
const result = computed(() => question.value.result);
const state = computed<ResultState | undefined>(() => result.value?.state);
const locked = computed(() => Boolean(props.readonly || result.value || (props.place && props.place.state !== 'open')));
/** The solution shows once there is a mark, never before. */
const revealed = computed(() => Boolean(state.value && state.value !== 'pending'));
const answered = computed(() => isAnswered(question.value));
const worth = computed(() => worthOf(question.value));
const hint = ref(false);
const LABELS: Record<ResultState, string> = { right: 'Bien', partial: 'A medias', wrong: 'Mal', pending: 'Por corregir' };
const ICONS = { right: Check, partial: Minus, wrong: X, pending: CircleDashed };
const number = (value: number) => value.toLocaleString('es-ES', { maximumFractionDigits: 2 });

function set(change: Partial<QuestionData>, group?: string): void {
  if (!locked.value) emit('change', { ...question.value, ...change }, group);
}
function choose(index: number): void {
  const many = kind.value === 'multiple';
  set({ options: question.value.options?.map((option, at) => ({ ...option, chosen: at === index ? (many ? !option.chosen : true) : many ? option.chosen : false })) });
}
const optionState = (option: { correct?: boolean; chosen?: boolean }) => !revealed.value ? undefined : option.correct ? (option.chosen ? 'right' : 'missed') : option.chosen ? 'wrong' : undefined;
const truths = computed(() => [{ value: 'true', text: 'Verdadero' }, { value: 'false', text: 'Falso' }].map((item) => ({ ...item, chosen: question.value.answer === item.value, correct: (item.value === 'true') === Boolean(question.value.correct) })));

const blanks = computed(() => blanksOf(question.value.text ?? ''));
const slots = computed(() => kind.value === 'blanks' ? blanks.value.gaps.length : question.value.pairs?.length ?? 0);
const answerAt = (index: number) => question.value.answers?.[index] ?? '';
function setAnswer(index: number, value: string): void {
  set({ answers: Array.from({ length: slots.value }, (_, at) => at === index ? value : answerAt(at)) }, `answer-${index}`);
}
const gapState = (index: number) => !revealed.value ? undefined : blanks.value.gaps[index].some((value) => sameAnswer(value, answerAt(index))) ? 'right' : 'wrong';
const partners = computed(() => shuffled([...new Set((question.value.pairs ?? []).map((pair) => pair.right ?? ''))]).map((value) => ({ value, label: value })));
const pairState = (index: number) => !revealed.value ? undefined : question.value.pairs?.[index].right === answerAt(index) ? 'right' : 'wrong';

const sequence = computed(() => {
  const items = question.value.sequence ?? [];
  const given = question.value.answers;
  return given?.length === items.length && given.every((item) => items.includes(item)) ? given : shuffled(items);
});
function moveItem(from: number, to: number): void {
  if (to < 0 || to >= sequence.value.length || from === to) return;
  const next = [...sequence.value];
  next.splice(to, 0, ...next.splice(from, 1));
  set({ answers: next });
}
const dragged = ref(-1);
const itemState = (index: number) => !revealed.value ? undefined : question.value.sequence?.[index] === sequence.value[index] ? 'right' : 'wrong';

const solution = computed(() => {
  if (!revealed.value || state.value === 'right') return '';
  if (kind.value === 'short' || kind.value === 'number') return [question.value.accept?.[0], kind.value === 'number' ? question.value.unit : ''].filter(Boolean).join(' ');
  if (kind.value === 'blanks') return blanks.value.gaps.map((gap) => gap[0]).join(' · ');
  if (kind.value === 'match') return (question.value.pairs ?? []).map((pair) => `${pair.left} → ${pair.right}`).join(' · ');
  if (kind.value === 'order') return (question.value.sequence ?? []).join(' → ');
  return '';
});
function check(): void { emit('change', { ...question.value, ...(kind.value === 'order' && !question.value.answers ? { answers: sequence.value } : {}), result: gradeQuestion({ ...question.value, ...(kind.value === 'order' && !question.value.answers ? { answers: sequence.value } : {}) }) }); }
/** Free text: whoever wrote it compares it with the model and decides. */
function judge(share: number): void {
  const mark: QuestionResult = { ...result.value, points: Math.round(worth.value * share * 100) / 100, state: share === 1 ? 'right' : share ? 'partial' : 'wrong' };
  emit('change', { ...question.value, result: mark });
}
</script>

<template>
  <section class="knote-c-question" :data-state="state" :aria-label="place ? `Pregunta ${place.number}` : 'Pregunta'">
    <header>
      <span v-if="place" class="knote-c-number">{{ place.number }}</span>
      <p v-if="kind === 'blanks'" class="knote-c-ask knote-c-gaps">
        <template v-for="(part, index) in blanks.parts" :key="index"><RichText :text="part" /><input
          v-if="index < blanks.gaps.length" type="text" :value="answerAt(index)" :aria-label="`Hueco ${index + 1}`" :readonly="locked" :data-state="gapState(index)" autocomplete="off" spellcheck="false"
          :style="{ width: Math.max(6, answerAt(index).length + 2) + 'ch' }" @input="setAnswer(index, ($event.target as HTMLInputElement).value)"
        ></template>
      </p>
      <RichText v-else block class="knote-c-ask" :text="question.text" />
      <span class="knote-c-points">{{ revealed ? `${number(result?.points ?? 0)} / ${number(worth)}` : number(worth) }} {{ worth === 1 && !revealed ? 'punto' : 'puntos' }}</span>
    </header>
    <EntryImage v-if="question.image" class="knote-c-picture" :source="question.image" :token="token" />

    <div v-if="kind === 'single' || kind === 'multiple'" class="knote-c-options" :role="kind === 'single' ? 'radiogroup' : 'group'" :aria-label="kind === 'multiple' ? 'Puedes elegir varias' : 'Elige una'">
      <button v-for="(option, index) in question.options" :key="index" type="button" :role="kind === 'single' ? 'radio' : 'checkbox'" :aria-checked="Boolean(option.chosen)" :disabled="locked" :data-kind="kind" :data-state="optionState(option)" @click="choose(index)">
        <i aria-hidden="true"><Icon v-if="optionState(option) === 'wrong'" :icon="X" size="xs" /><Icon v-else-if="option.chosen" :icon="Check" size="xs" /></i><RichText :text="option.text" /><small v-if="optionState(option) === 'missed'">Era correcta</small>
      </button>
      <small v-if="kind === 'multiple' && !locked">Puedes elegir varias.</small>
    </div>
    <div v-else-if="kind === 'boolean'" class="knote-c-options" data-pair role="radiogroup" aria-label="Verdadero o falso">
      <button v-for="item in truths" :key="item.value" type="button" role="radio" :aria-checked="item.chosen" :disabled="locked" :data-state="optionState(item)" @click="set({ answer: item.value })"><i aria-hidden="true"><Icon v-if="optionState(item) === 'wrong'" :icon="X" size="xs" /><Icon v-else-if="item.chosen" :icon="Check" size="xs" /></i><span>{{ item.text }}</span><small v-if="optionState(item) === 'missed'">Era correcta</small></button>
    </div>
    <Textarea v-else-if="kind === 'long'" :id="`${id}-answer`" label="Tu respuesta" placeholder="Escribe tu respuesta…" variant="surface" :rows="4" auto-expand resizable="none" :readonly="locked" :model-value="question.answer ?? ''" @update:model-value="set({ answer: $event }, 'answer')" />
    <div v-else-if="kind === 'short' || kind === 'number'" class="knote-c-short"><Input :id="`${id}-answer`" label="Tu respuesta" :placeholder="kind === 'number' ? 'Un número' : 'Escribe tu respuesta'" variant="surface" autocomplete="off" :disabled="locked" :model-value="question.answer ?? ''" @update:model-value="set({ answer: String($event) }, 'answer')" /><span v-if="question.unit">{{ question.unit }}</span></div>
    <div v-else-if="kind === 'match'" class="knote-c-match">
      <div v-for="(pair, index) in question.pairs" :key="index" :data-state="pairState(index)"><RichText :text="pair.left" /><Select :id="`${id}-pair-${index}`" :label="`Pareja de ${pair.left}`" placeholder="Elige su pareja" variant="surface" size="md" :options="partners" :disabled="locked" :model-value="answerAt(index)" @update:model-value="setAnswer(index, String($event ?? ''))" /></div>
    </div>
    <ol v-else-if="kind === 'order'" class="knote-c-order">
      <li v-for="(item, index) in sequence" :key="item + index" :draggable="!locked" :data-state="itemState(index)" :data-dragged="dragged === index || undefined" @dragstart.stop="dragged = index" @dragover.stop.prevent @drop.stop.prevent="moveItem(dragged, index); dragged = -1" @dragend="dragged = -1">
        <b>{{ index + 1 }}</b><RichText :text="item" />
        <span v-if="!locked"><button type="button" :disabled="!index" :aria-label="`Subir ${item}`" @click="moveItem(index, index - 1)"><Icon :icon="ArrowUp" size="xs" /></button><button type="button" :disabled="index === sequence.length - 1" :aria-label="`Bajar ${item}`" @click="moveItem(index, index + 1)"><Icon :icon="ArrowDown" size="xs" /></button></span>
      </li>
    </ol>

    <p v-if="question.hint && hint && !revealed" class="knote-c-hint"><Icon :icon="Lightbulb" size="xs" /><RichText :text="question.hint" /></p>

    <div v-if="state" class="knote-c-result" :data-state="state">
      <strong><Icon :icon="ICONS[state]" size="xs" />{{ LABELS[state] }}</strong>
      <p v-if="solution">La respuesta era: <b>{{ solution }}</b></p>
      <RichText block :text="result?.feedback" />
      <RichText v-if="revealed" block class="knote-c-why" :text="question.explanation" />
      <details v-if="question.model" :open="state === 'pending'"><summary>Respuesta modelo</summary><RichText block :text="question.model" /></details>
      <div v-if="state === 'pending' && !readonly" class="knote-c-judge"><span>¿Qué tal te ha salido?</span><Button variant="soft" color="neutral" size="sm" @click="judge(1)">Bien</Button><Button variant="soft" color="neutral" size="sm" @click="judge(.5)">A medias</Button><Button variant="soft" color="neutral" size="sm" @click="judge(0)">Mal</Button></div>
    </div>

    <footer v-if="!readonly && ((question.hint && !locked) || !place)">
      <Button v-if="question.hint && !locked" variant="soft" color="neutral" size="sm" :prefix-icon="Lightbulb" :aria-expanded="hint" @click="hint = !hint">{{ hint ? 'Ocultar la pista' : 'Pista' }}</Button>
      <Button v-if="!place && !result" size="sm" variant="soft" color="neutral" :prefix-icon="Check" :disabled="!answered && kind !== 'order'" @click="check">Comprobar</Button>
      <Button v-else-if="!place" size="sm" variant="soft" color="neutral" :prefix-icon="RotateCcw" @click="emit('change', clearQuestion(question))">Reintentar</Button>
    </footer>
  </section>
</template>
