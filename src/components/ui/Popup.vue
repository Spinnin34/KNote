<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  ref,
  useAttrs,
  watch,
} from "vue";
import { mergeClasses } from "./classes";
import { collapseToTrigger, expandFromTrigger, fillMenuOrigin, morphIn, morphOut, placeOverTrigger } from "./menu-motion";
import {
  getAnchoredLayerPosition,
  type AnchoredAlign,
  type AnchoredSide,
  type LayerVariant,
} from "./anchored-layer";
import { roundedClasses, type Rounded } from "./form";
import type { Shadow, ThemeInput } from "./theme";
import { useResolvedThemeProps } from "./theme-context";

export type PopupVariant = LayerVariant;
export type PopupSize = "sm" | "md" | "lg" | "trigger";

defineOptions({ name: "BalsaPopup", inheritAttrs: false });

const rawProps = withDefaults(
  defineProps<{
    id: string;
    label: string;
    side?: AnchoredSide;
    align?: AnchoredAlign;
    sideOffset?: number;
    alignOffset?: number;
    variant?: PopupVariant;
    size?: PopupSize;
    rounded?: Rounded;
    shadow?: Shadow;
    contained?: boolean;
    /** The trigger turns into the panel instead of showing it next to itself. */
    unified?: boolean;
    /** Changes whenever the trigger looks different, so the copy inside an open unified panel follows it. */
    originKey?: string;
    disabled?: boolean;
    initialFocus?: boolean;
    dismissOnOutside?: boolean;
    triggerAriaLabelledby?: string;
    triggerAriaDescribedby?: string;
    triggerAriaInvalid?: boolean;
    triggerAriaRequired?: boolean;
    theme?: ThemeInput;
  }>(),
  {
    side: "bottom",
    align: "center",
    sideOffset: 8,
    alignOffset: 0,
    contained: false,
    unified: false,
    disabled: false,
    initialFocus: true,
    dismissOnOutside: true,
  },
);
const { props, theme } = useResolvedThemeProps(
  "popup",
  "overlays",
  rawProps,
  { variant: "surface", size: "md", rounded: "lg", shadow: "auto" } as const,
);

const model = defineModel<boolean>({ default: false });
const attrs = useAttrs();
const root = ref<HTMLElement | null>(null);
const portalPresentation = computed(() => theme.presentationForPortal(root.value));
const trigger = ref<HTMLButtonElement | null>(null);
const panel = ref<HTMLElement | null>(null);
const origin = ref<HTMLElement | null>(null);
const growsUp = ref(false);
const resolvedPalette = ref<string>();
const resolvedSide = ref<AnchoredSide>(props.side);
// The panel is measured before it is placed, so it cannot start out squeezed to nothing.
const position = ref({ left: 0, top: 0, maxWidth: window.innerWidth - 16, maxHeight: window.innerHeight - 16 });

const variantClasses: Readonly<Record<PopupVariant, string[]>> = {
  surface: ["border-balsa-border-strong bg-balsa-surface-elevated text-balsa-surface-elevated-foreground"],
  outline: ["border-balsa-border-strong bg-balsa-background text-balsa-foreground"],
  soft: ["border-balsa-border bg-balsa-muted text-balsa-foreground"],
  glass: ["border-balsa-border/70 bg-balsa-surface/80 text-balsa-surface-foreground backdrop-balsa"],
};
const sizeClasses: Readonly<Record<PopupSize, string>> = {
  sm: "w-64",
  md: "w-80",
  lg: "w-96",
  trigger: "w-[var(--balsa-popup-trigger-width)]",
};
const triggerClasses = computed(() =>
  mergeClasses(
    "inline-flex min-h-9 cursor-pointer items-center justify-center gap-balsa-xs rounded-lg border border-balsa-border-strong bg-balsa-surface px-balsa-md py-balsa-2xs text-sm font-semibold text-balsa-surface-foreground transition-colors hover:bg-balsa-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-balsa-focus-ring disabled:cursor-not-allowed disabled:bg-balsa-disabled disabled:text-balsa-disabled-foreground",
  ),
);
const panelClasses = computed(() =>
  mergeClasses(
    "z-[60] max-w-[calc(100vw-1rem)] overflow-auto border p-balsa-md shadow-balsa-panel outline-none",
    props.contained ? "absolute" : "fixed",
    sizeClasses[props.size],
    roundedClasses[props.rounded],
    variantClasses[props.variant],
    attrs.class,
  ),
);
const panelStyle = computed(() => ({
  left: `${position.value.left}px`,
  top: `${position.value.top}px`,
  maxWidth: `${position.value.maxWidth}px`,
  maxHeight: `${position.value.maxHeight}px`,
  "--balsa-popup-trigger-width": `${trigger.value?.getBoundingClientRect().width ?? 0}px`,
  ...(typeof attrs.style === "object" ? attrs.style : {}),
}));

function resolveContext(): void {
  resolvedPalette.value = typeof attrs["data-palette"] === "string"
    ? attrs["data-palette"]
    : root.value?.closest<HTMLElement>("[data-palette]")?.dataset.palette;
}

function handleViewportChange(event: Event): void {
  if (!(event.target instanceof Node && panel.value?.contains(event.target))) updatePosition();
}

