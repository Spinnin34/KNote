<script setup lang="ts">
import { computed, type Component } from 'vue';
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter, AlignStartHorizontal, AlignStartVertical,
  AlignVerticalDistributeCenter, ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, Check, Copy, Crop, Group, Link, Spline, TextAlignCenter, TextAlignEnd,
  TextAlignStart, Trash2, Ungroup, X,
} from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Slider from '@/components/ui/Slider.vue';
import type { BoardControl, BoardControls } from '@/lib/board-controls';
import { seenOnDark } from '@/lib/whiteboard-colors';
import BoardColors, { type ColorTarget } from './BoardColors.vue';
import BoardGlyph, { GLYPHS, type GlyphName } from './BoardGlyph.vue';

export type Arrowhead = 'arrow' | 'triangle' | 'circle' | 'bar' | null;
export type InspectorAction = 'duplicate' | 'delete' | 'link';
const props = defineProps<{
  title: string; controls: BoardControls; selected: boolean; single: boolean;
  stroke: string; fill: string; opacity: number; canStroke: boolean; canFill: boolean;
  /** Start and end of the arrow; undefined when there is no arrow. */
  heads?: readonly [string | null, string | null]; titleFont: boolean;
  dark: boolean; recent: readonly string[]; strokes: readonly (readonly [string, string])[]; fills: readonly (readonly [string, string])[];
}>();
const emit = defineEmits<{
  use: [control: BoardControl];
  pick: [target: ColorTarget, color: string, trying: boolean];
  colorsClosed: [];
  opacity: [value: number, trying: boolean];
  head: [side: 'start' | 'end', head: Arrowhead];
  titleFont: [];
  action: [action: InspectorAction];
  close: [];
}>();

