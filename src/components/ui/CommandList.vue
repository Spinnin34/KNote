<script setup lang="ts">
import { LoaderCircle, Search } from "@lucide/vue";
import { computed, nextTick, ref, watch } from "vue";
import type { LayerVariant } from "./anchored-layer";
import type { CommandGroup, CommandItem } from "./command";
import { roundedClasses, type Rounded } from "./form";
import type { Shadow } from "./theme";
import Icon from "./Icon.vue";

const props = withDefaults(
  defineProps<{
    id: string;
    label: string;
    groups: readonly CommandGroup[];
    placeholder?: string;
    loading?: boolean;
    open?: boolean;
    dropdown?: boolean;
    variant?: LayerVariant;
    rounded?: Rounded;
    shadow?: Shadow;
  }>(),
  {
    placeholder: "Search commands",
    loading: false,
    open: true,
    dropdown: false,
    variant: "surface",
    rounded: "xl",
    shadow: "auto",
  },
);
const emit = defineEmits<{
  select: [item: CommandItem];
  escape: [];
  open: [];
  close: [];
}>();
const query = defineModel<string>("query", { default: "" });
const activeIndex = ref(0);
const listbox = ref<HTMLElement | null>(null);

// Normalize long document bodies once per change, independently of the typed query.
const searchIndex = computed(() => props.groups.map(group => ({
  group,
  entries: group.items.map(item => {
    const title = normalize(item.label);
    return { item, title, text: [title, normalize((item.keywords ?? []).join(" "))].join(" ") };
  }),
})));
const filteredGroups = computed(() => {
  const queryText = normalize(query.value.trim());
  if (!queryText) return props.groups.filter(group => group.items.length > 0);
  const words = queryText.split(/\s+/);
  return searchIndex.value.map(({ group, entries }) => {
    const titles: CommandItem[] = [];
    const others: CommandItem[] = [];
    for (const { item, title, text } of entries) {
      if (words.every(word => title.includes(word))) titles.push(item);
      else if (words.every(word => text.includes(word))) others.push(item);
    }
    return { ...group, items: [...titles, ...others] };
  }).filter(group => group.items.length > 0);
});
const items = computed(() => filteredGroups.value.flatMap((group) => group.items));
const itemIndexes = computed(() => new Map(items.value.map((item, index) => [item.id, index])));
const activeItem = computed(() => items.value[activeIndex.value]);
const activeId = computed(() =>
  props.open && activeItem.value && !activeItem.value.disabled ? `${props.id}-item-${activeItem.value.id}` : undefined,
);
const variantClasses: Readonly<Record<LayerVariant, string[]>> = {
  surface: ["border-balsa-border-strong bg-balsa-surface-elevated text-balsa-surface-elevated-foreground"],
  outline: ["border-balsa-border-strong bg-balsa-background text-balsa-foreground"],
  soft: ["border-balsa-border bg-balsa-muted text-balsa-foreground"],
  glass: ["border-balsa-border/70 bg-balsa-surface/80 text-balsa-surface-foreground backdrop-balsa"],
};
/*
 * `data-shadow` is emitted in both modes. It used to be bound only when
 * `dropdown` was set, so an inline command list accepted a `shadow` prop and
 * discarded it: the explicit none/sm/md/lg rules key on the attribute, and
 * without it there was nothing for them to match.
 */
const rootClasses = computed(() => (props.dropdown ? "relative" : "overflow-hidden"));
const queryClasses = computed(() => [
  "flex items-center gap-balsa-md px-balsa-lg",
  props.dropdown
    ? ["border shadow-balsa-surface", roundedClasses[props.rounded], variantClasses[props.variant]]
    : "border-b border-balsa-border",
]);
const listboxClasses = computed(() => [
  "max-h-80 overflow-y-auto p-balsa-xs",
  props.dropdown
    ? [
        "absolute left-0 right-0 z-30 mt-balsa-xs border shadow-balsa-panel",
        roundedClasses[props.rounded],
        variantClasses[props.variant],
      ]
    : "",
]);

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase();
}

function move(direction: 1 | -1): void {
  if (!items.value.some((item) => !item.disabled)) return;
  let next = activeIndex.value;
  do {
    next = (next + direction + items.value.length) % items.value.length;
  } while (items.value[next]?.disabled);
  activeIndex.value = next;
  scrollActiveIntoView();
}

function select(item: CommandItem | undefined): void {
  if (!item || item.disabled) return;
  emit("select", item);
}

