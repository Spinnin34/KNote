<script setup lang="ts">
import { Check, ChevronLeft, ChevronRight } from "@lucide/vue";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useSlots, watch } from "vue";
import { visibleArea } from "@/lib/visible-area";
import { roundedClasses, type Rounded } from "./form";
import type { Shadow, ThemeInput } from "./theme";
import type { ActionColor } from "./types";
import {
  isInteractiveMenuItem,
  type MenuItem,
  type MenuSelection,
  type MenuVariant,
} from "./menu";
import { glideStyle } from "./menu-motion";
import { useResolvedThemeProps } from "./theme-context";
import Icon, { type IconComponent } from "./Icon.vue";

defineOptions({ name: "MenuList" });

const rawProps = withDefaults(
  defineProps<{
    id: string;
    label: string;
    items: readonly MenuItem[];
    variant?: MenuVariant;
    color?: ActionColor;
    rounded?: Rounded;
    shadow?: Shadow;
    theme?: ThemeInput;
    palette?: string;
    submenu?: boolean;
    /** The submenu takes the place of the menu it belongs to instead of opening beside it. */
    inline?: boolean;
    /** What the menu acts on, shown above its options. */
    heading?: string;
    headingIcon?: IconComponent;
  }>(),
  {
    submenu: false,
    inline: false,
  },
);
const { props, theme } = useResolvedThemeProps(
  "dropdown-menu",
  "overlays",
  rawProps,
  { variant: "surface", rounded: "lg", shadow: "auto" } as const,
);

const emit = defineEmits<{
  select: [selection: MenuSelection];
  dismiss: [];
  closeSubmenu: [];
}>();

const root = ref<HTMLElement | null>(null);
const activeIndex = ref(firstInteractiveIndex());
const openSubmenuIndex = ref<number | null>(null);
let typeahead = "";
let typeaheadTimer: ReturnType<typeof setTimeout> | undefined;

const variantClasses: Readonly<Record<MenuVariant, string[]>> = {
  surface: ["border-balsa-border-strong bg-balsa-surface-elevated text-balsa-surface-elevated-foreground"],
  outline: ["border-balsa-border-strong bg-balsa-background text-balsa-foreground"],
  soft: ["border-balsa-border bg-balsa-muted text-balsa-foreground"],
  glass: ["border-balsa-border/70 text-balsa-surface-foreground backdrop-balsa"],
};
const colorClasses: Readonly<Record<ActionColor, Record<MenuVariant, string[]>>> = {
  neutral: {
    surface: [], outline: [], soft: [], glass: [],
  },
  primary: {
    surface: ["border-balsa-primary/30"], outline: ["border-balsa-primary"], soft: ["border-balsa-primary/20", "bg-balsa-primary/10"], glass: ["border-balsa-primary/30"],
  },
  secondary: {
    surface: ["border-balsa-secondary/30"], outline: ["border-balsa-secondary"], soft: ["border-balsa-secondary/20", "bg-balsa-secondary/10"], glass: ["border-balsa-secondary/30"],
  },
  accent: {
    surface: ["border-balsa-accent/30"], outline: ["border-balsa-accent"], soft: ["border-balsa-accent/20", "bg-balsa-accent/10"], glass: ["border-balsa-accent/30"],
  },
  destructive: {
    surface: ["border-balsa-destructive/30"], outline: ["border-balsa-destructive"], soft: ["border-balsa-destructive/20", "bg-balsa-destructive/10"], glass: ["border-balsa-destructive/30"],
  },
};
const rootClasses = computed(() => [
  "min-w-52 max-w-[min(22rem,calc(100vw-1rem))] overflow-y-auto border p-balsa-3xs shadow-balsa-panel outline-none",
  roundedClasses[props.rounded],
  props.submenu && !props.inline ? "absolute left-full top-0 z-[70] ml-balsa-3xs" : "relative",
  ...variantClasses[props.variant],
  ...(props.color ? colorClasses[props.color][props.variant] : []),
]);

function firstInteractiveIndex(): number {
  const index = props.items.findIndex(isInteractiveMenuItem);
  return index < 0 ? 0 : index;
}