interface Option { id: BoardControl; label: string; icon?: Component; text?: string; font?: string }
interface Row { label: string; options: Option[] }
const rows = (list: Row[]) => list.map(row => ({ ...row, options: row.options.filter(({ id }) => id in props.controls) })).filter(row => row.options.length);
const line = computed(() => rows([
  { label: 'Grosor', options: [{ id: 'width-1', label: 'Fino' }, { id: 'width-2', label: 'Medio' }, { id: 'width-3', label: 'Grueso' }] },
  { label: 'Línea', options: [{ id: 'line-solid', label: 'Continua' }, { id: 'line-dashed', label: 'Discontinua' }, { id: 'line-dotted', label: 'Punteada' }] },
  { label: 'Acabado', options: [{ id: 'rough-0', label: 'Limpio' }, { id: 'rough-1', label: 'A mano' }, { id: 'rough-2', label: 'Boceto' }] },
  { label: 'Esquinas', options: [{ id: 'edge-sharp', label: 'Rectas' }, { id: 'edge-round', label: 'Redondeadas' }] },
  { label: 'Recorrido', options: [{ id: 'arrow-sharp', label: 'Recta' }, { id: 'arrow-round', label: 'Curva' }, { id: 'arrow-elbow', label: 'En ángulo' }] },
]));
const fillRow = computed(() => rows([
  { label: 'Trama', options: [{ id: 'fill-solid', label: 'Liso' }, { id: 'fill-hachure', label: 'Rayado' }, { id: 'fill-cross', label: 'Cruzado' }] },
]));
const text = computed(() => rows([
  { label: 'Tamaño', options: [{ id: 'size-s', label: 'Pequeño', text: 'S' }, { id: 'size-m', label: 'Mediano', text: 'M' }, { id: 'size-l', label: 'Grande', text: 'L' }, { id: 'size-xl', label: 'Muy grande', text: 'XL' }] },
  { label: 'Alineación', options: [{ id: 'text-left', label: 'Texto a la izquierda', icon: TextAlignStart }, { id: 'text-center', label: 'Texto centrado', icon: TextAlignCenter }, { id: 'text-right', label: 'Texto a la derecha', icon: TextAlignEnd }] },
  { label: 'Altura', options: [{ id: 'text-top', label: 'Texto arriba', icon: AlignStartHorizontal }, { id: 'text-middle', label: 'Texto en medio', icon: AlignCenterHorizontal }, { id: 'text-bottom', label: 'Texto abajo', icon: AlignEndHorizontal }] },
]));
const fonts: Option[] = [
  { id: 'font-hand', label: 'A mano', font: 'Excalifont' }, { id: 'font-normal', label: 'Normal', font: 'Nunito' }, { id: 'font-code', label: 'Código', font: 'Comic Shanns' },
];
const order = computed(() => !props.selected ? [] : rows([
  { label: 'Capa', options: [{ id: 'layer-back', label: 'Enviar al fondo', icon: ArrowDownToLine }, { id: 'layer-down', label: 'Bajar una capa', icon: ArrowDown }, { id: 'layer-up', label: 'Subir una capa', icon: ArrowUp }, { id: 'layer-front', label: 'Traer al frente', icon: ArrowUpToLine }] },
  { label: 'Horizontal', options: [{ id: 'align-left', label: 'Alinear a la izquierda', icon: AlignStartVertical }, { id: 'align-center', label: 'Centrar en horizontal', icon: AlignCenterVertical }, { id: 'align-right', label: 'Alinear a la derecha', icon: AlignEndVertical }, { id: 'spread-across', label: 'Repartir en horizontal', icon: AlignHorizontalDistributeCenter }] },
  { label: 'Vertical', options: [{ id: 'align-top', label: 'Alinear arriba', icon: AlignStartHorizontal }, { id: 'align-middle', label: 'Centrar en vertical', icon: AlignCenterHorizontal }, { id: 'align-bottom', label: 'Alinear abajo', icon: AlignEndHorizontal }, { id: 'spread-down', label: 'Repartir en vertical', icon: AlignVerticalDistributeCenter }] },
]));
// The whole drag is one step to undo, and what counts is the last value the hand left.
let tried: number | undefined;
function tryOpacity(value: unknown) {
  tried = Number(value);
  emit('opacity', tried, true);
}
function settleOpacity() {
  if (tried !== undefined) emit('opacity', tried, false);
  tried = undefined;
}
const headOptions: readonly (readonly [Arrowhead, string, GlyphName])[] = [
  [null, 'Sin punta', 'head-none'], ['arrow', 'Flecha', 'head-arrow'], ['triangle', 'Triángulo', 'head-triangle'], ['circle', 'Círculo', 'head-circle'], ['bar', 'Barra', 'head-bar'],
];
const glyph = (id: string): GlyphName | undefined => id in GLYPHS ? id as GlyphName : undefined;
const look = (color: string) => props.dark ? seenOnDark(color) : color;
const colours = computed(() => ([
  { target: 'strokeColor' as const, label: props.canFill ? 'Trazo' : 'Color', now: props.stroke, picks: props.strokes, shown: props.canStroke },
  { target: 'backgroundColor' as const, label: 'Relleno', now: props.fill, picks: props.fills, shown: props.canFill },
]).filter(({ shown }) => shown));
</script>

