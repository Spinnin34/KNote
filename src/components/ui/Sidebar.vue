<script setup lang="ts">
import { ChevronLeft, ChevronRight, Menu } from "@lucide/vue";
import { computed, onBeforeUnmount, onMounted, ref, useAttrs } from "vue";
import Button from "./Button.vue";
import { mergeClasses, withoutClassAttribute } from "./classes";
import Drawer from "./Drawer.vue";
import { roundedClasses, type Rounded } from "./form";
import type { Shadow, ThemeInput } from "./theme";
import { useResolvedThemeProps } from "./theme-context";
import type { AgentBrand } from "@/domain/live/agents";
import type { LivePerson } from "@/domain/live/protocol";
import type { IconComponent } from "./Icon.vue";
import SidebarTree, { type SidebarDropPosition } from "../SidebarTree.vue";

export interface SidebarItem {
  id: string;
  label: string;
  href?: string;
  icon?: IconComponent;
  iconColor?: string;
  badge?: string;
  /** The page is edited by several people; those listed are on it right now. */
  shared?: boolean;
  people?: readonly { person: LivePerson; color: string }[];
  /** Connected assistants working on the page. */
  agents?: readonly { name: string; brand: AgentBrand }[];
  disabled?: boolean;
  /** Folders accept dropped pages and offer a quick "add page inside" action. */
  kind?: "folder" | "page";
  /** Shows the row's "…" button and the right-click menu. */
  menu?: boolean;
  draggable?: boolean;
  children?: readonly SidebarItem[];
}
export interface SidebarGroup {
  id: string;
  label?: string;
  items: readonly SidebarItem[];
  /** Rows of this group can be dragged to reorder them or move them into folders. */
  reorderable?: boolean;
}
export type SidebarVariant = "surface" | "outline" | "soft" | "glass";
export type SidebarSide = "left" | "right";
export type SidebarCollapse = "rail" | "offcanvas" | "none";

defineOptions({ name: "BalsaSidebar", inheritAttrs: false });
const rawProps = withDefaults(
  defineProps<{
    id: string;
    label: string;
    groups: readonly SidebarGroup[];
    side?: SidebarSide;
    variant?: SidebarVariant;
    collapsible?: SidebarCollapse;
    width?: string;
    railWidth?: string;
    mobileBreakpointLabel?: string;
    shortcut?: string;
    rounded?: Rounded;
    shadow?: Shadow;
    theme?: ThemeInput;
    canDrop?: (draggedId: string, targetId: string, position: SidebarDropPosition) => boolean;
  }>(),
  {
    side: "left",
    collapsible: "rail",
    width: "18rem",
    railWidth: "4.5rem",
    mobileBreakpointLabel: "Abrir navegación",
    shortcut: "b",
  },
);
const { props, theme } = useResolvedThemeProps(
  "sidebar",
  "navigation",
  rawProps,
  { variant: "surface", rounded: "lg", shadow: "auto" } as const,
);
const emit = defineEmits<{
  select: [item: SidebarItem];
  "item-menu": [item: SidebarItem, point: { x: number; y: number }];
  "item-add": [item: SidebarItem];
  "item-command": [item: SidebarItem, command: "rename" | "delete"];
  "item-move": [draggedId: string, targetId: string | null, position: SidebarDropPosition];
}>();
const active = defineModel<string>({ default: "" });
const collapsed = defineModel<boolean>("collapsed", { default: false });
const mobileOpen = defineModel<boolean>("mobileOpen", { default: false });
const attrs = useAttrs();
const expanded = ref(new Set<string>());

const variantClasses: Readonly<Record<SidebarVariant, string[]>> = {
  surface: ["border-balsa-border", "bg-balsa-surface", "text-balsa-foreground"],
  outline: ["border-balsa-border-strong", "bg-transparent", "text-balsa-foreground"],
  soft: ["border-transparent", "bg-balsa-muted", "text-balsa-foreground"],
  glass: ["border-balsa-border/60", "bg-balsa-surface/60", "text-balsa-foreground", "backdrop-balsa"],
};
const rootAttrs = computed(() => withoutClassAttribute(attrs));
const classes = computed(() =>
  mergeClasses(
    "hidden h-full shrink-0 flex-col border transition-[width,transform] duration-200 lg:flex",
    variantClasses[props.variant],
    roundedClasses[props.rounded],
    props.collapsible === "offcanvas" && collapsed.value && "-translate-x-full",
    attrs.class,
  ),
);
const sidebarStyle = computed(() => ({
  width: collapsed.value && props.collapsible === "rail" ? props.railWidth : props.width,
}));
const itemClasses = (item: SidebarItem): string =>
  mergeClasses(
    "flex min-h-9 w-full items-center gap-balsa-sm rounded-balsa-control px-balsa-md py-balsa-2xs text-left text-sm font-semibold no-underline transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-balsa-focus-ring",
    active.value === item.id
      ? "bg-balsa-selected text-balsa-selected-foreground"
      : "text-balsa-foreground hover:bg-balsa-muted",
    item.disabled && "cursor-not-allowed opacity-45",
    collapsed.value && props.collapsible === "rail" && "justify-center px-balsa-xs",
  );
