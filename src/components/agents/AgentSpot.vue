<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import type { AgentBrand } from '@/domain/live/agents';
import AgentLogo from './AgentLogo.vue';
import { AGENT_COLORS } from './agent-logos';

/** The mark of the assistant travels to the last thing it touched, as the pointer of a person would. */
const props = defineProps<{ spot: { element: Element; name: string; brand: AgentBrand; turn: number } | null }>();
const place = ref<{ x: number; y: number } | null>(null);
let frame = 0;
let timer: number | undefined;
function stop(): void { cancelAnimationFrame(frame); window.clearTimeout(timer); place.value = null; }
function track(): void {
  const element = props.spot?.element;
  const box = element?.isConnected ? element.getBoundingClientRect() : null;
  if (!box || box.bottom < 0 || box.top > window.innerHeight) { stop(); return; }
  // Beside a paragraph, not over its words; under the name of a row or a card.
  const reach = element!.closest('.knote-block-editor') ? box.width - 110 : Math.min(box.width - 12, 220);
  const next = { x: Math.min(window.innerWidth - 132, Math.max(8, box.left + reach)), y: Math.min(window.innerHeight - 40, Math.max(8, box.bottom - 10)) };
  if (next.x !== place.value?.x || next.y !== place.value?.y) place.value = next;
  frame = requestAnimationFrame(track);
}
watch(() => props.spot?.turn, () => {
  cancelAnimationFrame(frame);
  window.clearTimeout(timer);
  if (!props.spot) { place.value = null; return; }
  track();
  timer = window.setTimeout(stop, 2_600);
});
onBeforeUnmount(stop);
</script>

<template>
  <Transition name="knote-agent-spot">
    <div v-if="spot && place" class="knote-agent-spot" :style="{ '--agent': AGENT_COLORS[spot.brand], transform: `translate3d(${place.x}px, ${place.y}px, 0)` }" aria-hidden="true"><div :key="spot.turn"><svg viewBox="0 0 16 16" width="16" height="16"><path d="M2.2 1.6 13.9 7a.7.7 0 0 1-.1 1.3L8.9 9.7l-2.2 4.6a.7.7 0 0 1-1.3-.1L1.3 2.5a.7.7 0 0 1 .9-.9Z" /></svg><span><AgentLogo :brand="spot.brand" size="xs" />{{ spot.name }}</span></div></div>
  </Transition>
</template>
