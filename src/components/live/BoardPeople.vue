<script setup lang="ts">
import { computed, inject, onBeforeUnmount, watch } from 'vue';
import type { LiveVisitor } from '@/composables/useLiveCollaboration';
import { liveContextKey } from '@/domain/live/context';
import { between, createPlayTrack, type PlayTrack } from '@/domain/live/playout';
import type { LivePointer } from '@/domain/live/protocol';

export interface BoardBounds { x: number; y: number; width: number; height: number }
const props = defineProps<{ visitors: readonly LiveVisitor[]; view: { x: number; y: number; zoom: number }; boundsOf: (ids: readonly string[]) => BoardBounds[] }>();
const live = inject(liveContextKey, null);
const people = computed(() => props.visitors.map(({ client, person, color, cursor }) => ({
  client, color, name: person.username || person.name,
  selection: cursor?.selected?.length ? props.boundsOf(cursor.selected).map((box) => ({ x: box.x * props.view.zoom - 4, y: box.y * props.view.zoom - 4, width: box.width * props.view.zoom + 8, height: box.height * props.view.zoom + 8 })) : [],
})));

// Pointers are moved here, frame by frame, without going through the rest of the screen.
interface Arrow { element: HTMLElement | null; track: PlayTrack<LivePointer> | null; at: LivePointer | null }
const arrows = new Map<string, Arrow>();
let frame = 0;

function arrowOf(client: string): Arrow {
  let arrow = arrows.get(client);
  if (!arrow) arrows.set(client, arrow = { element: null, track: null, at: null });
  return arrow;
}
function place({ element, at }: Arrow): void {
  if (!element) return;
  element.hidden = !at || Boolean(at.laser);
  if (!at) return;
  element.toggleAttribute('data-down', Boolean(at.down));
  element.style.transform = `translate3d(${at.x * props.view.zoom}px, ${at.y * props.view.zoom}px, 0)`;
}
function moved(client: string, pointer: LivePointer | null, time: number): void {
  const arrow = arrowOf(client);
  if (!pointer) { arrow.track = null; arrow.at = null; place(arrow); return; }
  arrow.track ??= createPlayTrack();
  arrow.track.push(time, pointer);
  frame ||= requestAnimationFrame(draw);
}
function draw(now: number): void {
  frame = 0;
  let moving = false;
  for (const [client, arrow] of arrows) {
    const step = arrow.track?.read(live?.playTime(client, now) ?? now);
    if (!step) continue;
    const { from, to, part, done } = step;
    arrow.at = { ...from, x: between(from.x, to.x, part), y: between(from.y, to.y, part) };
    place(arrow);
    moving ||= !done;
  }
  if (moving) frame = requestAnimationFrame(draw);
}
function attach(client: string, element: unknown): void {
  if (!(element instanceof HTMLElement)) { arrows.delete(client); return; }
  const arrow = arrowOf(client);
  if (arrow.element === element) return;
  arrow.element = element;
  arrow.at ??= live?.pointers.get(client) ?? null;
  place(arrow);
}
const stopPointers = live?.onPointer(moved);
watch(() => props.view.zoom, () => { arrows.forEach(place); }, { flush: 'post' });
onBeforeUnmount(() => { stopPointers?.(); cancelAnimationFrame(frame); });
</script>

<template>
  <div class="board-people" aria-hidden="true">
    <div :style="{ transform: `translate(${view.x * view.zoom}px, ${view.y * view.zoom}px)` }">
      <template v-for="person in people" :key="person.client">
        <span v-for="(box, index) in person.selection" :key="index" class="board-person-selection"
          :style="{ '--knote-person': person.color, transform: `translate(${box.x}px, ${box.y}px)`, width: box.width + 'px', height: box.height + 'px' }" />
        <span :ref="(element) => attach(person.client, element)" class="board-person" :data-live-client="person.client" :style="{ '--knote-person': person.color }">
          <svg viewBox="0 0 18 20" width="18" height="20"><path d="M2 1.6v14.2l3.9-3.5 2.5 5.7 2.7-1.2-2.5-5.6 5.3-.4z" /></svg>
          <span>{{ person.name }}</span>
        </span>
      </template>
    </div>
  </div>
</template>

<style>
.board-people { position: absolute; inset: 0; z-index: 2; overflow: hidden; pointer-events: none; }
.board-people > div { position: absolute; top: 0; left: 0; }
.board-person { position: absolute; top: 0; left: 0; will-change: transform; }
.board-person[hidden] { display: none; }
.board-person svg { display: block; overflow: visible; filter: drop-shadow(0 1px 2px rgb(0 0 0 / .35)); transition: scale 120ms ease; transform-origin: 2px 2px; }
.board-person[data-down] svg { scale: .86; }
.board-person path { fill: var(--knote-person); stroke: #fff; stroke-width: 1.4; stroke-linejoin: round; }
.board-person > span {
  position: absolute;
  top: 1.05rem;
  left: .85rem;
  padding: .14rem .5rem;
  border-radius: .2rem .6rem .6rem;
  background: var(--knote-person);
  color: #fff;
  font-size: .72rem;
  font-weight: 600;
  white-space: nowrap;
  box-shadow: 0 2px 8px -2px rgb(0 0 0 / .4);
}
.board-person-selection { position: absolute; top: 0; left: 0; border: 1.5px solid var(--knote-person); border-radius: 5px; transition: transform 95ms linear; }
</style>
