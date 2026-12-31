<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowUpRight, Check, ChevronDown, ExternalLink, File, Folder, Play, Star, TrendingDown, TrendingUp, X } from '@lucide/vue';
import RibbedGlass from '@/components/home/RibbedGlass.vue';
import Icon from '@/components/ui/Icon.vue';
import EntryImage from '@/components/workspace/database/EntryImage.vue';
import type { ComponentData, Piece } from '@/domain/components/catalog';
import ExamView from './ExamView.vue';
import FieldView from './FieldView.vue';
import FlashcardsView from './FlashcardsView.vue';
import MoreView from './MoreView.vue';
import PieceView from './PieceView.vue';
import QuestionView from './QuestionView.vue';
import RichText from './RichText.vue';
import SmallChart from './SmallChart.vue';
import { iconOf, linkTarget, siteOf, tint, videoFrame, type ExamPlace, type ExamSummary } from './tools';

const props = defineProps<{ id: string; data: ComponentData; readonly?: boolean; token?: string; place?: ExamPlace; summary?: ExamSummary }>();
const emit = defineEmits<{ change: [data: ComponentData, group?: string]; grade: []; retry: [failed?: boolean] }>();

type Item = { title?: string; text?: string; icon?: string; color?: string; image?: string; url?: string; value?: string | number; max?: number; unit?: string; date?: string; done?: boolean; change?: string; trend?: string; mark?: string; points?: string[]; style?: string; day?: string; time?: string };
const MORE = new Set(['pricing', 'gallery', 'beforeafter', 'people', 'flow', 'mindmap', 'matrix', 'shortcuts', 'sources', 'gantt', 'funnel', 'calculator', 'counter', 'habits', 'timer', 'glossary']);
const type = computed(() => props.data.type);
const items = computed(() => (Array.isArray(props.data.items) ? props.data.items : []) as Item[]);
const field = (key: string) => typeof props.data[key] === 'string' ? props.data[key] : '';
function setItem(index: number, change: Record<string, unknown>): void {
  if (!props.readonly) emit('change', { ...props.data, items: items.value.map((item, at) => at === index ? { ...item, ...change } : item) });
}