<template>
  <aside class="board-inspector" aria-label="Propiedades">
    <header>
      <strong>{{ title }}</strong>
      <Button variant="soft" color="neutral" size="sm" aria-label="Cerrar propiedades" title="Cerrar" @click="emit('close')"><X aria-hidden="true" /></Button>
    </header>
    <div class="board-inspector-body" tabindex="-1">
      <section v-if="colours.length" aria-label="Color">
        <div v-for="{ target, label, now, picks } in colours" :key="target" class="board-row">
          <span>{{ label }}</span>
          <div class="board-picks" :data-target="target" role="group" :aria-label="label">
            <button v-for="[name, color] in picks" :key="color" type="button" :aria-label="name" :title="name" :aria-pressed="now === color"
              :class="{ 'is-empty': color === 'transparent' }" :style="{ '--ink': look(color) }" @click="emit('pick', target, color, false)">
              <Check v-if="now === color" aria-hidden="true" />
            </button>
            <BoardColors :id="target === 'strokeColor' ? 'board-colors-stroke' : 'board-colors-fill'" :only="target" :stroke="stroke" :fill="fill" fillable :dark="dark" :recent="recent"
              :common="picks.map(([, color]) => color)" @pick="(...pick) => emit('pick', ...pick)" @close="emit('colorsClosed')" />
          </div>
        </div>
        <div v-for="row in fillRow" :key="row.label" class="board-row">
          <span>{{ row.label }}</span>
          <div class="board-segment" role="group" :aria-label="row.label">
            <button v-for="option in row.options" :key="option.id" type="button" :aria-label="option.label" :title="option.label" :aria-pressed="controls[option.id]" @click="emit('use', option.id)">
              <BoardGlyph :name="glyph(option.id)!" />
            </button>
          </div>
        </div>
      </section>

      <section v-if="line.length || heads" aria-label="Trazo">
        <div v-for="row in line" :key="row.label" class="board-row">
          <span>{{ row.label }}</span>
          <div class="board-segment" role="group" :aria-label="row.label">
            <button v-for="option in row.options" :key="option.id" type="button" :aria-label="option.label" :title="option.label" :aria-pressed="controls[option.id]" @click="emit('use', option.id)">
              <BoardGlyph :name="glyph(option.id)!" />
            </button>
          </div>
        </div>
        <template v-if="heads">
          <div v-for="(side, index) in (['start', 'end'] as const)" :key="side" class="board-row">
            <span>{{ index ? 'Final' : 'Inicio' }}</span>
            <div class="board-segment" role="group" :aria-label="index ? 'Punta final' : 'Punta inicial'">
              <button v-for="[head, label, name] in headOptions" :key="label" type="button" :aria-label="label" :title="label" :aria-pressed="heads[index] === head" @click="emit('head', side, head)">
                <BoardGlyph :name="name" :flip="!index" />
              </button>
            </div>
          </div>
        </template>
      </section>

      <section v-if="text.length" aria-label="Texto">
        <div class="board-row">
          <span>Letra</span>
          <div class="board-segment" role="group" aria-label="Tipo de letra">
            <button v-for="{ id, label, font } in fonts" :key="id" type="button" class="board-font" :aria-label="label" :title="label" :aria-pressed="controls[id]" :style="{ fontFamily: `'${font}'` }" @click="emit('use', id)">Aa</button>
            <button type="button" class="board-font" aria-label="Titular" title="Titular" :aria-pressed="titleFont" style="font-family: 'Lilita One'" @click="emit('titleFont')">Aa</button>
          </div>
        </div>
        <div v-for="row in text" :key="row.label" class="board-row">
          <span>{{ row.label }}</span>
          <div class="board-segment" role="group" :aria-label="row.label">
            <button v-for="option in row.options" :key="option.id" type="button" :aria-label="option.label" :title="option.label" :aria-pressed="controls[option.id]" @click="emit('use', option.id)">
              <component :is="option.icon" v-if="option.icon" aria-hidden="true" /><template v-else>{{ option.text }}</template>
            </button>
          </div>
        </div>
      </section>

      <section aria-label="Opacidad" @pointerup="settleOpacity" @keyup="settleOpacity" @focusout="settleOpacity">
        <div class="board-row board-opacity">
          <span>Opacidad</span>
          <Slider id="board-opacity" label="Opacidad" :show-label="false" :show-value="false" size="sm" :step="5" :model-value="opacity" @update:model-value="tryOpacity" />
          <output>{{ opacity }}%</output>
        </div>
      </section>

      <section v-if="order.length" aria-label="Organizar">
        <div v-for="row in order" :key="row.label" class="board-row">
          <span>{{ row.label }}</span>
          <div class="board-segment is-actions" role="group" :aria-label="row.label">
            <button v-for="option in row.options" :key="option.id" type="button" :aria-label="option.label" :title="option.label" @click="emit('use', option.id)">
              <component :is="option.icon" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    </div>
    <footer v-if="selected">
      <Button v-if="'crop' in controls" variant="soft" color="neutral" size="sm" @click="emit('use', 'crop')"><Crop aria-hidden="true" />Recortar</Button>
      <Button v-if="'points' in controls" variant="soft" color="neutral" size="sm" @click="emit('use', 'points')"><Spline aria-hidden="true" />Puntos</Button>
      <Button v-if="'group' in controls" variant="soft" color="neutral" size="sm" @click="emit('use', 'group')"><Group aria-hidden="true" />Agrupar</Button>
      <Button v-if="'ungroup' in controls" variant="soft" color="neutral" size="sm" @click="emit('use', 'ungroup')"><Ungroup aria-hidden="true" />Separar</Button>
      <Button v-if="single" variant="soft" color="neutral" size="sm" @click="emit('action', 'link')"><Link aria-hidden="true" />Enlace</Button>
      <Button variant="soft" color="neutral" size="sm" @click="emit('action', 'duplicate')"><Copy aria-hidden="true" />Duplicar</Button>
      <Button variant="soft" color="neutral" size="sm" class="board-delete" @click="emit('action', 'delete')"><Trash2 aria-hidden="true" />Eliminar</Button>
    </footer>
  </aside>