function itemRole(item: MenuItem): "menuitem" | "menuitemcheckbox" | "menuitemradio" {
  if (item.type === "checkbox") return "menuitemcheckbox";
  if (item.type === "radio") return "menuitemradio";
  return "menuitem";
}

function itemClasses(item: MenuItem, index: number): string[] {
  return [
    "relative flex min-h-9 w-full items-center gap-balsa-xs rounded-md px-balsa-md py-balsa-xs text-left text-sm outline-none transition-colors",
    index === activeIndex.value
      ? item.destructive
        ? "bg-balsa-destructive text-balsa-destructive-foreground"
        : "bg-balsa-selected text-balsa-selected-foreground"
      : item.destructive
        ? "text-balsa-destructive"
        : "text-inherit",
    item.disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
  ];
}

function moveActive(direction: 1 | -1): void {
  if (!props.items.some(isInteractiveMenuItem)) return;
  let next = activeIndex.value;
  do {
    next = (next + direction + props.items.length) % props.items.length;
  } while (!isInteractiveMenuItem(props.items[next]!));
  activeIndex.value = next;
  focusActive();
}

function focusActive(): void {
  void nextTick(() => {
    root.value
      ?.querySelector<HTMLElement>(`[data-menu-index="${activeIndex.value}"]`)
      ?.focus();
  });
}

function selectItem(item: MenuItem, index: number): void {
  if (!isInteractiveMenuItem(item)) return;
  activeIndex.value = index;
  if (item.type === "submenu" || item.children?.length) {
    if (drilled.value && openSubmenuIndex.value === index) closeSubmenu();
    else openSubmenu(index);
    return;
  }
  emit("select", {
    id: item.id,
    type: item.type === "checkbox"
      ? "checkbox"
      : item.type === "radio"
        ? "radio"
        : "action",
    value: item.value,
    checked: item.type === "checkbox" ? !item.checked : item.checked,
  });
}

// Where there is no room beside the menu, a submenu takes its place and the row that opened it leads back.
const drilled = ref(false);
function hasNoSide(): boolean {
  const element = root.value;
  return window.matchMedia?.("(max-width: 680px)").matches === true || Boolean(element && element.scrollHeight > element.clientHeight + 2);
}
function openSubmenu(index: number, focus = false): void {
  cancelSubmenuTimer();
  if (openSubmenuIndex.value !== index) drilled.value = hasNoSide();
  openSubmenuIndex.value = index;
  if (focus || drilled.value) void focusSubmenu();
}
async function focusSubmenu(): Promise<void> {
  await nextTick();
  root.value?.querySelector<HTMLElement>(':scope > [data-open] > [data-balsa="menu-list"] [role^="menuitem"]:not([disabled])')?.focus({ preventScroll: true });
  if (drilled.value) root.value?.scrollTo?.({ top: 0 });
}
function closeSubmenu(): void {
  openSubmenuIndex.value = null;
  focusActive();
}

// Submenus follow the pointer after a short pause, so crossing other rows does not flicker.
let submenuTimer: ReturnType<typeof setTimeout> | undefined;
function cancelSubmenuTimer(): void { clearTimeout(submenuTimer); }
function hoverItem(item: MenuItem, index: number): void {
  activeIndex.value = index;
  cancelSubmenuTimer();
  const next = !item.disabled && item.children?.length ? index : null;
  if (next === openSubmenuIndex.value || drilled.value || (next !== null && hasNoSide())) return;
  submenuTimer = setTimeout(() => {
    if (next === null) openSubmenuIndex.value = null;
    else openSubmenu(next);
  }, 140);
}
onBeforeUnmount(cancelSubmenuTimer);

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
/** Typing goes to the next option that starts like that; the same letter again, to the one after. */
function findTyped(typed: string): number {
  const repeated = [...typed].every((letter) => letter === typed[0]);
  const wanted = repeated ? typed[0]! : typed;
  const { length } = props.items;
  for (let step = repeated ? 1 : 0; step <= length; step += 1) {
    const index = (activeIndex.value + step) % length;
    const candidate = props.items[index]!;
    if (isInteractiveMenuItem(candidate) && plain(candidate.label ?? "").startsWith(wanted)) return index;
  }
  return -1;
}