const tab = ref(0);
const activeTab = computed(() => Math.min(tab.value, Math.max(0, items.value.length - 1)));
function moveTab(event: KeyboardEvent, step: number): void {
  const count = items.value.length;
  tab.value = (activeTab.value + step + count) % count;
  (event.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLElement>('[role="tab"]')[tab.value]?.focus();
}

const playing = ref(false);
const frame = computed(() => videoFrame(field('url')));
const cover = computed(() => { const id = /embed\/([\w-]{11})/.exec(frame.value ?? '')?.[1]; return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : ''; });

const share = (item: Item) => Math.min(100, Math.max(0, Number(item.value ?? 0) / Number(item.max ?? 100) * 100));
const amount = (item: Item) => item.max || item.unit ? `${Number(item.value ?? 0).toLocaleString('es-ES')}${item.max ? ` / ${item.max.toLocaleString('es-ES')}` : ''}${item.unit ? ` ${item.unit}` : ''}` : `${Math.round(share(item))} %`;

/** The last values of a figure, as the points of a small line. */
function trail(item: Item): string {
  const values = (item.points ?? []).map((value) => Number(value.replace(',', '.'))).filter(Number.isFinite);
  if (values.length < 2) return '';
  const [low, high] = [Math.min(...values), Math.max(...values)];
  return values.map((value, index) => `${(index / (values.length - 1) * 100).toFixed(1)},${(22 - (high > low ? (value - low) / (high - low) : .5) * 20).toFixed(1)}`).join(' ');
}
const days = computed(() => {
  const [year, month, day] = field('date').split('-').map(Number);
  if (!year) return null;
  const now = new Date();
  return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
});
const dateText = computed(() => field('date') ? new Date(field('date') + 'T12:00:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '');

const branches = computed(() => field('text').split('\n').filter((line) => line.trim()).map((line) => {
  const [, name, note] = /^(.*?)(?:\s+#\s+(.*))?$/.exec(line.trim())!;
  return { level: Math.floor(line.replace(/\t/g, '  ').search(/\S/) / 2), name: name.replace(/\/$/, ''), folder: name.endsWith('/'), note };
}));
const timetable = computed(() => {
  const columns = [...new Set(items.value.map((item) => item.day ?? ''))];
  const rows = [...new Set(items.value.map((item) => item.time ?? ''))].sort((left, right) => left.localeCompare(right, 'es', { numeric: true }));
  return { columns, rows, at: (day: string, time: string) => items.value.filter((item) => item.day === day && item.time === time) };
});
const copied = ref('');
async function copy(color: string): Promise<void> {
  try { await navigator.clipboard.writeText(color); copied.value = color; window.setTimeout(() => { if (copied.value === color) copied.value = ''; }, 1400); } catch { /* Some browsers do not let pages write to the clipboard. */ }
}
</script>

<template>
  <QuestionView v-if="type === 'question'" :id="id" :data="data" :readonly="readonly" :token="token" :place="place" @change="(next, group) => emit('change', next, group)" />
  <ExamView v-else-if="type === 'exam'" :id="id" :data="data" :readonly="readonly" :summary="summary" @change="(next, group) => emit('change', next, group)" @grade="emit('grade')" @retry="emit('retry', $event)" />
  <FlashcardsView v-else-if="type === 'flashcards'" :data="data" :readonly="readonly" @change="emit('change', $event)" />
  <FieldView v-else-if="type === 'field'" :id="id" :data="data" :readonly="readonly" @change="(next, group) => emit('change', next, group)" />
  <MoreView v-else-if="MORE.has(type)" :id="id" :data="data" :readonly="readonly" :token="token" @change="(next, group) => emit('change', next, group)" />
  <SmallChart v-else-if="type === 'chart'" :data="data" />
  <div v-else-if="type === 'custom'" class="knote-pieces"><PieceView :pieces="(data.content as Piece[] | undefined) ?? []" :token="token" /></div>

  <header v-else-if="type === 'banner'" class="knote-c-banner" :data-align="data.align" :data-picture="data.image ? '' : undefined" :style="tint(data.color)">
    <EntryImage v-if="data.image" :source="field('image')" :token="token" />
    <RibbedGlass v-else :tone="field('color') || undefined" />
    <div><span v-if="iconOf(data.icon)" class="knote-c-glyph"><Icon :icon="iconOf(data.icon)!" size="lg" /></span><small v-if="data.label">{{ data.label }}</small><strong>{{ data.title }}</strong><RichText block :text="field('text')" /></div>
  </header>

  <figure v-else-if="type === 'quote'" class="knote-c-quote" :style="tint(data.color)">
    <blockquote><RichText block :text="field('text')" /></blockquote>
    <figcaption v-if="data.author || data.role || data.image"><EntryImage v-if="data.image" :source="field('image')" :token="token" /><span><strong>{{ data.author }}</strong><small v-if="data.role">{{ data.role }}</small></span></figcaption>
  </figure>

  <a v-else-if="type === 'bookmark'" class="knote-c-bookmark" :style="tint(data.color)" v-bind="linkTarget(field('url'))">
    <span><strong><Icon v-if="iconOf(data.icon)" :icon="iconOf(data.icon)!" size="sm" />{{ data.title }}</strong><RichText :text="field('text')" /><small>{{ siteOf(field('url')) }}<Icon :icon="ExternalLink" size="xs" /></small></span>
    <EntryImage v-if="data.image" :source="field('image')" :token="token" />
  </a>

  <figure v-else-if="type === 'video'" class="knote-c-video">
    <iframe v-if="playing && frame" :src="frame" :title="field('title') || 'Vídeo'" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" />
    <button v-else-if="frame" type="button" :aria-label="'Reproducir ' + (field('title') || 'el vídeo')" @click="playing = true"><img v-if="cover" :src="cover" alt="" loading="lazy" referrerpolicy="no-referrer"><i><Icon :icon="Play" size="lg" /></i></button>
    <a v-else class="knote-c-link" v-bind="linkTarget(field('url'))">Abrir el vídeo en {{ siteOf(field('url')) }}</a>
    <figcaption v-if="data.title">{{ data.title }}</figcaption>
  </figure>

  <div v-else-if="type === 'countdown'" class="knote-c-countdown" :style="tint(data.color)">
    <span class="knote-c-days"><b>{{ days === null ? '—' : Math.abs(days) }}</b><small>{{ Math.abs(days ?? 0) === 1 ? 'día' : 'días' }}</small></span>
    <span><strong><Icon v-if="iconOf(data.icon)" :icon="iconOf(data.icon)!" size="sm" />{{ data.title }}</strong><small>{{ days === 0 ? 'Es hoy' : days !== null && days < 0 ? 'Ya pasó' : 'Faltan' }} · {{ dateText }}</small></span>
  </div>

  <div v-else-if="type === 'tabs'" class="knote-c-tabs">
    <div role="tablist">
      <button v-for="(item, index) in items" :id="`${id}-tab-${index}`" :key="index" type="button" role="tab" :aria-selected="index === activeTab" :aria-controls="`${id}-panel`" :tabindex="index === activeTab ? 0 : -1" @click="tab = index" @keydown.left.prevent="moveTab($event, -1)" @keydown.right.prevent="moveTab($event, 1)">{{ item.title }}</button>
    </div>
    <div :id="`${id}-panel`" role="tabpanel" :aria-labelledby="`${id}-tab-${activeTab}`"><RichText block :text="items[activeTab]?.text" /></div>
  </div>

  <section v-else class="knote-c" :data-type="type" :data-style="data.style" :style="tint(data.color)">
    <strong v-if="data.title" class="knote-c-title">{{ data.title }}</strong>

    <ol v-if="type === 'steps'" class="knote-c-steps">
      <li v-for="(item, index) in items" :key="index" :data-done="item.done || undefined">
        <button v-if="data.style === 'checks'" type="button" role="checkbox" :aria-checked="Boolean(item.done)" :aria-label="item.title" :disabled="readonly" class="knote-c-mark" @click="setItem(index, { done: !item.done })"><Icon v-if="item.done" :icon="Check" size="xs" /></button>
        <span v-else class="knote-c-mark" aria-hidden="true">{{ data.style === 'dots' ? '' : index + 1 }}</span>
        <div><strong><RichText :text="item.title" /></strong><RichText block :text="item.text" /></div>
      </li>
    </ol>

    <ol v-else-if="type === 'timeline'" class="knote-c-timeline">
      <li v-for="(item, index) in items" :key="index" :style="tint(item.color)">
        <span class="knote-c-node"><Icon v-if="iconOf(item.icon)" :icon="iconOf(item.icon)!" size="xs" /></span><small v-if="item.date">{{ item.date }}</small><strong><RichText :text="item.title" /></strong><RichText block :text="item.text" />
      </li>
    </ol>

    <div v-else-if="type === 'cards'" class="knote-c-cards" :style="{ '--columns': Number(data.columns ?? 3) }">
      <component :is="item.url ? 'a' : 'div'" v-for="(item, index) in items" :key="index" :style="tint(item.color)" v-bind="item.url ? linkTarget(item.url) : {}">
        <EntryImage v-if="item.image" :source="item.image" :token="token" />
        <span v-if="iconOf(item.icon)" class="knote-c-glyph"><Icon :icon="iconOf(item.icon)!" size="sm" /></span>
        <strong>{{ item.title }}<Icon v-if="item.url" :icon="ArrowUpRight" size="xs" /></strong><RichText block :text="item.text" />
      </component>
    </div>

    <div v-else-if="type === 'compare'" class="knote-c-compare">
      <div v-for="(item, index) in items" :key="index" :style="tint(item.color)"><strong>{{ item.title }}</strong>
        <ul><li v-for="(point, at) in item.points" :key="at"><Icon v-if="item.mark === 'check'" :icon="Check" size="xs" /><Icon v-else-if="item.mark === 'cross'" :icon="X" size="xs" /><i v-else /><RichText :text="point" /></li></ul>
      </div>
    </div>

    <div v-else-if="type === 'faq'" class="knote-c-faq">
      <details v-for="(item, index) in items" :key="index"><summary><RichText :text="item.title" /><Icon :icon="ChevronDown" size="sm" /></summary><RichText block :text="item.text" /></details>
    </div>

    <div v-else-if="type === 'buttons'" class="knote-c-buttons" :data-align="data.align">
      <a v-for="(item, index) in items" :key="index" class="knote-c-button" :data-style="item.style ?? 'soft'" :style="tint(item.color)" v-bind="linkTarget(item.url)"><Icon v-if="iconOf(item.icon)" :icon="iconOf(item.icon)!" size="sm" />{{ item.title }}</a>
    </div>

    <div v-else-if="type === 'badges'" class="knote-c-pills">
      <component :is="item.url ? 'a' : 'span'" v-for="(item, index) in items" :key="index" class="knote-c-pill" :style="tint(item.color)" v-bind="item.url ? linkTarget(item.url) : {}"><Icon v-if="iconOf(item.icon)" :icon="iconOf(item.icon)!" size="xs" /><span>{{ item.title }}</span><b v-if="item.value">{{ item.value }}</b></component>
    </div>

    <dl v-else-if="type === 'stats'" class="knote-c-stats">
      <div v-for="(item, index) in items" :key="index" :style="tint(item.color)"><dt><Icon v-if="iconOf(item.icon)" :icon="iconOf(item.icon)!" size="xs" />{{ item.title }}</dt><dd>{{ item.value }}</dd><dd v-if="item.change" class="knote-c-change" :data-trend="item.trend"><Icon v-if="item.trend === 'up' || item.trend === 'down'" :icon="item.change.trim().startsWith('-') || item.change.trim().startsWith('−') ? TrendingDown : TrendingUp" size="xs" />{{ item.change }}</dd><svg v-if="trail(item)" viewBox="0 0 100 24" preserveAspectRatio="none" role="img" :aria-label="`Evolución: ${item.points?.join(', ')}`"><title>{{ item.points?.join(' · ') }}</title><polyline :points="trail(item)" /></svg></div>
    </dl>

    <div v-else-if="type === 'progress'" class="knote-c-progress" :data-style="data.style">
      <div v-for="(item, index) in items" :key="index" role="progressbar" :aria-label="item.title" :aria-valuenow="Math.round(share(item))" aria-valuemin="0" aria-valuemax="100" :style="{ ...tint(item.color ?? data.color), '--share': share(item) + '%' }">
        <template v-if="data.style === 'rings'"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5" pathLength="100" /><circle cx="18" cy="18" r="15.5" pathLength="100" :stroke-dasharray="`${share(item)} 100`" /></svg><b>{{ Math.round(share(item)) }}<small>%</small></b><span>{{ item.title }}</span><small v-if="item.max || item.unit">{{ amount(item) }}</small></template>
        <template v-else><span>{{ item.title }}</span><small>{{ amount(item) }}</small><span class="knote-c-bar" /></template>
      </div>
    </div>

    <div v-else-if="type === 'rating'" class="knote-c-rating">
      <div v-for="(item, index) in items" :key="index"><span>{{ item.title }}</span>
        <span role="radiogroup" :aria-label="item.title"><button v-for="star in 5" :key="star" type="button" role="radio" :aria-checked="Number(item.value ?? 0) === star" :aria-label="`${star} de 5`" :disabled="readonly" :data-on="star <= Number(item.value ?? 0) || undefined" @click="setItem(index, { value: Number(item.value ?? 0) === star ? star - 1 : star })"><Icon :icon="Star" size="sm" /></button></span>
      </div>
    </div>

    <div v-else-if="type === 'schedule'" class="knote-c-schedule" tabindex="0" role="group" :aria-label="field('title') || 'Horario'">
      <table><thead><tr><th scope="col"><span class="sr-only">Hora</span></th><th v-for="day in timetable.columns" :key="day" scope="col">{{ day }}</th></tr></thead>
        <tbody><tr v-for="time in timetable.rows" :key="time"><th scope="row">{{ time }}</th><td v-for="day in timetable.columns" :key="day"><span v-for="(item, index) in timetable.at(day, time)" :key="index" :style="tint(item.color)"><b>{{ item.title }}</b><small v-if="item.text">{{ item.text }}</small></span></td></tr></tbody></table>
    </div>

    <ul v-else-if="type === 'tree'" class="knote-c-tree"><li v-for="(branch, index) in branches" :key="index" :style="{ '--level': branch.level }" :data-folder="branch.folder || undefined"><Icon :icon="branch.folder ? Folder : File" size="xs" /><span>{{ branch.name }}</span><small v-if="branch.note">{{ branch.note }}</small></li></ul>

    <div v-else-if="type === 'swatches'" class="knote-c-swatches"><button v-for="(item, index) in items" :key="index" type="button" :style="tint(item.color)" :aria-label="`Copiar ${item.title ?? ''} ${item.color}`" @click="copy(item.color ?? '')"><i /><strong v-if="item.title">{{ item.title }}</strong><small>{{ copied === item.color ? 'Copiado' : item.color }}</small></button></div>
  </section>
</template>