const labelClasses = computed(() =>
  collapsed.value && props.collapsible === "rail" ? "sr-only" : "min-w-0 flex-1 truncate",
);

function toggleCollapsed(): void {
  if (props.collapsible !== "none") collapsed.value = !collapsed.value;
}
function select(item: SidebarItem): void {
  if (item.disabled) return;
  if (item.children?.length) {
    const next = new Set(expanded.value);
    if (next.has(item.id)) next.delete(item.id);
    else next.add(item.id);
    expanded.value = next;
    return;
  }
  activate(item);
}
function expand(item: SidebarItem): void {
  if (expanded.value.has(item.id)) return;
  expanded.value = new Set([...expanded.value, item.id]);
}
function reveal(id: string, ancestors: readonly string[]): void {
  const next = new Set(expanded.value);
  ancestors.forEach((ancestor) => next.add(ancestor));
  if (id) next.add(id);
  expanded.value = next;
}
defineExpose({ reveal });
function activate(item: SidebarItem): void {
  if (item.disabled) return;
  active.value = item.id;
  mobileOpen.value = false;
  emit("select", item);
}
function handleShortcut(event: KeyboardEvent): void {
  if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== props.shortcut.toLowerCase()) return;
  event.preventDefault();
  toggleCollapsed();
}
onMounted(() => document.addEventListener("keydown", handleShortcut));
onBeforeUnmount(() => document.removeEventListener("keydown", handleShortcut));
</script>

<template>
  <div
    data-balsa="sidebar-shell"
    :data-theme="theme.explicitPresentation.value?.id"
    :data-theme-base="theme.explicitPresentation.value?.base"
    :style="theme.explicitPresentation.value?.style"
    class="contents"
  >
    <aside
      :id="props.id"
      v-bind="rootAttrs"
      data-balsa="sidebar"
      :data-theme="theme.explicitPresentation.value?.id"
      :data-theme-base="theme.explicitPresentation.value?.base"
      :data-variant="props.variant"
      :data-shadow="props.shadow"
      :data-side="props.side"
      :data-collapsed="collapsed"
      :aria-label="props.label"
      :class="classes"
      :style="[sidebarStyle, attrs.style]"
    >
      <header class="flex min-h-14 items-center gap-balsa-sm border-b border-balsa-border p-balsa-md">
        <slot name="header" :collapsed="collapsed">
          <span :class="labelClasses">{{ props.label }}</span>
        </slot>
        <Button v-if="props.collapsible !== 'none'" shape="fab" size="sm" variant="glass" :prefix-icon="collapsed ? ChevronRight : ChevronLeft" :aria-label="collapsed ? 'Expand sidebar' : 'Collapse sidebar'" @click="toggleCollapsed" />
      </header>
      <nav class="min-h-0 flex-1 overflow-y-auto p-balsa-md" :aria-label="props.label">
        <section v-for="group in props.groups" :key="group.id" class="mb-balsa-xl last:mb-0">
          <small v-if="group.label && !(collapsed && props.collapsible === 'rail')" class="mb-balsa-xs block px-balsa-md text-balsa-muted-foreground">{{ group.label }}</small>
          <SidebarTree
            :items="group.items"
            :active-id="active"
            :collapsed="collapsed"
            :collapsible="props.collapsible"
            :expanded="expanded"
            :item-classes="itemClasses"
            :label-classes="labelClasses"
            :reorderable="group.reorderable"
            :can-drop="props.canDrop"
            @select="select"
            @open="activate"
            @expand="expand"
            @menu="(item, point) => emit('item-menu', item, point)"
            @add="emit('item-add', $event)"
            @command="(item, command) => emit('item-command', item, command)"
            @move="(dragged, target, position) => emit('item-move', dragged, target, position)"
          />
        </section>
      </nav>
      <footer v-if="$slots.footer" class="border-t border-balsa-border p-balsa-md"><slot name="footer" :collapsed="collapsed" /></footer>
    </aside>
    <Button class="lg:hidden" :prefix-icon="Menu" :aria-label="props.mobileBreakpointLabel" @click="mobileOpen = true">{{ props.mobileBreakpointLabel }}</Button>
    <Drawer :id="`${props.id}-mobile`" v-model="mobileOpen" :title="props.label" :side="props.side" size="lg" :theme="props.theme">
      <div v-if="$slots.header" class="knote-drawer-header"><slot name="header" :collapsed="false" /></div>
      <nav :aria-label="props.label">
        <section v-for="group in props.groups" :key="group.id" class="mb-balsa-xl">
          <small v-if="group.label" class="mb-balsa-xs block text-balsa-muted-foreground">{{ group.label }}</small>
          <SidebarTree
            :items="group.items"
            :active-id="active"
            :collapsed="false"
            collapsible="none"
            :expanded="expanded"
            :item-classes="itemClasses"
            label-classes="min-w-0 flex-1 truncate"
            @select="select"
            @open="activate"
            @expand="expand"
            @menu="(item, point) => emit('item-menu', item, point)"
            @add="emit('item-add', $event)"
            @command="(item, command) => emit('item-command', item, command)"
          />
        </section>
      </nav>
      <template v-if="$slots.footer" #footer><slot name="footer" :collapsed="false" /></template>
    </Drawer>
  </div>
</template>
