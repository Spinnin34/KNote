<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowDown, ArrowRight, Check, ChevronLeft, ChevronRight, ExternalLink, Minus, Plus, RotateCcw } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import Modal from '@/components/ui/Modal.vue';
import Slider from '@/components/ui/Slider.vue';
import EntryImage from '@/components/workspace/database/EntryImage.vue';
import { calculate, plainLine, type ComponentData } from '@/domain/components/catalog';
import { mindMap } from '@/domain/components/outline';
import MindBranch from './MindBranch.vue';
import RichText from './RichText.vue';
import TimerView from './TimerView.vue';
import { iconOf, linkTarget, siteOf, tint } from './tools';

const props = defineProps<{ id: string; data: ComponentData; readonly?: boolean; token?: string }>();
const emit = defineEmits<{ change: [data: ComponentData, group?: string] }>();
type Item = { title?: string; text?: string; icon?: string; color?: string; image?: string; url?: string; value?: number; unit?: string; price?: string; period?: string; action?: string; featured?: boolean; points?: string[]; role?: string; start?: string; end?: string; author?: string; year?: string; keys?: string; done?: string[]; min?: number; max?: number; step?: number };
const type = computed(() => props.data.type);
const items = computed(() => (Array.isArray(props.data.items) ? props.data.items : []) as Item[]);
const field = (key: string) => typeof props.data[key] === 'string' ? props.data[key] : '';
const number = (value: number, digits = 2) => value.toLocaleString('es-ES', { maximumFractionDigits: digits, useGrouping: true });
function setItem(index: number, change: Record<string, unknown>, group?: string): void {
  if (!props.readonly) emit('change', { ...props.data, items: items.value.map((item, at) => at === index ? { ...item, ...change } : item) }, group);
}
const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0].toLocaleUpperCase('es')).join('');

// Gallery
const viewing = ref(false);
const picture = ref(0);
const movePicture = (step: number) => { picture.value = (picture.value + step + items.value.length) % items.value.length; };
const divider = ref(50);

const map = computed(() => mindMap(field('text'), field('title')));

// Timeline of bars: dates as days, so that every month keeps its own length.
const DAY = 86_400_000;
const day = (value = '') => Date.parse(value + 'T00:00:00Z') / DAY;
const plan = computed(() => {
  const bars = items.value.map((item) => { const [a, b] = [day(item.start), day(item.end || item.start)]; return { ...item, from: Math.min(a, b), to: Math.max(a, b) + 1 }; }).filter((item) => Number.isFinite(item.from) && Number.isFinite(item.to));
  if (!bars.length) return null;
  const [from, to] = [Math.min(...bars.map((bar) => bar.from)), Math.max(...bars.map((bar) => bar.to))];
  const place = (at: number) => (at - from) / (to - from) * 100;
  const date = (at: number, options: Intl.DateTimeFormatOptions) => new Date(at * DAY).toLocaleDateString('es-ES', { timeZone: 'UTC', ...options });
  const ticks: { at: number; label: string }[] = [];
  if (to - from > 62) {
    const start = new Date(from * DAY);
    const months = (to - from) / 30.4;
    const step = Math.max(1, Math.ceil(months / 7));
    for (let month = start.getUTCMonth() + (start.getUTCDate() > 1 ? 1 : 0); ; month += step) {
      const at = Date.UTC(start.getUTCFullYear(), month, 1) / DAY;
      if (at >= to) break;
      ticks.push({ at: place(at), label: date(at, months > 18 ? { month: 'short', year: '2-digit' } : { month: 'short' }) });
    }
  } else for (let at = from, step = Math.max(1, Math.ceil((to - from) / 6)); at < to; at += step) ticks.push({ at: place(at), label: date(at, { day: 'numeric', month: 'short' }) });
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY + .5;
  return { ticks, today: today > from && today < to ? place(today) : null, bars: bars.map((bar) => ({ ...bar, left: place(bar.from), width: place(bar.to) - place(bar.from), when: bar.to - bar.from === 1 ? date(bar.from, { day: 'numeric', month: 'short' }) : `${date(bar.from, { day: 'numeric', month: 'short' })} – ${date(bar.to - 1, { day: 'numeric', month: 'short' })}` })) };
});
const largest = computed(() => Math.max(1e-9, ...items.value.map((item) => item.value ?? 0)));
const kept = (index: number) => { const before = items.value[index - 1]?.value; return before ? `${number((items.value[index].value ?? 0) / before * 100, 0)} %` : ''; };

