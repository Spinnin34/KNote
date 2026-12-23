<script setup lang="ts">
import { computed } from 'vue';
import type { LiveVisitor } from '@/composables/useLiveCollaboration';

export interface BoardBounds { x: number; y: number; width: number; height: number }
const props = defineProps<{ visitors: readonly LiveVisitor[]; view: { x: number; y: number; zoom: number }; boundsOf: (ids: readonly string[]) => BoardBounds[] }>();
const people = computed(() => props.visitors.map(({ client, person, color, cursor }) => ({
  client, color, name: person.username || person.name,
  pointer: cursor?.x === undefined || cursor.y === undefined || cursor.laser ? null : { x: cursor.x * props.view.zoom, y: cursor.y * props.view.zoom, down: cursor.down },
  selection: cursor?.selected?.length ? props.boundsOf(cursor.selected).map((box) => ({ x: box.x * props.view.zoom - 4, y: box.y * props.view.zoom - 4, width: box.width * props.view.zoom + 8, height: box.height * props.view.zoom + 8 })) : [],
})));
</script>

<template>
  <div class="board-people" aria-hidden="true">
    <div :style="{ transform: `translate(${view.x * view.zoom}px, ${view.y * view.zoom}px)` }">
      <template v-for="person in people" :key="person.client">
        <span v-for="(box, index) in person.selection" :key="index" class="board-person-selection"
          :style="{ '--knote-person': person.color, transform: `translate(${box.x}px, ${box.y}px)`, width: box.width + 'px', height: box.height + 'px' }" />
        <span v-if="person.pointer" class="board-person" :data-down="person.pointer.down || undefined" :data-live-client="person.client"
          :style="{ '--knote-person': person.color, transform: `translate(${person.pointer.x}px, ${person.pointer.y}px)` }">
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
.board-person { position: absolute; top: 0; left: 0; transition: transform 95ms linear; }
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
