<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useAttrs,
  watch,
} from "vue";
import { visibleArea } from "@/lib/visible-area";
import {
  getAnchoredLayerPosition,
  type AnchoredAlign,
  type AnchoredSide,
} from "./anchored-layer";
import { mergeClasses } from "./classes";
import { roundedClasses, type Rounded } from "./form";
import MenuList from "./MenuList.vue";
import type { MenuItem, MenuSelection, MenuVariant } from "./menu";
import { beginPressSelect, collapseToTrigger, expandFromTrigger, fillMenuOrigin, morphIn, morphOut, placeOverTrigger } from "./menu-motion";
import type { Shadow, ThemeInput } from "./theme";
import type { ActionColor } from "./types";
import { useResolvedThemeProps } from "./theme-context";

defineOptions({ inheritAttrs: false });

const rawProps = withDefaults(
  defineProps<{
    id: string;
    label: string;
    items: readonly MenuItem[];
    side?: AnchoredSide;
    align?: AnchoredAlign;
    sideOffset?: number;
    variant?: MenuVariant;
    color?: ActionColor;
    rounded?: Rounded;
    shadow?: Shadow;
    contained?: boolean;
    openOnHover?: boolean;
    disabled?: boolean;
    /** Opens on press so one gesture can open, slide and choose. Turn off when the trigger is also a drag handle. */
    pressToSelect?: boolean;
    theme?: ThemeInput;
  }>(),
  {
    side: "bottom",
    align: "start",
    sideOffset: 8,
    color: "primary",
    contained: false,
    openOnHover: false,
    disabled: false,
    pressToSelect: true,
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
}>();
const model = defineModel<boolean>({ default: false });
const attrs = useAttrs();
const root = ref<HTMLElement | null>(null);
const portalPresentation = computed(() => theme.presentationForPortal(root.value));
const trigger = ref<HTMLButtonElement | null>(null);
const layer = ref<HTMLElement | null>(null);
const list = ref<{ focusFirst: () => void; syncGlide: () => void; element: HTMLElement | null } | null>(null);
const origin = ref<HTMLElement | null>(null);
const growsUp = ref(false);
const resolvedPalette = ref<string>();
const resolvedSide = ref<AnchoredSide>(props.side);
const position = ref({ left: 0, top: 0, maxHeight: 0 });

const triggerClasses = computed(() =>
  mergeClasses(
    "inline-flex min-h-9 cursor-pointer items-center justify-center gap-balsa-xs border border-balsa-border-strong bg-balsa-surface px-balsa-md py-balsa-2xs text-sm font-semibold text-balsa-surface-foreground transition-colors hover:bg-balsa-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-balsa-focus-ring disabled:cursor-not-allowed disabled:bg-balsa-disabled disabled:text-balsa-disabled-foreground",
    // Without an explicit corner the trigger follows the live control-radius
    // token, so Radius edits restyle it instead of leaving a fixed corner behind.
    rawProps.rounded === undefined ? "rounded-balsa-control" : roundedClasses[props.rounded],
    attrs.class,
  ),
);
// The button itself turns into the menu, except when it doubles as a drag handle or opens sideways.
const unified = computed(() => props.pressToSelect && !props.openOnHover && !props.contained && props.side === "bottom");
const layerClasses = computed(() => [
  "z-[65]",
  props.contained ? "absolute" : "fixed",
]);
const layerStyle = computed(() => ({
  left: `${position.value.left}px`,
  top: `${position.value.top}px`,
  maxHeight: `${position.value.maxHeight}px`,
}));

function resolveContext(): void {
  resolvedPalette.value = typeof attrs["data-palette"] === "string"
    ? attrs["data-palette"]
    : root.value?.closest<HTMLElement>("[data-palette]")?.dataset.palette;
}

function updatePosition(): void {
  if (!trigger.value || !layer.value || !model.value) return;
  const surface = list.value?.element;
  if (unified.value && surface) {
    surface.style.minWidth = `${Math.max(trigger.value.offsetWidth + 2, Math.min(192, window.innerWidth - 16))}px`;
    const place = placeOverTrigger(trigger.value, surface, props.align);
    growsUp.value = place.up;
    position.value = { left: place.left, top: place.top, maxHeight: visibleArea().height - 16 };
    return;
  }
  const next = getAnchoredLayerPosition(trigger.value, layer.value, {
    side: props.side,
    align: props.align,
    sideOffset: props.sideOffset,
    alignOffset: 0,
  });
  const rootRect = root.value?.getBoundingClientRect();
  position.value = {
    left: next.left - (props.contained ? rootRect?.left ?? 0 : 0),
    top: next.top - (props.contained ? rootRect?.top ?? 0 : 0),
    maxHeight: next.maxHeight,
  };
  resolvedSide.value = next.side;
}

function close(restoreFocus = true): void {
  const dismissedLayer = layer.value;
  model.value = false;
  if (restoreFocus) void nextTick(() => {
    const focused = document.activeElement;
    if (focused === document.body || unified.value || root.value?.contains(focused) || dismissedLayer?.contains(focused)) {
      trigger.value?.focus({ preventScroll: true });
    }
  });
}

function handleSelection(selection: MenuSelection): void {
  emit("select", selection);
  close();
}

function handleDocumentPointer(event: PointerEvent): void {
  if (!model.value) return;
  const target = event.target as Node;
  if (root.value?.contains(target) || layer.value?.contains(target)) return;
  close(false);
}

function handleTriggerKeydown(event: KeyboardEvent): void {
  if (["ArrowDown", "Enter", " "].includes(event.key)) {
    event.preventDefault();
    model.value = true;
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    model.value = true;
    void nextTick(() => {
      const buttons = layer.value?.querySelectorAll<HTMLElement>('[role^="menuitem"]');
      buttons?.item(buttons.length - 1)?.focus();
    });
  }
}

function fillOrigin(): void {
  if (unified.value) fillMenuOrigin(origin.value, trigger.value, list.value?.element ?? null, props.label);
}

function leave(element: Element, done: () => void): void {
  if (unified.value) collapseToTrigger(trigger.value, element.querySelector<HTMLElement>('[data-balsa="menu-list"]'), done);
  else morphOut(trigger.value, element, done);
}

function hoverItem(item: HTMLElement): void {
  item.focus({ preventScroll: true });
  if (item.getAttribute("aria-haspopup") && item.getAttribute("aria-expanded") !== "true" && !window.matchMedia?.("(max-width: 680px)").matches) item.click();
}

const pressOptions = {
  panel: () => layer.value,
  itemSelector: '[role^="menuitem"]:not([disabled])',
  open: () => { model.value = true; },
  close: () => close(false),
  hover: hoverItem,
};

function handleLayerPointerDown(event: PointerEvent): void {
  if (layer.value && (event.target as Element).closest('[role^="menuitem"]')) beginPressSelect(event, { ...pressOptions, trigger: layer.value, alreadyOpen: true });
}

function handleTriggerPointerDown(event: PointerEvent): void {
  if (!props.pressToSelect || props.openOnHover || props.disabled || model.value || !trigger.value) return;
  beginPressSelect(event, { ...pressOptions, trigger: trigger.value });
}

function handleTriggerClick(event: MouseEvent): void {
  // Hover-open menus are already visible before a pointer click arrives. Keep
  // them open for that click so it can select an item instead of closing the
  // menu; keyboard activation still toggles normally.
  if (props.openOnHover && event.detail > 0 && model.value) return;
  model.value = !model.value;
}

watch(
  [model, () => props.side, () => props.align, () => props.theme],
  async ([open], previous) => {
    resolveContext();
    if (!open) return;
    await nextTick();
    if (!previous[0]) fillOrigin();
    updatePosition();
    list.value?.focusFirst();
    if (previous[0]) return;
    await nextTick();
    list.value?.syncGlide();
    if (!model.value) return;
    if (unified.value) expandFromTrigger(trigger.value, list.value?.element ?? null);
    else morphIn(trigger.value, layer.value);
  },
  { immediate: true },
);

onMounted(() => {
  resolveContext();
  document.addEventListener("pointerdown", handleDocumentPointer, true);
  window.addEventListener("resize", updatePosition, { passive: true });
  window.addEventListener("scroll", updatePosition, true);
});

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", handleDocumentPointer, true);
  window.removeEventListener("resize", updatePosition);
  window.removeEventListener("scroll", updatePosition, true);
});
</script>

