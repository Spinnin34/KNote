<script setup lang="ts">
import { Check, ChevronDown, LoaderCircle } from "@lucide/vue";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useAttrs,
  watch,
} from "vue";
import {
  fieldHintClasses,
  fieldLabelClasses,
  fieldStatusMessages,
  getAnchoredPopupPosition,
  getFieldStateColorClass,
  getTextControlClasses,
  getTextControlPopupClasses,
  textControlOptionClasses,
  type FieldSize,
  type FieldStatus,
  type FieldVariant,
  type Rounded,
} from "./form";
import { type Shadow, type ThemeInput } from "./theme";
import { useResolvedThemeProps } from "./theme-context";
import { mergeClasses, withoutClassAttribute } from "./classes";
import Icon from "./Icon.vue";
import { beginPressSelect, collapseToTrigger, expandFromTrigger, fillMenuOrigin, glideStyle, placeOverTrigger } from "./menu-motion";

export interface SelectOption {
  label: string;
  value: string;
  disabled?: boolean;
}

export type SelectModelValue = string | readonly string[];

defineOptions({ name: "BalsaSelect", inheritAttrs: false });
defineSlots<{
  selected(props: {
    option: SelectOption | undefined;
    options: readonly SelectOption[];
    text: string;
  }): unknown;
  option(props: {
    option: SelectOption;
    selected: boolean;
    active: boolean;
  }): unknown;
}>();

const rawProps = withDefaults(
  defineProps<{
    id: string;
    label: string;
    options: readonly SelectOption[];
    size?: FieldSize;
    variant?: FieldVariant;
    placeholder?: string;
    hint?: string;
    disabled?: boolean;
    loading?: boolean;
    status?: FieldStatus;
    statusMessage?: string;
    required?: boolean;
    multiple?: boolean;
    rounded?: Rounded;
    shadow?: Shadow;
    theme?: ThemeInput;
  }>(),
  {
    disabled: false,
    loading: false,
    status: "default",
    required: false,
    multiple: false,
  },
);

const attrs = useAttrs();
const { props, theme } = useResolvedThemeProps(
  "select",
  "fields",
  rawProps,
  { size: "md", variant: "surface", rounded: "lg", shadow: "auto" } as const,
);
const model = defineModel<SelectModelValue>({ default: "" });

const root = ref<HTMLElement | null>(null);
/** The popover leaves the subtree it was opened in, so the palette scoping it
 *  has to travel with it -- alongside the theme, on the same element. */
const resolvedPalette = ref<string>();
const portalPresentation = computed(() => theme.presentationForPortal(root.value));
const trigger = ref<HTMLButtonElement | null>(null);
const menu = ref<HTMLElement | null>(null);
const origin = ref<HTMLElement | null>(null);
const growsUp = ref(false);
const glide = ref<Record<string, string> | null>(null);
const isOpen = ref(false);
/** Still on screen while it folds back into the field. */
const isClosing = ref(false);
const MIN_MENU_WIDTH = 168;
const supportsPopover = ref(false);
const activeOptionIndex = ref(-1);
const menuLeft = ref(0);
const menuTop = ref(0);
const menuWidth = ref(0);

