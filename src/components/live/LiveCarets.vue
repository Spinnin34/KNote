<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { writtenOffset, writtenRange } from '@/components/block-editor/live-patch';
import { liveContextKey } from '@/domain/live/context';

const props = defineProps<{ root: HTMLElement | null; entry?: string }>();
const live = inject(liveContextKey, null);
const layer = ref<HTMLElement | null>(null);
interface Box { left: number; top: number; width: number; height: number }
const carets = ref<{ client: string; name: string; color: string; caret: Box; selection: Box[]; below: boolean }[]>([]);
const writers = computed(() => (live?.visitors.value ?? []).filter(({ cursor }) =>
  cursor?.at !== undefined && (props.entry ? cursor.inEntry && cursor.entry === props.entry : !cursor.inEntry)));
let frame = 0;
let observer: ResizeObserver | undefined;
let changes: MutationObserver | undefined;

function draw(): void {
  frame = 0;
  const root = props.root;
  if (!root || !layer.value) return;
  const origin = layer.value.getBoundingClientRect();
  const box = (rect: DOMRect): Box => ({ left: rect.left - origin.left, top: rect.top - origin.top, width: rect.width, height: rect.height });
  carets.value = writers.value.flatMap(({ client, person, color, cursor }) => {
    const at = cursor!.at!;
    const from = cursor!.from ?? at;
    const point = writtenRange(root, at, at);
    const rect = point?.getClientRects()[0] ?? point?.startContainer.parentElement?.getBoundingClientRect() ?? root.firstElementChild?.getBoundingClientRect() ?? root.getBoundingClientRect();
    const caret = box(rect);
    const selection = from === at ? [] : Array.from(writtenRange(root, Math.min(at, from), Math.max(at, from))?.getClientRects() ?? []).slice(0, 80).map(box);
    return [{ client, name: person.username || person.name, color, caret: { ...caret, width: 2, height: Math.min(caret.height, 48) || 20 }, selection, below: caret.top < 18 }];
  });
}
function schedule(): void { if (!frame) frame = requestAnimationFrame(draw); }

/** Tells the others where the caret is, only while the person is in this text. */
function report(): void {
  const root = props.root;
  const selection = window.getSelection();
  if (!live || !root || !selection?.focusNode || !selection.anchorNode || !root.contains(selection.focusNode) || !root.contains(selection.anchorNode)) return;
  const at = writtenOffset(root, selection.focusNode, selection.focusOffset);
  const from = selection.isCollapsed ? undefined : writtenOffset(root, selection.anchorNode, selection.anchorOffset);
  live.setCursor({ at, ...(from === undefined ? {} : { from }), ...(props.entry ? { entry: props.entry, inEntry: true } : {}) });
}
function leave(event: FocusEvent): void {
  if (event.relatedTarget instanceof Node && props.root?.contains(event.relatedTarget)) return;
  live?.setCursor(props.entry ? { entry: props.entry } : null);
}

watch(writers, schedule);
watch(() => props.root, (root, previous) => {
  previous?.removeEventListener('focusout', leave);
  observer?.disconnect();
  changes?.disconnect();
  if (!root || !live) return;
  root.addEventListener('focusout', leave);
  observer = new ResizeObserver(schedule);
  observer.observe(root);
  // Typing moves the others' carets too, on this screen.
  changes = new MutationObserver(() => { if (writers.value.length || carets.value.length) schedule(); });
  changes.observe(root, { childList: true, characterData: true, subtree: true });
  void nextTick(schedule);
}, { immediate: true });
onMounted(() => { if (live) document.addEventListener('selectionchange', report, { passive: true }); });
onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', report);
  props.root?.removeEventListener('focusout', leave);
  observer?.disconnect();
  changes?.disconnect();
  cancelAnimationFrame(frame);
});
</script>

<template>
  <div v-if="live" ref="layer" class="knote-live-carets" aria-hidden="true">
    <template v-for="item in carets" :key="item.client">
      <span
        v-for="(box, index) in item.selection" :key="item.client + index" class="knote-live-selection"
        :style="{ '--knote-person': item.color, transform: `translate(${box.left}px, ${box.top}px)`, width: box.width + 'px', height: box.height + 'px' }"
      />
      <span class="knote-live-caret" :data-live-client="item.client" :data-below="item.below || undefined" :style="{ '--knote-person': item.color, transform: `translate(${item.caret.left}px, ${item.caret.top}px)`, height: item.caret.height + 'px' }">
        <span :key="item.caret.left + ':' + item.caret.top">{{ item.name }}</span>
      </span>
    </template>
  </div>
</template>