function updatePosition(): void {
  if (!trigger.value || !panel.value || !model.value) return;
  if (props.unified) {
    const place = placeOverTrigger(trigger.value, panel.value, props.align);
    growsUp.value = place.up;
    position.value = { left: place.left, top: place.top, maxWidth: window.innerWidth - 16, maxHeight: place.maxHeight };
    return;
  }
  const next = getAnchoredLayerPosition(trigger.value, panel.value, {
    side: props.side,
    align: props.align,
    sideOffset: props.sideOffset,
    alignOffset: props.alignOffset,
  });
  const rootRect = root.value?.getBoundingClientRect();
  position.value = {
    left: next.left - (props.contained ? rootRect?.left ?? 0 : 0),
    top: next.top - (props.contained ? rootRect?.top ?? 0 : 0),
    maxWidth: next.maxWidth,
    maxHeight: next.maxHeight,
  };
  resolvedSide.value = next.side;
}

function leave(element: Element, done: () => void): void {
  if (props.unified) collapseToTrigger(trigger.value, element as HTMLElement, done);
  else morphOut(trigger.value, element, done);
}

function focusPanel(): void {
  const first = panel.value?.querySelector<HTMLElement>(
    'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  );
  (first ?? panel.value)?.focus({ preventScroll: true });
}

function close(restoreFocus = true): void {
  model.value = false;
  if (restoreFocus) void nextTick(() => trigger.value?.focus());
}

function handleDocumentPointer(event: PointerEvent): void {
  if (!model.value || !props.dismissOnOutside) return;
  const target = event.target as Node;
  if (root.value?.contains(target) || panel.value?.contains(target)) return;
  close(false);
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.key !== "Escape" || !model.value) return;
  event.preventDefault();
  close();
}

watch(
  [model, () => props.side, () => props.align, () => props.theme],
  async ([open], previous) => {
    resolveContext();
    if (!open) return;
    await nextTick();
    if (props.unified && !previous[0]) fillMenuOrigin(origin.value, trigger.value, panel.value, props.label);
    updatePosition();
    if (props.initialFocus) focusPanel();
    if (previous[0]) return;
    await nextTick();
    if (!model.value) return;
    if (props.unified) expandFromTrigger(trigger.value, panel.value);
    else morphIn(trigger.value, panel.value);
  },
  { immediate: true },
);

// A panel that changes width keeps hold of its trigger.
watch(() => props.size, updatePosition, { flush: "post" });

watch(() => props.originKey, () => {
  if (!model.value || !props.unified) return;
  fillMenuOrigin(origin.value, trigger.value, panel.value, props.label);
  updatePosition();
}, { flush: "post" });

onMounted(() => {
  resolveContext();
  watch(model, (open, _, onCleanup) => {
    if (!open) return;
    document.addEventListener("pointerdown", handleDocumentPointer, true);
    document.addEventListener("keydown", handleKeydown);
    window.addEventListener("resize", updatePosition, { passive: true });
    window.addEventListener("scroll", handleViewportChange, true);
    onCleanup(() => {
      document.removeEventListener("pointerdown", handleDocumentPointer, true);
      document.removeEventListener("keydown", handleKeydown);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", handleViewportChange, true);
    });
  }, { immediate: true });
});
</script>

<template>
  <span
    ref="root"
    data-balsa="popup"
    :data-theme="theme.explicitPresentation.value?.id"
    :data-theme-base="theme.explicitPresentation.value?.base"
    :style="theme.explicitPresentation.value?.style"
    :data-palette="typeof attrs['data-palette'] === 'string' ? attrs['data-palette'] : undefined"
    :data-state="model ? 'open' : 'closed'"
    class="relative inline-flex"
  >
    <button
      :id="`${props.id}-trigger`"
      ref="trigger"
      type="button"
      :disabled="props.disabled"
      :aria-expanded="model"
      :aria-controls="props.id"
      :aria-labelledby="props.triggerAriaLabelledby"
      :aria-describedby="props.triggerAriaDescribedby"
      :aria-invalid="props.triggerAriaInvalid || undefined"
      :aria-required="props.triggerAriaRequired || undefined"
      aria-haspopup="dialog"
      :class="triggerClasses"
      @click="model = !model"
    >
      <slot name="trigger">Open popup</slot>
    </button>

    <Teleport to="body" :disabled="props.contained">
      <Transition :css="false" @leave="leave">
        <section
          v-if="model"
          :id="props.id"
          ref="panel"
          data-balsa="popup-panel"
          :data-theme="portalPresentation.id"
          :data-theme-base="portalPresentation.base"
          :data-palette="resolvedPalette"
          :data-side="resolvedSide"
          :data-unified="props.unified ? (growsUp ? 'up' : 'down') : undefined"
          :data-variant="props.variant"
          :data-rounded="props.rounded"
          :data-shadow="props.shadow"
          role="dialog"
          :aria-label="props.label"
          tabindex="-1"
          :class="panelClasses"
          :style="[panelStyle, portalPresentation.style]"
          @keydown="handleKeydown"
        >
          <div v-if="props.unified" ref="origin" class="menu-origin" aria-hidden="true" @click="close()"></div>
          <slot :close="close" />
        </section>
      </Transition>
    </Teleport>
  </span>
</template>