const wanted = ref('');
const fold = (value = '') => plainLine(value).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const terms = computed(() => items.value.filter((item) => !wanted.value.trim() || fold(`${item.title} ${item.text}`).includes(fold(wanted.value.trim()))).sort((left, right) => fold(left.title).localeCompare(fold(right.title), 'es')));

const results = computed(() => type.value === 'calculator' ? calculate(props.data) : []);
const amount = computed(() => Number(props.data.value ?? 0));
const goal = computed(() => Number(props.data.goal ?? 0));
const count = (step: number) => emit('change', { ...props.data, value: Math.round((amount.value + step) * 1e6) / 1e6 }, 'count');

const marks = computed(() => (Array.isArray(props.data.days) && props.data.days.length ? props.data.days : ['L', 'M', 'X', 'J', 'V', 'S', 'D']) as string[]);
const isDone = (item: Item, at: number) => Boolean(item.done?.includes(String(at + 1)));
const toggleDay = (index: number, at: number) => {
  const done = new Set(items.value[index].done?.filter(Boolean) ?? []);
  if (!done.delete(String(at + 1))) done.add(String(at + 1));
  setItem(index, { done: [...done].sort((left, right) => Number(left) - Number(right)) });
};
const achieved = (item: Item) => marks.value.filter((_, at) => isDone(item, at)).length;
</script>