</template>

<style>
.board-inspector {
  position: absolute; z-index: 3; top: var(--board-gap); right: var(--board-gap); display: flex; flex-direction: column;
  width: 15.25rem; max-height: calc(100% - 2 * var(--board-gap) - 3.3rem); border: 1px solid var(--board-island-border); border-radius: .9rem;
  background: var(--board-island-bg); box-shadow: var(--board-island-shadow); color: var(--balsa-role-foreground); overflow: hidden;
}
.board-inspector > header { display: flex; align-items: center; justify-content: space-between; gap: .5rem; min-height: 2.35rem; padding: 0 .3rem 0 .8rem; border-bottom: 1px solid var(--board-island-border); }
.board-inspector > header strong { overflow: hidden; font-size: .8rem; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.board-stage .board-inspector > header [data-balsa="button"] { width: 1.75rem; height: 1.75rem; }
.board-inspector-body { min-height: 0; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: none; }
.board-inspector section { display: grid; gap: .28rem; padding: .55rem .6rem .55rem .8rem; }
.board-inspector section + section { border-top: 1px solid var(--board-island-border); }
.board-row { display: grid; grid-template-columns: 4.1rem minmax(0, 1fr); align-items: center; gap: .35rem; min-height: 1.75rem; }
.board-row > span { overflow: hidden; color: var(--balsa-role-secondary); font-size: .74rem; text-overflow: ellipsis; white-space: nowrap; }
.board-segment { display: flex; gap: .1rem; padding: .12rem; border-radius: .52rem; background: color-mix(in oklab, var(--balsa-role-foreground) 6%, transparent); }
.board-segment button {
  display: grid; flex: 1; min-width: 0; height: 1.5rem; place-items: center; padding: 0; border: 0; border-radius: .42rem; background: transparent;
  color: color-mix(in oklab, var(--balsa-role-foreground) 62%, transparent); font-family: inherit; font-size: .72rem; font-weight: 560; line-height: 1; cursor: pointer; transition: background-color 120ms ease, color 120ms ease;
}
.board-segment button:hover { color: var(--balsa-role-foreground); }
.board-segment.is-actions button:hover { background: color-mix(in oklab, var(--balsa-role-foreground) 10%, transparent); }
.board-segment button[aria-pressed="true"] { background: color-mix(in oklab, var(--balsa-role-foreground) 18%, transparent); color: var(--balsa-role-foreground); }
.board-segment .board-font { font-size: .88rem; font-weight: 400; }
.board-stage .board-segment button svg { width: 1rem !important; height: 1rem !important; }
.board-picks { display: flex; align-items: center; justify-content: space-between; padding-inline: .2rem; }
.board-picks > button {
  position: relative; display: grid; width: 1rem; height: 1rem; flex: none; place-items: center; padding: 0; border: 0; border-radius: 50%; background: var(--ink);
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--balsa-role-foreground) 20%, transparent); outline: 1.5px solid transparent; outline-offset: 2px; color: #fff; cursor: pointer; transition: outline-color 120ms ease;
}
/* The hand lands on the circle or right next to it. */
.board-picks > button::after { content: ""; position: absolute; inset: -.3rem -.17rem; }
.board-picks > button:hover { outline-color: color-mix(in oklab, var(--balsa-role-foreground) 40%, transparent); }
.board-picks > button[aria-pressed="true"] { outline-color: var(--balsa-role-foreground); }
.board-stage .board-picks > button svg { width: .66rem !important; height: .66rem !important; stroke-width: 3.4; }
/* On the dark board the lines are seen light and the fills dark. */
.board-picks[data-target="strokeColor"] > button { color: #111; }
.board-picks > .is-empty { background: linear-gradient(135deg, transparent 46%, var(--knote-red) 47% 53%, transparent 54%); }
.board-stage .board-picks .is-empty svg { display: none; }
.board-stage .board-picks [id^="board-colors"][id$="-trigger"] { width: 1rem; height: 1rem; min-height: 0; padding: 0; border: 0; border-radius: 50%; background: transparent; }
.board-picks .board-colors-wheel { width: 1rem; height: 1rem; }
.board-opacity { grid-template-columns: 4.1rem minmax(0, 1fr) 2.3rem; column-gap: .55rem; }
.board-opacity [data-balsa="slider"] > div { height: 1.75rem; }
.board-opacity output { font-size: .74rem; font-variant-numeric: tabular-nums; text-align: end; }
.board-inspector > footer { display: grid; grid-template-columns: repeat(auto-fit, minmax(3.2rem, 1fr)); gap: .1rem; padding: .25rem; border-top: 1px solid var(--board-island-border); }
.board-stage .board-inspector > footer [data-balsa="button"] { display: grid; width: auto; height: auto; justify-items: center; gap: .22rem; padding: .38rem 0 .32rem !important; font-size: .66rem; font-weight: 500; }
.board-inspector button:focus-visible { outline: 2px solid color-mix(in oklab, var(--balsa-role-foreground) 60%, transparent); outline-offset: 1px; }
.board-inspector-enter-active { transition: opacity 180ms ease, transform 240ms var(--ease-out); }
.board-inspector-leave-active { transition: opacity 120ms ease, transform 140ms ease-in; }
.board-inspector-enter-from, .board-inspector-leave-to { opacity: 0; transform: translateX(10px); }

/* Phones: a sheet over the action bar, with room for fingers. */
.board-stage:has(.excalidraw--mobile) .board-inspector { top: auto; right: var(--board-gap); bottom: var(--board-edge); left: var(--board-gap); width: auto; max-width: 32rem; margin-inline: auto; max-height: min(26rem, calc(100% - var(--board-edge) - .5rem)); }
.board-stage:has(.excalidraw--mobile) :is(.board-inspector-enter-from, .board-inspector-leave-to) { transform: translateY(12px); }
.board-stage:has(.excalidraw--mobile) .board-segment button { height: 2.35rem; }
.board-stage:has(.excalidraw--mobile) .board-picks > button { width: 1.75rem; height: 1.75rem; }
.board-stage:has(.excalidraw--mobile) .board-picks :is(.board-colors-wheel, [id^="board-colors"][id$="-trigger"]) { width: 1.75rem; height: 1.75rem; }
.board-stage:has(.excalidraw--mobile) .board-inspector section { gap: .45rem; }
.board-stage:has(.excalidraw--mobile) .board-inspector > footer [data-balsa="button"] { width: auto !important; height: auto !important; }
.board-stage:has(.excalidraw--mobile) .board-inspector > header [data-balsa="button"] { width: 2.25rem !important; height: 2.25rem !important; }
.board-stage:has(.excalidraw--mobile) .board-row { grid-template-columns: 5.2rem minmax(0, 1fr); }
.board-stage:has(.excalidraw--mobile) .board-opacity { grid-template-columns: 5.2rem minmax(0, 1fr) 2.6rem; }
</style>