const menuId = computed(() => `${props.id}-menu`);
const hintId = computed(() => (props.hint ? `${props.id}-hint` : undefined));
const statusId = computed(() =>
  props.status === "unvalidated" ? `${props.id}-status` : undefined,
);
const describedBy = computed(
  () => [hintId.value, statusId.value].filter(Boolean).join(" ") || undefined,
);
const isDisabled = computed(() => props.disabled || props.loading);
const ariaBusy = computed(() => (props.loading ? "true" : undefined));
const ariaInvalid = computed(() =>
  props.status === "unvalidated" ? "true" : undefined,
);
const selectedValues = computed<readonly string[]>(() => {
  if (Array.isArray(model.value)) return model.value;
  return props.multiple ? [] : [model.value];
});
const selectedOptions = computed(() =>
  props.options.filter((option) => selectedValues.value.includes(option.value)),
);
const selectedOption = computed(() => selectedOptions.value[0]);
const triggerText = computed(
  () => {
    const labels = selectedOptions.value.map((option) => option.label);
    if (labels.length) return labels.join(", ");
    return props.placeholder ?? "Elige una opción";
  },
);
const activeDescendant = computed(() =>
  activeOptionIndex.value >= 0
    ? `${props.id}-option-${activeOptionIndex.value}`
    : undefined,
);
const controlAttrs = computed(() => withoutClassAttribute(attrs));
const controlClasses = computed(() =>
  mergeClasses(
    getTextControlClasses(
      props.status,
      true,
      props.disabled,
      props.loading,
      props.size,
      props.rounded,
      props.variant,
    ),
    "flex items-center text-left",
    selectedOptions.value.length ? "" : "text-balsa-muted-foreground",
    attrs.class,
  ),
);
const currentIcon = computed(() => props.loading ? LoaderCircle : ChevronDown);
const iconClasses = computed(() => [
  "pointer-events-none absolute top-1/2 -translate-y-1/2",
  "right-3 text-lg",
  props.loading ? "text-balsa-info" : getFieldStateColorClass(props.status),
  ...(props.loading ? ["animate-spin"] : []),
]);
const effectiveStatusMessage = computed(() => {
  if (props.status !== "unvalidated") return undefined;

  return props.statusMessage ?? fieldStatusMessages[props.status];
});
const statusRole = computed(() =>
  props.status === "unvalidated" ? "alert" : undefined,
);
const menuClasses = computed(() => [
  getTextControlPopupClasses(props.rounded, props.variant),
  "space-y-balsa-3xs",
  supportsPopover.value
    ? "fixed z-[70] m-0"
    : "absolute left-0 right-0 z-30 mt-balsa-xs",
  isOpen.value || isClosing.value
    ? "visible translate-y-0 opacity-100"
    : "pointer-events-none invisible -translate-y-1 opacity-0",
]);
const menuStyle = computed(() =>
  supportsPopover.value
    ? {
        left: `${menuLeft.value}px`,
        top: `${menuTop.value}px`,
        width: `${menuWidth.value}px`,
      }
    : undefined,
);
const optionClasses = computed(() =>
  Object.fromEntries(
    props.options.map((option, index) => {
      const isActive = index === activeOptionIndex.value;
      const isSelected = isOptionSelected(option);

      return [
        option.value,
        [
          textControlOptionClasses,
          option.disabled
            ? "cursor-not-allowed bg-balsa-disabled text-balsa-disabled-foreground"
            : isSelected
              ? "cursor-pointer bg-balsa-selected/80 text-balsa-selected-foreground"
              : [
                  "cursor-pointer text-balsa-surface-elevated-foreground",
                  isActive ? "bg-balsa-muted" : "",
                ],
        ],
      ];
    }),
  ),
);

function findFirstEnabledOptionIndex(): number {
  return props.options.findIndex((option) => !option.disabled);
}

function findNextEnabledOptionIndex(
  currentIndex: number,
  step: 1 | -1,
): number {
  if (!props.options.length) return -1;

  for (let offset = 1; offset <= props.options.length; offset += 1) {
    const nextIndex =
      (currentIndex + offset * step + props.options.length) %
      props.options.length;

    if (!props.options[nextIndex]?.disabled) return nextIndex;
  }

  return -1;
}

function positionMenu(): void {
  if (!isOpen.value || !trigger.value || !menu.value) return;

  const { width } = getAnchoredPopupPosition(trigger.value, menu.value);
  // The menu's border goes around the button, so it needs those two extra pixels.
  menuWidth.value = Math.max(width + 2, Math.min(MIN_MENU_WIDTH, window.innerWidth - 16));
  void nextTick(() => {
    if (!isOpen.value || !trigger.value || !menu.value) return;
    const place = placeOverTrigger(trigger.value, menu.value);
    growsUp.value = place.up;
    menuLeft.value = place.left;
    menuTop.value = place.top;
  });
}

function syncGlide(): void {
  glide.value = glideStyle(menu.value, menu.value?.querySelectorAll<HTMLElement>('[role="option"]')[activeOptionIndex.value]);
}

function fillOrigin(): void {
  fillMenuOrigin(origin.value, trigger.value, menu.value, props.label);
}

async function openMenu(): Promise<void> {
  if (isDisabled.value || isOpen.value) return;

  resolvedPalette.value = typeof attrs["data-palette"] === "string"
    ? attrs["data-palette"]
    : root.value?.closest<HTMLElement>("[data-palette]")?.dataset.palette;

  const selectedIndex = props.options.findIndex(
    (option) => isOptionSelected(option) && !option.disabled,
  );

  activeOptionIndex.value =
    selectedIndex >= 0 ? selectedIndex : findFirstEnabledOptionIndex();
  // Reopened while still folding back: it is already on screen, so just turn around.
  const turningBack = isClosing.value;
  isOpen.value = true;
  isClosing.value = false;
  if (turningBack) {
    await nextTick();
    expandFromTrigger(trigger.value, menu.value);
    return;
  }
  glide.value = null;
  await nextTick();

  if (supportsPopover.value && !menu.value?.matches(":popover-open")) {
    menu.value?.showPopover();
  }
  fillOrigin();
  positionMenu();
  await nextTick();
  await nextTick();
  syncGlide();
  if (!isOpen.value) return;
  revealActiveOption();
  expandFromTrigger(trigger.value, menu.value);
}

