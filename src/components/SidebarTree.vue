<script lang="ts">
import { ref } from 'vue';

export type SidebarDropPosition = 'before' | 'after' | 'inside' | 'root';
// One drag can happen at a time, so every nested tree shares this state.
const draggedItemId = ref<string | null>(null);
const dropTarget = ref<{ id: string; position: SidebarDropPosition } | null>(null);
</script>

<script setup lang="ts">
import { onBeforeUnmount } from 'vue';
import { ChevronRight, Folder, FolderOpen, MoreHorizontal, Plus, Users } from '@lucide/vue';
import AgentLogo from '@/components/agents/AgentLogo.vue';
import PersonAvatar from '@/components/live/PersonAvatar.vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import type { SidebarCollapse, SidebarItem } from '@/components/ui/Sidebar.vue';

defineOptions({ name: 'SidebarTree' });

const props = withDefaults(defineProps<{
  items: readonly SidebarItem[];
  activeId: string;
  collapsed: boolean;
  collapsible: SidebarCollapse;
  expanded: ReadonlySet<string>;
  itemClasses: (item: SidebarItem) => string;
  labelClasses: string;
  reorderable?: boolean;
  depth?: number;
  canDrop?: (draggedId: string, targetId: string, position: SidebarDropPosition) => boolean;
}>(), { reorderable: false, depth: 0, canDrop: undefined });

const emit = defineEmits<{
  select: [item: SidebarItem];
  open: [item: SidebarItem];
  expand: [item: SidebarItem];
  menu: [item: SidebarItem, point: { x: number; y: number }];
  add: [item: SidebarItem];
  /** F2 and Delete on a row, as in a file manager. */
  command: [item: SidebarItem, command: 'rename' | 'delete'];
  move: [draggedId: string, targetId: string | null, position: SidebarDropPosition];
}>();

let expandTimer: number | undefined;