<template>
  <span
    ref="root"
    data-balsa="dropdown-menu"
    :data-theme="theme.explicitPresentation.value?.id"
    :data-theme-base="theme.explicitPresentation.value?.base"
    :style="theme.explicitPresentation.value?.style"
    :data-palette="typeof attrs['data-palette'] === 'string' ? attrs['data-palette'] : undefined"
    :data-color="props.color"
    :data-rounded="props.rounded"
    :data-state="model ? 'open' : 'closed'"
    class="relative inline-flex"
  >
    <button
      :id="`${props.id}-trigger`"
      ref="trigger"
      type="button"
      :disabled="props.disabled"
      :aria-label="props.label"
      :aria-expanded="model"
      :aria-controls="props.id"
      aria-haspopup="menu"
      :class="triggerClasses"
      @pointerenter="props.openOnHover && !props.disabled && (model = true)"
      @pointerdown="handleTriggerPointerDown"
      @click="handleTriggerClick"
      @keydown="handleTriggerKeydown"
    >
      <slot name="trigger">Abrir menú</slot>
    </button>

    <Teleport to="body" :disabled="props.contained">
      <Transition :css="false" @leave="leave">
        <div
          v-if="model"
          ref="layer"
          :data-theme="portalPresentation.id"
          :data-theme-base="portalPresentation.base"
          :data-palette="resolvedPalette"
          :data-side="resolvedSide"
          :data-shadow="props.shadow"
          :class="layerClasses"
          :style="[layerStyle, portalPresentation.style]"
          @pointerdown="handleLayerPointerDown"
        >
          <MenuList
            :id="props.id"
            ref="list"
            :label="props.label"
            :items="props.items"
            :variant="props.variant"
            :color="props.color"
            :rounded="props.rounded"
            :theme="theme.input.value"
            :palette="resolvedPalette"
            :data-unified="unified ? (growsUp ? 'up' : 'down') : undefined"
            @select="handleSelection"
            @dismiss="close"
          >
            <template v-if="unified" #origin><div ref="origin" class="menu-origin" aria-hidden="true" @click="close()"></div></template>
          </MenuList>
        </div>
      </Transition>
    </Teleport>
  </span>
</template>
