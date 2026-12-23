<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Ban, Check } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import ColorPicker from '@/components/ui/ColorPicker.vue';
import Popup from '@/components/ui/Popup.vue';
import { BOARD_COLORS, colorForDark, isHex, seenOnDark } from '@/lib/whiteboard-colors';

export type ColorTarget = 'strokeColor' | 'backgroundColor';
const props = defineProps<{
  id?: string;
  /** Colors just this, without asking which of the two. */
  only?: ColorTarget;
  stroke: string; fill: string; fillable: boolean; dark: boolean; recent: readonly string[]; common: readonly string[];
}>();
const emit = defineEmits<{
  /** `trying` while a color is still being looked for, to keep it all as one step of the history. */
  pick: [target: ColorTarget, color: string, trying: boolean];
  close: [];
}>();
const open = ref(false);
const chosen = ref<ColorTarget>('strokeColor');
const target = computed<ColorTarget>(() => props.only ?? (props.fillable ? chosen.value : 'strokeColor'));
const current = computed(() => target.value === 'strokeColor' ? props.stroke : props.fill);
const shown = computed(() => props.only === 'backgroundColor' ? props.fill : props.stroke);
const special = computed(() => !props.common.includes(shown.value));
// Every sample looks as the color will look on the canvas.
const look = (color: string) => props.dark ? seenOnDark(color) : color;

// The picker stays where the hand left it, even if the canvas is not able to show that exact color.
const wanted = ref({ asked: '', kept: '' });
const own = computed({
  get: () => {
    if (wanted.value.kept === current.value) return wanted.value.asked;
    return isHex(current.value) ? look(current.value) : '#ffffff';
  },
  set: (asked: string) => {
    const kept = props.dark ? colorForDark(asked) : asked;
    wanted.value = { asked, kept };
    emit('pick', target.value, kept, true);
  },
});
watch(open, (value) => { if (!value) emit('close'); });
</script>

<template>
  <Popup :id="props.id ?? 'board-colors'" v-model="open" label="Más colores" side="bottom" align="center" size="sm" rounded="xl" class="board-colors">
    <template #trigger>
      <span class="board-colors-wheel" :class="{ 'is-current': special }" :style="special ? { '--ink': look(shown) } : undefined" title="Más colores" />
      <span class="sr-only">Más colores</span>
    </template>
    <div v-if="props.fillable && !props.only" class="board-colors-target" role="group" aria-label="Qué colorear">
      <Button v-for="[value, label] in ([['strokeColor', 'Trazo'], ['backgroundColor', 'Relleno']] as const)" :key="value"
        variant="soft" color="neutral" size="sm" :aria-pressed="target === value" @click="chosen = value">
        <span class="board-colors-dot" :class="{ 'is-empty': (value === 'strokeColor' ? props.stroke : props.fill) === 'transparent' }"
          :style="{ '--ink': look(value === 'strokeColor' ? props.stroke : props.fill) }" aria-hidden="true" />{{ label }}
      </Button>
    </div>
    <div class="board-colors-grid" role="group" aria-label="Paleta">
      <button v-for="{ name, color } in BOARD_COLORS" :key="color" type="button" :style="{ '--ink': look(color) }"
        :aria-label="name" :title="name" :aria-pressed="current === color" @click="emit('pick', target, color, false)">
        <Check v-if="current === color" aria-hidden="true" />
      </button>
    </div>
    <template v-if="props.recent.length">
      <p class="board-colors-title">Tus colores</p>
      <div class="board-colors-grid" role="group" aria-label="Tus colores">
        <button v-for="color in props.recent" :key="color" type="button" :style="{ '--ink': look(color) }"
          :aria-label="'Color ' + look(color)" :title="look(color).toUpperCase()" :aria-pressed="current === color" @click="emit('pick', target, color, false)">
          <Check v-if="current === color" aria-hidden="true" />
        </button>
      </div>
    </template>
    <div class="board-colors-own">
      <div><strong>Otro color</strong></div>
      <ColorPicker id="board-color-own" v-model="own" :label="target === 'strokeColor' ? 'Trazo' : 'Relleno'" accessible-label="Elegir cualquier color"
        label-position="inside" size="md" variant="glass" rounded="lg" />
    </div>
    <Button v-if="target === 'backgroundColor' && !props.only" variant="soft" color="neutral" size="sm" class="board-colors-none"
      :aria-pressed="current === 'transparent'" @click="emit('pick', target, 'transparent', false)">
      <Ban aria-hidden="true" />Sin relleno
    </Button>
  </Popup>