function hasChildren(item: SidebarItem): boolean {
  return Boolean(item.children?.length);
}
function railCollapsed(): boolean {
  return props.collapsed && props.collapsible === 'rail';
}
function openMenuFromButton(item: SidebarItem, event: MouseEvent): void {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  emit('menu', item, { x: rect.left, y: rect.bottom + 4 });
}
function openContextMenu(item: SidebarItem, event: MouseEvent): void {
  if (!item.menu) return;
  event.preventDefault();
  emit('menu', item, { x: event.clientX, y: event.clientY });
}
/** Up and down go through every row in sight; right and left open and close folders. */
function onRowKeydown(item: SidebarItem, event: KeyboardEvent): void {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const link = event.currentTarget as HTMLElement;
  const rows = [...(link.closest('nav, .knote-pages-list') ?? link.closest('ul'))?.querySelectorAll<HTMLElement>('.knote-tree-link') ?? []];
  const open = props.expanded.has(item.id);
  const at = rows.indexOf(link);
  const go = (row: HTMLElement | null | undefined) => row?.focus();
  if (event.key === 'ArrowDown') go(rows[at + 1]);
  else if (event.key === 'ArrowUp') go(rows[at - 1]);
  else if (event.key === 'Home') go(rows[0]);
  else if (event.key === 'End') go(rows.at(-1));
  else if (event.key === 'ArrowRight' && hasChildren(item)) { if (open) go(rows[at + 1]); else emit('expand', item); }
  else if (event.key === 'ArrowLeft' && hasChildren(item) && open) emit('select', item);
  else if (event.key === 'ArrowLeft' && props.depth) go(link.closest('ul')?.closest('li')?.querySelector<HTMLElement>('.knote-tree-link'));
  else if (event.key === 'F2' && item.menu) emit('command', item, 'rename');
  else if (event.key === 'Delete' && item.menu) emit('command', item, 'delete');
  else return;
  event.preventDefault();
}
function clearExpandTimer(): void {
  if (expandTimer !== undefined) window.clearTimeout(expandTimer);
  expandTimer = undefined;
}
function startDrag(item: SidebarItem, event: DragEvent): void {
  if (!props.reorderable || !item.draggable) { event.preventDefault(); return; }
  draggedItemId.value = item.id;
  event.dataTransfer?.setData('text/x-knote-page', item.id);
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  showDragChip(item, event);
}
/** The pointer carries a compact chip with the page's own icon, colour and name. */
function showDragChip(item: SidebarItem, event: DragEvent): void {
  const row = event.currentTarget;
  if (!(row instanceof HTMLElement) || !event.dataTransfer?.setDragImage) return;
  const chip = document.createElement('div');
  chip.className = 'knote-drag-chip';
  chip.style.setProperty('--knote-item-icon-color', item.iconColor || 'var(--knote-icon)');
  const icon = row.querySelector('.knote-tree-icon')?.cloneNode(true);
  if (icon) chip.append(icon);
  const label = document.createElement('span');
  label.textContent = item.label;
  chip.append(label);
  (row.closest('.knote-shell') ?? document.body).append(chip);
  event.dataTransfer.setDragImage(chip, 14, 16);
  window.setTimeout(() => chip.remove(), 0);
}
function dropPositionFor(item: SidebarItem, event: DragEvent): SidebarDropPosition {
  const row = event.currentTarget as HTMLElement;
  const rect = row.getBoundingClientRect();
  const ratio = (event.clientY - rect.top) / Math.max(1, rect.height);
  if (item.kind === 'folder') return ratio < .28 ? 'before' : ratio > .72 ? 'after' : 'inside';
  return ratio < .5 ? 'before' : 'after';
}
function dragOver(item: SidebarItem, event: DragEvent): void {
  const dragged = draggedItemId.value;
  if (!props.reorderable || !dragged) return;
  const position = dropPositionFor(item, event);
  if (props.canDrop && !props.canDrop(dragged, item.id, position)) {
    if (dropTarget.value?.id === item.id) dropTarget.value = null;
    return;
  }
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  if (dropTarget.value?.id !== item.id || dropTarget.value.position !== position) {
    clearExpandTimer();
    dropTarget.value = { id: item.id, position };
    // Hovering over a closed folder for a moment opens it, like in a file manager.
    if (position === 'inside' && hasChildren(item) && !props.expanded.has(item.id)) {
      expandTimer = window.setTimeout(() => emit('expand', item), 650);
    }
  }
}
function dragLeave(item: SidebarItem, event: DragEvent): void {
  const related = event.relatedTarget;
  if (related instanceof Node && (event.currentTarget as HTMLElement).contains(related)) return;
  if (dropTarget.value?.id === item.id) { dropTarget.value = null; clearExpandTimer(); }
}
function drop(item: SidebarItem, event: DragEvent): void {
  const dragged = draggedItemId.value;
  const target = dropTarget.value;
  if (!dragged || !target || target.id !== item.id) return;
  event.preventDefault();
  emit('move', dragged, item.id, target.position);
  endDrag();
}
function rootDragOver(event: DragEvent): void {
  const dragged = draggedItemId.value;
  if (!props.reorderable || !dragged) return;
  if (props.canDrop && !props.canDrop(dragged, '', 'root')) return;
  event.preventDefault();
  dropTarget.value = { id: '', position: 'root' };
}
function rootDrop(event: DragEvent): void {
  const dragged = draggedItemId.value;
  if (!dragged || dropTarget.value?.position !== 'root') return;
  event.preventDefault();
  emit('move', dragged, null, 'root');
  endDrag();
}
function rootDragLeave(): void {
  if (dropTarget.value?.position === 'root') dropTarget.value = null;
}
function endDrag(): void {
  clearExpandTimer();
  draggedItemId.value = null;
  dropTarget.value = null;
}
/** A folder shows whether it is open; one with its own icon keeps it. */
function itemIcon(item: SidebarItem): NonNullable<SidebarItem['icon']> {
  return item.icon === Folder && hasChildren(item) && props.expanded.has(item.id) ? FolderOpen : item.icon!;
}
function dropState(item: SidebarItem): string | undefined {
  return dropTarget.value?.id === item.id ? dropTarget.value.position : undefined;
}
onBeforeUnmount(clearExpandTimer);
</script>

