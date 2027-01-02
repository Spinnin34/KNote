<script setup lang="ts">
import { House, Search, Settings, SquarePen, Trash2, X } from '@lucide/vue';
import { computed, nextTick, ref, watch } from 'vue';
import SidebarTree from '@/components/SidebarTree.vue';
import Avatar from '@/components/ui/Avatar.vue';
import Drawer from '@/components/ui/Drawer.vue';
import Icon from '@/components/ui/Icon.vue';
import type { SidebarGroup, SidebarItem } from '@/components/ui/Sidebar.vue';

const props = defineProps<{
  groups: readonly SidebarGroup[];
  activeId: string;
  /** The folders the open page is inside of, so it can be seen in its place. */
  ancestors: readonly string[];
  account: { name: string; status: string; state: string; initials: string; picture?: string; canOpen: boolean };
}>();
const emit = defineEmits<{ open: [id: string]; menu: [item: SidebarItem, point: { x: number; y: number }]; add: [item: SidebarItem]; home: []; create: []; account: []; settings: []; trash: [] }>();
const model = defineModel<boolean>({ default: false });

const query = ref('');
const chosen = ref('private');
const expanded = ref(new Set<string>());
const list = ref<HTMLElement | null>(null);

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es');
const group = computed(() => props.groups.find((item) => item.id === chosen.value) ?? props.groups.find((item) => item.id === 'private') ?? props.groups[0]);
/** Every page once, however deep it is. */
const found = computed<SidebarItem[]>(() => {
  const wanted = plain(query.value.trim());
  if (!wanted) return [];
  const seen = new Map<string, SidebarItem>();
  const walk = (items: readonly SidebarItem[]) => items.forEach((item) => {
    if (plain(item.label).includes(wanted) && !seen.has(item.id)) seen.set(item.id, { ...item, children: undefined });
    if (item.children) walk(item.children);
  });
  props.groups.forEach((item) => walk(item.items));
  return [...seen.values()].sort((a, b) => plain(a.label).indexOf(wanted) - plain(b.label).indexOf(wanted));
});
const shown = computed(() => query.value.trim() ? found.value : group.value?.items ?? []);

watch(model, (open) => {
  if (!open) return;
  query.value = '';
  expanded.value = new Set([...expanded.value, ...props.ancestors]);
  // The sheet is still on its way in: scrolling the list alone never moves the page.
  void nextTick(() => {
    const scroller = list.value;
    const current = scroller?.querySelector<HTMLElement>('[aria-current="page"]');
    if (scroller && current) scroller.scrollTop = Math.max(0, current.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 90);
  });
});
watch([query, chosen], () => { if (list.value) list.value.scrollTop = 0; });

const itemClasses = (item: SidebarItem) => 'flex w-full items-center text-left no-underline' + (item.id === props.activeId ? ' is-active' : '');
function open(item: SidebarItem): void {
  if (item.disabled) return;
  model.value = false;
  emit('open', item.id);
}
function toggle(item: SidebarItem): void {
  if (!item.children?.length) { open(item); return; }
  const next = new Set(expanded.value);
  if (!next.delete(item.id)) next.add(item.id);
  expanded.value = next;
}
function openFirst(): void {
  if (found.value[0]) open(found.value[0]);
}
</script>

<template>
  <Drawer id="knote-pages-sheet" v-model="model" title="Tus páginas" side="bottom" size="lg" show-handle close-label="Cerrar páginas" initial-focus=".knote-pages-top button">
    <div class="knote-pages">
      <div class="knote-pages-top">
        <button type="button" class="knote-pages-account" :disabled="!account.canOpen" aria-label="Tu cuenta" @click="emit('account')">
          <Avatar :src="account.picture" :label="account.name" :fallback="account.initials" size="sm" shape="circle" loading="eager" />
          <span><strong>{{ account.name }}</strong><small class="knote-account-status" :data-state="account.state">{{ account.status }}</small></span>
        </button>
        <button type="button" class="knote-pages-round" aria-label="Ajustes" @click="emit('settings')"><Icon :icon="Settings" /></button>
        <button type="button" class="knote-pages-round" aria-label="Cerrar páginas" @click="model = false"><Icon :icon="X" /></button>
      </div>
      <label class="knote-pages-search">
        <Icon :icon="Search" />
        <input v-model="query" type="search" placeholder="Buscar una página" aria-label="Buscar una página" enterkeyhint="go" autocomplete="off" autocapitalize="off" @keydown.enter.prevent="openFirst" />
        <button v-if="query" type="button" aria-label="Borrar búsqueda" @click="query = ''"><Icon :icon="X" /></button>
      </label>
      <div v-if="!query.trim()" class="knote-pages-quick">
        <button type="button" :aria-current="activeId === 'home' ? 'page' : undefined" @click="model = false; emit('home')"><Icon :icon="House" />Inicio</button>
        <button type="button" @click="emit('create')"><Icon :icon="SquarePen" />Nueva página</button>
      </div>
      <div v-if="!query.trim() && groups.length > 1" class="knote-pages-groups" role="group" aria-label="Qué páginas ver">
        <button v-for="item in groups" :key="item.id" type="button" :aria-pressed="item.id === group?.id" @click="chosen = item.id">{{ item.id === 'private' ? 'Todas' : item.id === 'shared' ? 'Compartidas' : item.label }}</button>
      </div>
      <nav ref="list" class="knote-pages-list" data-pull-from aria-label="Páginas">
        <SidebarTree
          v-if="shown.length" :items="shown" :active-id="activeId" :collapsed="false" collapsible="none" :expanded="expanded" :item-classes="itemClasses" label-classes="min-w-0 flex-1 truncate"
          @select="toggle" @open="open" @menu="(item, point) => emit('menu', item, point)" @add="emit('add', $event)"
        />
        <p v-else class="knote-pages-empty" role="status">{{ query.trim() ? 'Ninguna página se llama así.' : 'Aún no hay páginas.' }}</p>
        <button v-if="!query.trim()" type="button" class="knote-pages-trash" @click="emit('trash')"><Icon :icon="Trash2" />Papelera</button>
      </nav>
    </div>
  </Drawer>
</template>