function openList(): void {
  emit("open");
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return;
  if (event.key === "ArrowDown") {
    event.preventDefault();
    if (!props.open) {
      openList();
      return;
    }
    move(1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    if (!props.open) {
      openList();
      return;
    }
    move(-1);
  } else if (event.key === "Home") {
    event.preventDefault();
    activeIndex.value = 0;
    scrollActiveIntoView();
  } else if (event.key === "End") {
    event.preventDefault();
    activeIndex.value = Math.max(0, items.value.length - 1);
    scrollActiveIntoView();
  } else if (event.key === "Enter") {
    event.preventDefault();
    select(activeItem.value);
  } else if (event.key === "Escape") {
    event.preventDefault();
    emit("escape");
  } else if (event.key === "Tab") {
    emit("close");
  }
}

function handleListboxKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    emit("escape");
  } else if (event.key === "Tab") {
    emit("close");
  }
}

function itemClasses(item: CommandItem, index: number): string[] {
  return [
    "flex min-h-9 w-full items-center gap-balsa-sm rounded-md px-balsa-md py-balsa-2xs text-left text-sm outline-none transition-colors",
    index === activeIndex.value
      ? "bg-balsa-selected text-balsa-selected-foreground"
      : "text-inherit",
    item.disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
  ];
}

function itemIndex(item: CommandItem): number {
  return itemIndexes.value.get(item.id) ?? -1;
}

function scrollActiveIntoView(): void {
  void nextTick(() => {
    const panel = listbox.value;
    const option = activeId.value && document.getElementById(activeId.value);
    if (!panel || !option) return;
    const bounds = panel.getBoundingClientRect();
    const rect = option.getBoundingClientRect();
    if (rect.top < bounds.top) panel.scrollTop += rect.top - bounds.top;
    else if (rect.bottom > bounds.bottom) panel.scrollTop += rect.bottom - bounds.bottom;
  });
}

watch([query, items], () => {
  activeIndex.value = Math.max(0, items.value.findIndex((item) => !item.disabled));
  if (listbox.value) listbox.value.scrollTop = 0;
  scrollActiveIntoView();
});

</script>

<template>
  <div data-balsa="command-list" :data-dropdown="props.dropdown || undefined" :class="rootClasses">
    <div :data-shadow="props.shadow" :class="queryClasses">
      <Icon :icon="Search" size="md" class="text-balsa-muted-foreground" />
      <input
        v-model="query"
        type="search"
        role="combobox"
        :aria-label="props.label"
        :aria-controls="`${props.id}-listbox`"
        :aria-expanded="props.open"
        :aria-activedescendant="activeId"
        aria-autocomplete="list"
        :placeholder="props.placeholder"
        autocomplete="off"
        class="h-10 min-w-0 flex-1 bg-transparent text-sm text-balsa-input-foreground outline-none placeholder:text-balsa-muted-foreground"
        @click="openList"
        @focus="openList"
        @input="openList"
        @keydown="handleKeydown"
      />
      <Icon v-if="props.loading" :icon="LoaderCircle" size="md" class="animate-spin text-balsa-info" />
    </div>

    <div
      v-if="props.open"
      ref="listbox"
      :id="`${props.id}-listbox`"
      data-balsa="command-listbox"
      :data-shadow="props.shadow"
      role="listbox"
      :aria-label="props.label"
      :class="listboxClasses"
      @keydown="handleListboxKeydown"
    >
      <div v-if="props.loading" class="px-balsa-md py-balsa-3xl text-center text-sm text-balsa-muted-foreground">
        <slot name="loading">Loading commands…</slot>
      </div>
      <div
        v-else-if="filteredGroups.length === 0"
        class="px-balsa-md py-balsa-3xl text-center text-sm text-balsa-muted-foreground"
      >
        <slot name="empty">No commands found.</slot>
      </div>
      <section
        v-for="group in filteredGroups"
        v-else
        :key="group.id"
        role="group"
        :aria-labelledby="`${props.id}-group-${group.id}`"
        class="not-first:mt-2"
      >
        <div
          :id="`${props.id}-group-${group.id}`"
          class="px-balsa-md py-balsa-xs text-xs font-medium uppercase tracking-wider text-balsa-muted-foreground"
        >
          {{ group.label }}
        </div>
        <button
          v-for="item in group.items"
          :id="`${props.id}-item-${item.id}`"
          :key="item.id"
          type="button"
          role="option"
          tabindex="-1"
          :aria-selected="item.id === activeItem?.id"
          :disabled="item.disabled"
          :class="itemClasses(item, itemIndex(item))"
          @pointermove="!item.disabled && (activeIndex = itemIndex(item))"
          @focus="activeIndex = itemIndex(item)"
          @click="select(item)"
        >
          <span v-if="item.icon" data-command-icon class="inline-grid shrink-0 place-items-center"><Icon :icon="item.icon" size="md" /></span>
          <span class="min-w-0 flex-1">
            <span class="block truncate">{{ item.label }}</span>
            <span v-if="item.description" data-command-description class="block truncate text-xs text-balsa-muted-foreground">{{ item.description }}</span>
          </span>
          <span v-if="item.shortcut" data-command-shortcut class="text-xs text-current/70">{{ item.shortcut }}</span>
        </button>
      </section>
    </div>
  </div>
</template>