function handleKeydown(event: KeyboardEvent, item: MenuItem, index: number): void {
  if (drilled.value && openSubmenuIndex.value === index && ["ArrowDown", "ArrowLeft", "Escape"].includes(event.key)) {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "ArrowDown") void focusSubmenu();
    else closeSubmenu();
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    moveActive(1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    moveActive(-1);
  } else if (event.key === "Home" || event.key === "PageUp") {
    event.preventDefault();
    activeIndex.value = firstInteractiveIndex();
    focusActive();
  } else if (event.key === "End" || event.key === "PageDown") {
    event.preventDefault();
    const reversed = [...props.items].reverse().findIndex(isInteractiveMenuItem);
    activeIndex.value = reversed < 0 ? 0 : props.items.length - reversed - 1;
    focusActive();
  } else if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    if (item.children?.length && !drilled.value) openSubmenu(index, true);
    else selectItem(item, index);
  } else if (event.key === "ArrowRight" && item.children?.length) {
    event.preventDefault();
    openSubmenu(index, true);
  } else if (["ArrowLeft", "Escape"].includes(event.key) && props.submenu) {
    // One step back at a time: first to the menu this one came from.
    event.preventDefault();
    event.stopPropagation();
    emit("closeSubmenu");
  } else if (event.key === "Escape" || event.key === "Tab") {
    event.preventDefault();
    emit("dismiss");
  } else if (event.key.length === 1 && /\S/.test(event.key)) {
    typeahead += plain(event.key);
    clearTimeout(typeaheadTimer);
    typeaheadTimer = setTimeout(() => {
      typeahead = "";
    }, 500);
    const match = findTyped(typeahead);
    if (match >= 0) {
      activeIndex.value = match;
      focusActive();
    }
  }
}

// A submenu opens on whichever side has room, so it never covers its parent menu.
const submenuPlacement = ref<Record<string, string>>({});
onMounted(() => {
  if (!props.submenu || props.inline) return;
  void nextTick(() => {
    const element = root.value;
    const parent = element?.parentElement?.closest<HTMLElement>('[data-balsa="menu-list"]');
    if (!element || !parent) return;
    const rect = element.getBoundingClientRect();
    const parentRect = parent.getBoundingClientRect();
    const margin = 8;
    const placement: Record<string, string> = {};
    if (rect.right > window.innerWidth - margin && parentRect.left - rect.width - 4 >= margin) {
      placement.left = "auto";
      // The item sits inside the parent's padding and border, so clear those too.
      placement.right = "calc(100% + 0.5rem)";
      placement.marginLeft = "0";
    } else if (rect.right > window.innerWidth - margin) {
      // Narrow screens have no free side: unfold right under the row that opened it.
      placement.left = "auto";
      placement.right = "0";
      placement.top = "100%";
      placement.marginLeft = "0";
    }
    if (placement.top === undefined && rect.bottom > visibleArea().bottom - margin) {
      placement.top = `${Math.round(visibleArea().bottom - margin - rect.bottom)}px`;
    }
    submenuPlacement.value = placement;
  });
});

// Changing what is shown changes the size of the menu: whoever placed it does so again.
watch(openSubmenuIndex, async (open) => {
  if (!drilled.value) return;
  if (open === null) drilled.value = false;
  await nextTick();
  window.dispatchEvent(new Event("resize"));
  syncGlide();
});

// One highlight that slides from option to option instead of each option lighting up on its own.
const glide = ref<Record<string, string> | null>(null);
function syncGlide(): void {
  glide.value = glideStyle(root.value, root.value?.querySelector<HTMLElement>(`:scope > div > [data-menu-index="${activeIndex.value}"]`));
}
watch([activeIndex, () => props.items], syncGlide, { flush: "post" });
// With a heading still to be filled in, the opener places the highlight once the layout is final.
const slots = useSlots();
onMounted(() => { if (!slots.origin) syncGlide(); });

defineExpose({ focusFirst: focusActive, element: root, syncGlide });
</script>

