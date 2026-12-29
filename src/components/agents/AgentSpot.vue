<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import type { AgentBrand } from '@/domain/live/agents';
import type { Tour } from '@/lib/agent-motion';
import AgentLogo from './AgentLogo.vue';
import { AGENT_COLORS } from './agent-logos';

/** The pointer of the assistant goes through what it changed, in order and at the same beat as each change lights up. */
const props = defineProps<{ spot: { tour: Tour; name: string; brand: AgentBrand; turn: number } | null }>();
const place = ref<{ x: number; y: number } | null>(null);
/** Time it stays at the last change before leaving. */
const REST = 1_900;
/** How far it still is from its goal falls by this much each millisecond: quick to leave, soft to arrive. */
const PULL = .011;
let frame = 0;
let started = 0;
let last = 0;

function stop(): void { cancelAnimationFrame(frame); place.value = null; }
function goalOf(element: Element): { x: number; y: number } | null {
  const box = element.isConnected ? element.getBoundingClientRect() : null;
  if (!box || !box.width || box.bottom < 0 || box.top > window.innerHeight) return null;
  // Beside a paragraph, not over its words; under the name of a row or a card.
  const reach = element.closest('.knote-block-editor') ? box.width - 110 : Math.min(box.width - 12, 220);
  return { x: Math.min(window.innerWidth - 132, Math.max(8, box.left + reach)), y: Math.min(window.innerHeight - 40, Math.max(8, box.bottom - 10)) };
}
function follow(now: number): void {
  const stops = props.spot?.tour.stops ?? [];
  const elapsed = now - started;
  const final = stops.at(-1);
  if (!final || elapsed > final.at + REST) { stop(); return; }
  // It sets out a little before the change it goes to.
  const index = stops.reduce((found, item, position) => item.at - 220 <= elapsed ? position : found, 0);
  const goal = goalOf(stops[index]!.element);
  if (goal) {
    const from = place.value ?? { x: goal.x + 90, y: goal.y + 60 };
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const part = still ? 1 : 1 - Math.exp(-PULL * Math.min(50, now - last));
    const next = { x: from.x + (goal.x - from.x) * part, y: from.y + (goal.y - from.y) * part };
    if (Math.abs(next.x - goal.x) < .3 && Math.abs(next.y - goal.y) < .3) Object.assign(next, goal);
    if (next.x !== place.value?.x || next.y !== place.value?.y) place.value = next;
  }
  last = now;
  frame = requestAnimationFrame(follow);
}
watch(() => props.spot?.turn, () => {
  cancelAnimationFrame(frame);
  if (!props.spot) { place.value = null; return; }
  started = last = performance.now();
  frame = requestAnimationFrame(follow);
});
onBeforeUnmount(stop);
</script>

<template>
  <Transition name="knote-agent-spot">
    <div v-if="spot && place" class="knote-agent-spot" :style="{ '--agent': AGENT_COLORS[spot.brand], transform: `translate3d(${place.x}px, ${place.y}px, 0)` }" aria-hidden="true"><svg viewBox="0 0 16 16" width="16" height="16"><path d="M2.2 1.6 13.9 7a.7.7 0 0 1-.1 1.3L8.9 9.7l-2.2 4.6a.7.7 0 0 1-1.3-.1L1.3 2.5a.7.7 0 0 1 .9-.9Z" /></svg><span><AgentLogo :brand="spot.brand" size="xs" />{{ spot.name }}</span></div>
  </Transition>
</template>