<template>
  <ul class="knote-sidebar-tree space-y-balsa-3xs" :data-depth="props.depth">
    <li v-for="item in props.items" :key="item.id">
      <div
        class="knote-tree-row"
        :data-has-children="hasChildren(item) ? 'true' : 'false'"
        :data-folder="item.kind === 'folder' || undefined"
        :data-has-actions="item.menu || item.kind === 'folder' ? 'true' : 'false'"
        :data-drop="dropState(item)"
        :data-dragging="draggedItemId === item.id ? 'true' : undefined"
        @dragover="dragOver(item, $event)"
        @dragleave="dragLeave(item, $event)"
        @drop="drop(item, $event)"
        @contextmenu="openContextMenu(item, $event)"
      >
        <component
          :is="item.href && !hasChildren(item) ? 'a' : 'button'"
          :href="item.href"
          :type="item.href && !hasChildren(item) ? undefined : 'button'"
          :disabled="item.disabled"
          :draggable="props.reorderable && item.draggable ? 'true' : undefined"
          :aria-current="props.activeId === item.id ? 'page' : undefined"
          :class="[props.itemClasses(item), 'knote-tree-link']"
          :style="item.iconColor ? { '--knote-item-icon-color': item.iconColor } : undefined"
          :title="item.label"
          @click="hasChildren(item) ? emit('open', item) : emit('select', item)"
          @keydown="onRowKeydown(item, $event)"
          @dragstart="startDrag(item, $event)"
          @dragend="endDrag"
        >
          <span v-if="item.icon" class="knote-tree-icon-wrap" aria-hidden="true"><Icon :icon="itemIcon(item)" size="md" class="knote-tree-icon shrink-0" /></span>
          <span :class="props.labelClasses">{{ item.label }}</span>
          <span v-if="(item.shared || item.people?.length) && !railCollapsed()" class="knote-tree-people" :title="item.people?.length ? item.people.map(({ person }) => person.name).join(', ') + ' está aquí' : 'Página compartida'">
            <PersonAvatar v-for="{ person, color } in item.people?.slice(0, 3)" :key="person.id" :person="person" :color="color" />
            <Icon v-if="!item.people?.length" :icon="Users" size="xs" />
          </span>
          <span v-if="item.agents?.length && !railCollapsed()" class="knote-tree-agent" :title="item.agents.map((agent) => agent.name).join(', ') + ' está trabajando aquí'"><AgentLogo :brand="item.agents[0].brand" size="xs" busy /></span>
          <span v-if="item.badge && !railCollapsed()" class="knote-tree-badge text-xs text-balsa-muted-foreground">{{ item.badge }}</span>
        </component>
        <Button
          v-if="hasChildren(item) && !railCollapsed()"
          variant="glass"
          color="neutral"
          size="sm"
          shape="fab"
          class="knote-tree-expand"
          :prefix-icon="ChevronRight"
          :aria-label="(props.expanded.has(item.id) ? 'Contraer ' : 'Expandir ') + item.label"
          :aria-expanded="props.expanded.has(item.id)"
          @click.stop="emit('select', item)"
        />
        <span v-if="!railCollapsed() && (item.menu || item.kind === 'folder')" class="knote-tree-actions">
          <button
            v-if="item.menu"
            type="button"
            class="knote-tree-action"
            :aria-label="'Opciones de ' + item.label"
            title="Eliminar, duplicar, mover y más"
            @click.stop="openMenuFromButton(item, $event)"
          ><Icon :icon="MoreHorizontal" size="sm" /></button>
          <button
            v-if="item.kind === 'folder'"
            type="button"
            class="knote-tree-action"
            :aria-label="'Añadir una página dentro de ' + item.label"
            title="Añadir una página dentro"
            @click.stop="emit('add', item)"
          ><Icon :icon="Plus" size="sm" /></button>
        </span>
      </div>

      <Transition name="knote-branch">
        <div v-if="hasChildren(item) && props.expanded.has(item.id) && !railCollapsed()">
          <SidebarTree
            :items="item.children!"
            :active-id="props.activeId"
            :collapsed="props.collapsed"
            :collapsible="props.collapsible"
            :expanded="props.expanded"
            :item-classes="props.itemClasses"
            :label-classes="props.labelClasses"
            :reorderable="props.reorderable"
            :can-drop="props.canDrop"
            :depth="props.depth + 1"
            class="knote-tree-branch"
            @select="emit('select', $event)"
            @open="emit('open', $event)"
            @expand="emit('expand', $event)"
            @menu="(item, point) => emit('menu', item, point)"
            @add="emit('add', $event)"
            @command="(item, command) => emit('command', item, command)"
            @move="(dragged, target, position) => emit('move', dragged, target, position)"
          />
        </div>
      </Transition>
    </li>
    <li
      v-if="props.reorderable && props.depth === 0 && draggedItemId"
      class="knote-tree-root-drop"
      :data-drop="dropTarget?.position === 'root' ? 'root' : undefined"
      aria-hidden="true"
      @dragover="rootDragOver"
      @dragleave="rootDragLeave"
      @drop="rootDrop"
    >Soltar aquí para sacarla de la carpeta</li>
  </ul>
</template>