<template>
  <div
    :id="props.id"
    ref="root"
    data-balsa="menu-list"
    :data-theme="theme.explicitPresentation.value?.id"
    :data-theme-base="theme.explicitPresentation.value?.base"
    :data-palette="props.palette"
    :data-variant="props.variant"
    :data-color="props.color"
    :data-rounded="props.rounded"
    :data-shadow="props.shadow"
    role="menu"
    :aria-label="props.label"
    :data-drilled="(drilled && openSubmenuIndex !== null) || undefined"
    :data-inline="props.inline || undefined"
    :class="rootClasses"
    :style="[theme.explicitPresentation.value?.style, submenuPlacement]"
  >
    <slot name="origin" />
    <div v-if="props.heading" class="menu-heading" aria-hidden="true">
      <Icon v-if="props.headingIcon" :icon="props.headingIcon" size="sm" /><span>{{ props.heading }}</span>
    </div>
    <span v-if="glide" class="menu-glide" :data-destructive="props.items[activeIndex]?.destructive || undefined" :style="glide" aria-hidden="true"></span>
    <template v-for="(item, index) in props.items" :key="item.id">
      <div
        v-if="item.type === 'separator'"
        class="my-balsa-3xs h-px bg-balsa-border"
        role="separator"
      ></div>
      <div
        v-else-if="item.type === 'label'"
        class="px-balsa-md py-balsa-xs text-xs font-medium uppercase tracking-wider text-balsa-muted-foreground"
        role="presentation"
      >
        {{ item.label }}
      </div>
      <div v-else class="relative" role="none" :data-open="openSubmenuIndex === index || undefined">
        <button
          type="button"
          :data-menu-index="index"
          :role="itemRole(item)"
          :tabindex="index === activeIndex ? 0 : -1"
          :disabled="item.disabled"
          :aria-checked="item.type === 'checkbox' || item.type === 'radio' ? item.checked : undefined"
          :aria-label="drilled && openSubmenuIndex === index ? `Volver, estás en ${item.label}` : undefined"
          :title="item.label"
          :aria-haspopup="item.children?.length ? 'menu' : undefined"
          :aria-expanded="item.children?.length ? openSubmenuIndex === index : undefined"
          :class="itemClasses(item, index)"
          @focus="activeIndex = index"
          @mouseenter="hoverItem(item, index)"
          @click="selectItem(item, index)"
          @keydown="handleKeydown($event, item, index)"
        >
          <Icon v-if="drilled && openSubmenuIndex === index" :icon="ChevronLeft" size="md" />
          <Icon v-else-if="item.icon" :icon="item.icon" size="md" :style="item.iconColor ? { color: item.iconColor } : undefined" />
          <span
            class="menu-item-text min-w-0 flex-1"
            :style="item.labelFontFamily ? { fontFamily: item.labelFontFamily } : undefined"
          ><span>{{ item.label }}</span><small v-if="item.description">{{ item.description }}</small></span>
          <span v-if="item.hint" class="menu-item-hint">{{ item.hint }}</span>
          <Icon
            v-if="(item.type === 'checkbox' || item.type === 'radio') && item.checked"
            :icon="Check"
            size="md"
          />
          <kbd v-if="item.shortcut" class="menu-item-shortcut">{{ item.shortcut }}</kbd>
          <Icon
            v-if="item.children?.length && !(drilled && openSubmenuIndex === index)"
            :icon="ChevronRight"
            size="md"
          />
        </button>
        <MenuList
          v-if="item.children?.length && openSubmenuIndex === index"
          :id="`${props.id}-${item.id}`"
          :label="item.label ?? props.label"
          :items="item.children"
          :variant="props.variant"
          :color="props.color"
          :rounded="props.rounded"
          :theme="theme.input.value"
          :shadow="props.shadow"
          :palette="props.palette"
          submenu
          :inline="drilled"
          @mouseenter="cancelSubmenuTimer"
          @select="emit('select', $event)"
          @dismiss="emit('dismiss')"
          @close-submenu="closeSubmenu"
        />
      </div>
    </template>
  </div>
</template>