function handleTriggerPointerDown(event: PointerEvent): void {
  if (isDisabled.value || isOpen.value || !trigger.value) return;
  beginPressSelect(event, { ...pressOptions, trigger: trigger.value });
}

function closeMenu(): void {
  if (!isOpen.value) return;
  isOpen.value = false;
  isClosing.value = true;
  // The field already shows the new value: carry it along while the list folds back.
  void nextTick(() => {
    if (!isClosing.value) return;
    fillOrigin();
    collapseToTrigger(trigger.value, menu.value, () => {
      if (isOpen.value) return;
      isClosing.value = false;
      if (supportsPopover.value && menu.value?.matches(":popover-open")) menu.value.hidePopover();
    });
  });
}

/** Only the list scrolls; the page behind it must stay where it is. */
function revealActiveOption(): void {
  const list = menu.value;
  const option = list?.querySelectorAll<HTMLElement>('[role="option"]')[activeOptionIndex.value];
  if (!list || !option || list.scrollHeight <= list.clientHeight) return;
  const header = growsUp.value ? 0 : origin.value?.offsetHeight ?? 0;
  const footer = growsUp.value ? origin.value?.offsetHeight ?? 0 : 0;
  if (option.offsetTop - header < list.scrollTop) list.scrollTop = option.offsetTop - header - 6;
  else if (option.offsetTop + option.offsetHeight + footer > list.scrollTop + list.clientHeight) list.scrollTop = option.offsetTop + option.offsetHeight + footer - list.clientHeight + 6;
}

watch(activeOptionIndex, syncGlide, { flush: "post" });
watch(selectedValues, () => { if (isOpen.value && props.multiple) { fillOrigin(); syncGlide(); } }, { flush: "post" });

function handleMenuPointerDown(event: PointerEvent): void {
  const list = menu.value;
  // A long list still has to scroll under the finger.
  if (!list || !(event.target as Element).closest('[role="option"]') || (event.pointerType !== "mouse" && list.scrollHeight > list.clientHeight + 1)) return;
  beginPressSelect(event, { ...pressOptions, trigger: list, alreadyOpen: true });
}

const pressOptions = {
  panel: () => menu.value,
  itemSelector: '[role="option"]:not([disabled])',
  open: () => { trigger.value?.focus({ preventScroll: true }); void openMenu(); },
  close: closeMenu,
  hover: (item: HTMLElement) => activateOption(Array.from(menu.value?.querySelectorAll('[role="option"]') ?? []).indexOf(item)),
};

function toggleMenu(): void {
  if (isOpen.value) {
    closeMenu();
    return;
  }

  void openMenu();
}

function selectOption(option: SelectOption): void {
  if (option.disabled) return;

  if (props.multiple) {
    model.value = isOptionSelected(option)
      ? selectedValues.value.filter((value) => value !== option.value)
      : [...selectedValues.value, option.value];
    return;
  }

  model.value = option.value;
  closeMenu();
  void nextTick(() => trigger.value?.focus());
}

function isOptionSelected(option: SelectOption): boolean {
  return selectedValues.value.includes(option.value);
}

function activateOption(index: number): void {
  if (props.options[index]?.disabled) return;

  activeOptionIndex.value = index;
}

function handleKeydown(event: KeyboardEvent): void {
  if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
    event.preventDefault();

    if (!isOpen.value) {
      void openMenu();
      return;
    }
  }

  if (event.key === "ArrowDown") {
    activeOptionIndex.value = findNextEnabledOptionIndex(
      activeOptionIndex.value,
      1,
    );
  }

  if (event.key === "ArrowUp") {
    activeOptionIndex.value = findNextEnabledOptionIndex(
      activeOptionIndex.value,
      -1,
    );
  }

  if (event.key === "Home") {
    activeOptionIndex.value = findFirstEnabledOptionIndex();
  }

  if (event.key === "End") {
    activeOptionIndex.value = findNextEnabledOptionIndex(0, -1);
  }

  if (isOpen.value && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) void nextTick(revealActiveOption);

  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();

    if (!isOpen.value) {
      void openMenu();
      return;
    }

    const option = props.options[activeOptionIndex.value];

    if (option) selectOption(option);
  }

  if (event.key === "Escape" && isOpen.value) {
    // Only the list closes; a dialog around it stays open.
    event.preventDefault();
    event.stopPropagation();
    closeMenu();
  }

  if (event.key === "Tab") {
    closeMenu();
  }
}