</template>

<style>
.board-style #board-colors-trigger {
  width: 2rem;
  height: 2rem;
  min-height: 0;
  padding: 0;
  border: 0;
  border-radius: .65rem;
  background: transparent;
}
.board-colors-wheel {
  width: 1.1rem;
  height: 1.1rem;
  border-radius: 50%;
  background: conic-gradient(#ff6b6b, #ffd43b, #69db7c, #3bc9db, #748ffc, #da77f2, #ff6b6b);
  outline: 1.5px solid transparent;
  outline-offset: 2px;
  transition: outline-color 140ms ease, transform 200ms var(--ease-spring);
}
.board-colors-wheel.is-current {
  background: radial-gradient(circle, var(--ink) 54%, transparent 57%), conic-gradient(#ff6b6b, #ffd43b, #69db7c, #3bc9db, #748ffc, #da77f2, #ff6b6b);
}
:is(.board-style, .board-picks) :is(button:hover, button[aria-expanded="true"]) > .board-colors-wheel, .board-colors-wheel.is-current { outline-color: color-mix(in oklab, var(--balsa-role-foreground) 75%, transparent); }
.board-style button:hover > .board-colors-wheel { transform: scale(1.14); }

.board-colors { display: grid; gap: .6rem; padding: .7rem; }
.board-colors-target { display: grid; grid-template-columns: 1fr 1fr; gap: .2rem; padding: .2rem; border-radius: .7rem; background: color-mix(in oklab, var(--balsa-role-foreground) 6%, transparent); }
.board-colors-target button { width: 100%; height: 2rem; justify-content: center; border-radius: .55rem; font-size: .82rem; background: transparent; box-shadow: none; }
.board-colors-target button[aria-pressed="true"] { background: color-mix(in oklab, var(--balsa-role-foreground) 14%, transparent); }
.board-colors-dot { flex: none; width: .85rem; height: .85rem; margin-inline-end: .4rem; border-radius: 50%; background: var(--ink); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--balsa-role-foreground) 30%, transparent); }
.board-colors-dot.is-empty { background: linear-gradient(135deg, transparent 44%, var(--balsa-role-destructive) 45% 55%, transparent 56%); }
.board-colors-grid { display: grid; grid-template-columns: repeat(12, 1fr); gap: .24rem; }
.board-colors-grid button {
  display: grid;
  place-items: center;
  aspect-ratio: 1;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--ink);
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--balsa-role-foreground) 18%, transparent);
  cursor: pointer;
  transition: transform 160ms var(--ease-spring);
}
.board-colors-grid button:hover { transform: scale(1.18); }
.board-colors-grid button:focus-visible { outline: 2px solid var(--balsa-role-foreground); outline-offset: 2px; }
.board-colors-grid button[aria-pressed="true"] { outline: 2px solid var(--balsa-role-foreground); outline-offset: 1.5px; }
.board-colors-grid svg { display: none; }
.board-colors-title { margin: 0 0 -.35rem; font-size: .72rem; font-weight: 600; color: var(--balsa-role-secondary); }
.board-colors-own { display: flex; align-items: center; justify-content: space-between; gap: .75rem; padding-top: .6rem; border-top: 1px solid var(--balsa-role-border); }
.board-colors-own strong { display: block; font-size: .8rem; font-weight: 600; }
.board-colors-own [data-balsa-color-picker-trigger] { width: 2.6rem; height: 1.7rem; }
.board-colors-own [data-balsa-color-picker-trigger] > span:not(.sr-only) { display: none; }
.board-colors-none { justify-content: center; gap: .4rem; }
@media (prefers-reduced-motion: reduce) { .board-colors-grid button, .board-colors-wheel { transition: none; } }
</style>