<template>
  <TimerView v-if="type === 'timer'" :data="data" />
  <section v-else class="knote-c" :data-type="type" :data-style="data.style" :style="tint(data.color)">
    <strong v-if="data.title && !['mindmap', 'counter'].includes(type)" class="knote-c-title">{{ data.title }}</strong>

    <div v-if="type === 'pricing'" class="knote-c-pricing">
      <div v-for="(item, index) in items" :key="index" :data-featured="item.featured || undefined" :style="tint(item.color)">
        <span><strong>{{ item.title }}</strong><small v-if="item.featured">Recomendado</small></span>
        <p><b>{{ item.price }}</b><small v-if="item.period">{{ item.period }}</small></p><RichText block :text="item.text" />
        <ul v-if="item.points?.length"><li v-for="(point, at) in item.points" :key="at"><Icon :icon="Check" size="xs" /><RichText :text="point" /></li></ul>
        <a v-if="item.url" class="knote-c-button" data-style="soft" v-bind="linkTarget(item.url)">{{ item.action || 'Elegir' }}</a>
      </div>
    </div>

    <template v-else-if="type === 'gallery'">
      <div class="knote-c-gallery" :data-style="data.style ?? 'grid'"><button v-for="(item, index) in items" :key="index" type="button" :aria-label="`Ampliar ${item.title || `la imagen ${index + 1}`}`" @click="picture = index; viewing = true"><EntryImage v-if="item.image" :source="item.image" :alt="item.title" :token="token" /><small v-if="item.title">{{ item.title }}</small></button></div>
      <Modal :id="`${id}-viewer`" v-model="viewing" :title="items[picture]?.title || 'Imagen'" size="lg"><div class="knote-c-viewer" @keydown.left.prevent="movePicture(-1)" @keydown.right.prevent="movePicture(1)"><EntryImage v-if="items[picture]?.image" :source="items[picture].image!" :alt="items[picture].title" :token="token" /><footer v-if="items.length > 1"><Button variant="soft" color="neutral" size="sm" :prefix-icon="ChevronLeft" aria-label="Imagen anterior" @click="movePicture(-1)" /><span>{{ picture + 1 }} / {{ items.length }}</span><Button variant="soft" color="neutral" size="sm" :prefix-icon="ChevronRight" aria-label="Imagen siguiente" @click="movePicture(1)" /></footer></div></Modal>
    </template>

    <div v-else-if="type === 'beforeafter'" class="knote-c-beforeafter" :style="{ '--at': divider + '%' }">
      <EntryImage v-if="data.before" :source="field('before')" :alt="field('beforeLabel') || 'Antes'" :token="token" /><div><EntryImage v-if="data.after" :source="field('after')" :alt="field('afterLabel') || 'Después'" :token="token" /></div>
      <small>{{ data.beforeLabel || 'Antes' }}</small><small>{{ data.afterLabel || 'Después' }}</small><i aria-hidden="true"><Icon :icon="ChevronLeft" size="xs" /><Icon :icon="ChevronRight" size="xs" /></i>
      <input v-model.number="divider" type="range" min="0" max="100" aria-label="Cuánto se ve de cada imagen">
    </div>

    <ul v-else-if="type === 'people'" class="knote-c-people"><li v-for="(item, index) in items" :key="index" :style="tint(item.color)"><span class="knote-c-face"><EntryImage v-if="item.image" :source="item.image" :alt="item.title" :token="token" /><template v-else>{{ initials(item.title) }}</template></span><div><component :is="item.url ? 'a' : 'span'" v-bind="item.url ? linkTarget(item.url) : {}"><strong>{{ item.title }}</strong></component><small v-if="item.role">{{ item.role }}</small><RichText block :text="item.text" /></div></li></ul>

    <ol v-else-if="type === 'flow'" class="knote-c-flow" :data-style="data.style ?? 'row'"><li v-for="(item, index) in items" :key="index" :style="tint(item.color)"><i v-if="index" aria-hidden="true"><Icon :icon="ArrowRight" size="sm" /><Icon :icon="ArrowDown" size="sm" /></i><div><Icon v-if="iconOf(item.icon)" :icon="iconOf(item.icon)!" size="sm" /><strong><RichText :text="item.title" /></strong><RichText block :text="item.text" /></div></li></ol>

    <div v-else-if="type === 'mindmap'" class="knote-c-mindmap" tabindex="0" role="group" :aria-label="'Mapa mental: ' + (map?.name ?? '')"><template v-if="map"><strong><RichText :text="map.name" /></strong><MindBranch :branches="map.children" /></template></div>

    <div v-else-if="type === 'matrix'" class="knote-c-matrix" :data-axes="data.x || data.y ? '' : undefined">
      <small v-if="data.y" data-axis="y">{{ data.y }}</small>
      <div><div v-for="(item, index) in items" :key="index" :style="tint(item.color)"><strong>{{ item.title }}</strong><ul v-if="item.points?.length"><li v-for="(point, at) in item.points" :key="at"><i /><RichText :text="point" /></li></ul></div></div>
      <small v-if="data.x" data-axis="x">{{ data.x }}</small>
    </div>

    <div v-else-if="type === 'gantt'" class="knote-c-gantt"><template v-if="plan">
      <div aria-hidden="true"><span v-for="tick in plan.ticks" :key="tick.at" :style="{ left: tick.at + '%' }">{{ tick.label }}</span></div>
      <ul><li v-for="(bar, index) in plan.bars" :key="index" :title="`${bar.title}: ${bar.when}`"><span><b>{{ bar.title }}</b><small>{{ bar.when }}</small></span><span><i v-for="tick in plan.ticks" :key="tick.at" :style="{ left: tick.at + '%' }" /><em v-if="plan.today !== null" :style="{ left: plan.today + '%' }" /><span :style="{ ...tint(bar.color), left: bar.left + '%', width: bar.width + '%' }" /></span></li></ul>
    </template><p v-else class="knote-c-empty">Añade fechas para ver el cronograma.</p></div>

    <ol v-else-if="type === 'funnel'" class="knote-c-funnel"><li v-for="(item, index) in items" :key="index" :title="`${item.title}: ${number(item.value ?? 0)}`"><span>{{ item.title }}</span><i :style="{ '--share': (item.value ?? 0) / largest * 100 + '%' }" /><b>{{ number(item.value ?? 0) }}<small v-if="data.unit"> {{ data.unit }}</small></b><small>{{ kept(index) }}</small></li></ol>

    <div v-else-if="type === 'glossary'" class="knote-c-glossary"><Input v-if="items.length > 4" :id="`${id}-search`" v-model="wanted" label="Buscar un término" placeholder="Buscar un término" variant="surface" size="sm" autocomplete="off" /><dl><div v-for="(item, index) in terms" :key="index"><dt>{{ item.title }}</dt><dd><RichText block :text="item.text" /></dd></div></dl><p v-if="!terms.length" class="knote-c-empty">No hay ningún término así.</p></div>

    <ol v-else-if="type === 'sources'" class="knote-c-sources"><li v-for="(item, index) in items" :key="index"><span><template v-if="item.author">{{ item.author }}</template><template v-if="item.year"> ({{ item.year }})</template><template v-if="item.author || item.year">. </template><a v-if="item.url" v-bind="linkTarget(item.url)">{{ item.title }}<Icon :icon="ExternalLink" size="xs" /></a><b v-else>{{ item.title }}</b></span><small v-if="item.url">{{ siteOf(item.url) }}</small><RichText block :text="item.text" /></li></ol>

    <div v-else-if="type === 'calculator'" class="knote-c-calculator">
      <div><template v-for="(item, index) in items" :key="index"><Slider v-if="item.min !== undefined && item.max !== undefined && item.max > item.min" :id="`${id}-value-${index}`" :label="item.title ?? ''" size="sm" :min="item.min" :max="item.max" :step="item.step ?? 1" :disabled="readonly" :format-value="(value) => `${number(value)} ${item.unit ?? ''}`" :model-value="Math.min(item.max, Math.max(item.min, item.value ?? 0))" @update:model-value="setItem(index, { value: Number($event) }, `value-${index}`)" /><Input v-else :id="`${id}-value-${index}`" :label="`${item.title}${item.unit ? ` (${item.unit})` : ''}`" type="number" step="any" variant="surface" autocomplete="off" :disabled="readonly" :model-value="String(item.value ?? 0)" @update:model-value="setItem(index, { value: Number($event) || 0 }, `value-${index}`)" /></template></div>
      <dl aria-live="polite"><div v-for="(result, index) in results" :key="index" :data-wrong="result.problem ? '' : undefined"><dt>{{ result.title }}</dt><dd>{{ result.problem ?? result.text }}</dd></div></dl>
    </div>

    <div v-else-if="type === 'counter'" class="knote-c-counter">
      <span><strong>{{ data.title }}</strong><small v-if="goal">{{ amount >= goal ? 'Objetivo cumplido' : `Faltan ${number(goal - amount)}` }}</small></span>
      <Button variant="soft" color="neutral" size="sm" :prefix-icon="Minus" aria-label="Quitar" :disabled="readonly" @click="count(-Number(data.step ?? 1))" /><b aria-live="polite">{{ number(amount) }}<small v-if="data.unit"> {{ data.unit }}</small></b><Button variant="soft" color="neutral" size="sm" :prefix-icon="Plus" aria-label="Añadir" :disabled="readonly" @click="count(Number(data.step ?? 1))" />
      <span v-if="goal" class="knote-c-bar" :style="{ '--share': Math.min(100, Math.max(0, amount / goal * 100)) + '%' }" />
    </div>

    <div v-else-if="type === 'habits'" class="knote-c-habits" tabindex="0" role="group" :aria-label="field('title') || 'Hábitos'">
      <table><thead><tr><th scope="col"><span class="sr-only">Hábito</span></th><th v-for="(mark, at) in marks" :key="at" scope="col">{{ mark }}</th><th scope="col"><span class="sr-only">Hechos</span></th></tr></thead><tbody><tr v-for="(item, index) in items" :key="index" :style="tint(item.color)"><th scope="row">{{ item.title }}</th><td v-for="(mark, at) in marks" :key="at"><button type="button" role="checkbox" :aria-checked="isDone(item, at)" :aria-label="`${item.title}, ${mark}`" :disabled="readonly" @click="toggleDay(index, at)"><Icon v-if="isDone(item, at)" :icon="Check" size="xs" /></button></td><td>{{ achieved(item) }}/{{ marks.length }}</td></tr></tbody></table>
      <Button v-if="!readonly && items.some((item) => achieved(item))" size="sm" variant="soft" color="neutral" :prefix-icon="RotateCcw" @click="emit('change', { ...data, items: items.map((item) => ({ ...item, done: undefined })) })">Empezar de nuevo</Button>
    </div>

    <dl v-else-if="type === 'shortcuts'" class="knote-c-shortcuts"><div v-for="(item, index) in items" :key="index"><dt>{{ item.title }}</dt><dd><kbd v-for="(key, at) in (item.keys ?? '').split('+').map((part) => part.trim()).filter(Boolean)" :key="at">{{ key }}</kbd></dd></div></dl>
  </section>
</template>