function handleDocumentPointerDown(event: PointerEvent): void {
  if (isOpen.value && !root.value?.contains(event.target as Node)) {
    closeMenu();
  }
}

function handleNativeToggle(): void {
  if (!menu.value?.matches(":popover-open")) isOpen.value = false;
}

function handleViewportChange(event: Event): void {
  // Scrolling the list itself must not measure and place it again.
  if (!isOpen.value || (event.target instanceof Node && menu.value?.contains(event.target))) return;
  positionMenu();
}

watch(isDisabled, (disabled) => {
  if (disabled) closeMenu();
});

onMounted(() => {
  supportsPopover.value = "showPopover" in HTMLElement.prototype;
  document.addEventListener("pointerdown", handleDocumentPointerDown, true);
  window.addEventListener("resize", handleViewportChange);
  window.addEventListener("scroll", handleViewportChange, true);
});

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", handleDocumentPointerDown, true);
  window.removeEventListener("resize", handleViewportChange);
  window.removeEventListener("scroll", handleViewportChange, true);
});
</script>

<template>
  <div
    ref="root"
    data-balsa="select"
    :data-theme="theme.explicitPresentation.value?.id"
    :data-theme-base="theme.explicitPresentation.value?.base"
    :data-rounded="props.rounded"
    :data-variant="props.variant"
    :style="theme.explicitPresentation.value?.style"
  >
    <label v-if="props.label" :for="props.id" :class="fieldLabelClasses">
      {{ props.label }}
      <span v-if="props.required" class="text-balsa-primary" aria-hidden="true"
        >*</span
      >
    </label>
    <div class="relative">
      <button
        v-bind="controlAttrs"
        ref="trigger"
        :id="props.id"
        type="button"
        :disabled="isDisabled"
        :aria-busy="ariaBusy"
        :aria-invalid="ariaInvalid"
        :aria-required="props.required"
        :aria-describedby="describedBy"
        :aria-expanded="isOpen"
        :aria-controls="menuId"
        :aria-activedescendant="activeDescendant"
        :class="controlClasses"
        data-balsa-control
        aria-haspopup="listbox"
        role="combobox"
        @pointerdown="handleTriggerPointerDown"
        @click="toggleMenu"
        @keydown="handleKeydown"
      >
        <slot
          name="selected"
          :option="selectedOption"
          :options="selectedOptions"
          :text="triggerText"
        >
          {{ triggerText }}
        </slot>
      </button>
      <div
        data-balsa="select-popover"
        :data-theme="portalPresentation.id"
        :data-theme-base="portalPresentation.base"
        :data-palette="resolvedPalette"
        :data-shadow="props.shadow"
        :id="menuId"
        ref="menu"
        popover="manual"
        :class="menuClasses"
        :style="[menuStyle, portalPresentation.style]"
        role="listbox"
        :aria-multiselectable="props.multiple || undefined"
        :data-unified="growsUp ? 'up' : 'down'"
        @toggle="handleNativeToggle"
        @pointerdown="handleMenuPointerDown"
      >
        <div ref="origin" class="menu-origin" aria-hidden="true" @click="closeMenu"></div>
        <span v-if="glide" class="menu-glide" :style="glide" aria-hidden="true"></span>
        <button
          v-for="option in props.options"
          :key="option.value"
          :id="`${props.id}-option-${props.options.indexOf(option)}`"
          type="button"
          role="option"
          :disabled="option.disabled"
          :aria-selected="isOptionSelected(option)"
          :data-active="props.options.indexOf(option) === activeOptionIndex || undefined"
          :class="optionClasses[option.value]"
          @pointerenter="activateOption(props.options.indexOf(option))"
          @click="selectOption(option)"
        >
          <slot
            name="option"
            :option="option"
            :selected="isOptionSelected(option)"
            :active="props.options.indexOf(option) === activeOptionIndex"
          >
            <span>{{ option.label }}</span>
          </slot>
          <Icon
            v-if="isOptionSelected(option)"
            :icon="Check"
            size="md"
            class="shrink-0"
          />
        </button>
      </div>
      <Icon :icon="currentIcon" size="md" :class="iconClasses" />
    </div>
    <span v-if="props.hint" :id="hintId" :class="fieldHintClasses">
      {{ props.hint }}
    </span>
    <span
      v-if="effectiveStatusMessage"
      :id="statusId"
      :role="statusRole"
      class="mt-balsa-xs block text-sm font-medium text-balsa-destructive"
    >
      {{ effectiveStatusMessage }}
    </span>
  </div>
</template>
