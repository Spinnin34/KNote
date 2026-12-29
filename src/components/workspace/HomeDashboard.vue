<script setup lang="ts">
import { isSharedPageId } from '@/domain/live/shared-pages';
import { computed, ref } from 'vue';
import type { LucideIcon } from '@lucide/vue';
import HomeFilm from '@/components/home/HomeFilm.vue';
import RibbedGlass from '@/components/home/RibbedGlass.vue';
import StarterPicker from '@/components/home/StarterPicker.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import Link from '@/components/ui/Link.vue';
import Modal from '@/components/ui/Modal.vue';
import Progress from '@/components/ui/Progress.vue';
import Tabs from '@/components/ui/Tabs.vue';
import type { StarterId } from '@/domain/workspace/starters';
import type { PageType, TodayTask, WorkspacePage } from '@/domain/workspace/types';
import { ArrowUpRight, Clock3, CornerDownLeft, Files, LayoutTemplate, Plus, Star, StickyNote, X } from '@lucide/vue';

const {
  dateLabel,
  greeting,
  todayDoneCount,
  todayTasks,
  pages,
  focusProject,
  projectCompletion,
  pageIcon,
  pageIconStyle,
  pageTypeLabel,
  formatRelative,
  firstTime = false,
  startingUp = false,
} = defineProps<{
  dateLabel: string;
  greeting: string;
  todayDoneCount: number;
  todayTasks: TodayTask[];
  pages: WorkspacePage[];
  focusProject: WorkspacePage | null;
  projectCompletion: number;
  pageIcon: (page: WorkspacePage) => LucideIcon;
  pageIconStyle: (page: WorkspacePage) => Record<string, string>;
  pageTypeLabel: (type: PageType) => string;
  formatRelative: (timestamp: number) => string;
  /** Nothing here yet and nobody has said how to start. */
  firstTime?: boolean;
  startingUp?: boolean;
}>();

const view = ref('recent');
const templatesOpen = ref(false);
const taskDraft = ref('');
const folders = computed(() => new Map(pages.filter(page => page.type === 'folder').map(page => [page.id, page])));
const allPages = computed(() => pages.filter(page => page.type !== 'folder'));
const favorites = computed(() => pages.filter(page => page.favorite));
const views = computed(() => [
  { id: 'recent', label: 'Recientes', icon: Clock3, pages: allPages.value.slice(0, 7) },
  { id: 'favorites', label: `Favoritos (${favorites.value.length})`, icon: Star, pages: favorites.value },
  { id: 'all', label: `Todas (${allPages.value.length})`, icon: Files, pages: allPages.value },
]);
const completedEntries = computed(() => focusProject?.entries.filter((entry) => entry.status === 'Hecho').length ?? 0);
const quickCapture = defineModel<string>('quickCapture', { required: true });
const emit = defineEmits<{
  'create-page': [];
  'pick-starter': [id: StarterId | null];
  'select-page': [id: string];
  'capture-quick-note': [];
  'toggle-favorite': [page: WorkspacePage];
  'add-today-task': [title: string];
  'remove-today-task': [id: string];
  'today-task-changed': [id: string, done: boolean];
}>();

function openCreatePage(): void { emit('create-page'); }
function pickStarter(id: StarterId | null): void {
  templatesOpen.value = false;
  emit('pick-starter', id);
}
function setActive(id: string): void { emit('select-page', id); }
function captureQuickNote(): void {
  if (quickCapture.value.trim()) emit('capture-quick-note');
}
function onCaptureEnter(event: KeyboardEvent): void {
  if (event.isComposing || event.repeat) return;
  event.preventDefault();
  captureQuickNote();
}
function addTask(event?: KeyboardEvent): void {
  if (event?.isComposing || event?.repeat) return;
  const title = taskDraft.value.trim();
  if (!title || title.length > 500 || todayTasks.length >= 500) return;
  emit('add-today-task', title);
  taskDraft.value = '';
}
function todayTaskChanged(id: string, done: boolean): void { emit('today-task-changed', id, done); }
</script>

<template>
  <div class="knote-home-dashboard">
    <section class="knote-home-hero" aria-label="Inicio">
      <RibbedGlass />
      <header class="knote-home-heading">
        <p>{{ dateLabel }}</p>
        <h1>{{ greeting }}</h1>
        <div class="knote-home-actions">
          <Button variant="solid" size="md" :prefix-icon="Plus" @click="openCreatePage()">Nueva página</Button>
          <Button v-if="!firstTime" variant="glass" color="neutral" size="md" :prefix-icon="LayoutTemplate" aria-haspopup="dialog" @click="templatesOpen = true">Plantillas</Button>
        </div>
      </header>
      <HomeFilm class="knote-home-film" src="/media/portada.mp4" loop="/media/portada-bucle.mp4" poster="/media/portada.webp" title="Esto es KNote" duration="0:20" />
      <Card variant="glass" padding="sm" class="knote-quick-capture">
        <Icon :icon="StickyNote" size="md" />
        <Input id="quick-capture" v-model="quickCapture" label="Captura rápida" placeholder="Escribe una idea…" size="sm" variant="surface" @keydown.enter="onCaptureEnter" />
        <Button variant="soft" color="neutral" size="sm" :prefix-icon="CornerDownLeft" aria-label="Guardar idea" title="Guardar idea (Intro)" :disabled="!quickCapture.trim()" @click="captureQuickNote" />
      </Card>
    </section>

    <section v-if="firstTime" class="knote-home-band" aria-labelledby="home-start">
      <h2 id="home-start">¿Cómo quieres empezar?</h2>
      <StarterPicker first :busy="startingUp" @pick="pickStarter" />
    </section>
    <div v-else class="knote-dashboard-grid">
      <Tabs id="home-pages" v-model="view" :items="views" label="Páginas" type="underline" size="sm" :panel-surface="false" class="knote-home-tabs">
        <template v-for="tab in views" :key="tab.id" #[tab.id]>
          <p v-if="!tab.pages.length" class="knote-home-empty">
            {{ tab.id === 'favorites' ? 'Marca una página con la estrella para verla aquí.' : 'Guarda una idea o crea tu primera página para verla aquí.' }}
          </p>
          <ul v-else class="knote-recent-list">
            <li v-for="page in tab.pages" :key="page.id" :style="pageIconStyle(page)">
              <Icon :icon="pageIcon(page)" size="md" class="knote-home-page-icon" />
              <div class="knote-home-page-info">
                <Link :href="'#' + encodeURIComponent(page.id)" variant="text" size="sm" :title="page.title || 'Sin título'" class="knote-page-link" @click.exact.prevent="setActive(page.id)">
                  <span>{{ page.title || 'Sin título' }}</span>
                </Link>
                <div class="knote-home-location">
                  {{ pageTypeLabel(page.type) }}
                  <template v-if="isSharedPageId(page.id)"><span aria-hidden="true">·</span> Compartida contigo</template>
                  <template v-if="page.parentId && folders.has(page.parentId)">
                    <span aria-hidden="true">·</span>
                    <Link :href="'#' + encodeURIComponent(page.parentId)" variant="text" size="sm" @click.exact.prevent="setActive(page.parentId)">
                      <span>{{ folders.get(page.parentId)?.title || 'Sin título' }}</span>
                    </Link>
                  </template>
                </div>
              </div>
              <span class="knote-recent-time">{{ formatRelative(page.updatedAt) }}</span>
              <Button v-if="!isSharedPageId(page.id)" variant="soft" color="neutral" size="sm" :prefix-icon="Star" class="knote-home-star"
                :aria-pressed="page.favorite" :aria-label="'Favorito, ' + (page.title || 'Sin título')"
                :title="page.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos'" @click="emit('toggle-favorite', page)" />
            </li>
          </ul>
        </template>
      </Tabs>
      <div class="knote-dashboard-secondary">
        <section class="knote-section">
          <div class="knote-section-heading">
            <h2>Tareas de hoy</h2>
            <span v-if="todayTasks.length" class="knote-task-count" role="status">{{ todayDoneCount }} de {{ todayTasks.length }} {{ todayTasks.length === 1 ? 'completada' : 'completadas' }}</span>
          </div>
          <p v-if="!todayTasks.length" class="knote-home-empty">No tienes tareas para hoy.</p>
          <TransitionGroup v-else tag="ul" name="knote-row" class="knote-today-list">
            <li v-for="task in todayTasks" :key="task.id" :data-done="task.done">
              <Checkbox :id="'today-' + task.id" :model-value="task.done" :label="task.title" size="sm" variant="surface" @update:model-value="(done) => todayTaskChanged(task.id, Boolean(done))" />
              <span v-if="task.group" class="knote-task-group" :title="task.group">{{ task.group }}</span>
              <Button variant="soft" color="neutral" size="sm" :prefix-icon="X" class="knote-remove-task" :aria-label="'Quitar tarea ' + task.title" title="Quitar tarea" @click="emit('remove-today-task', task.id)" />
            </li>
          </TransitionGroup>
          <div v-if="todayTasks.length < 500" class="knote-add-task">
            <Input id="today-task" v-model="taskDraft" label="Nueva tarea" placeholder="Añadir una tarea…" :maxlength="500" size="sm" variant="surface" @keydown.enter="addTask" />
            <Button variant="soft" color="neutral" size="sm" :prefix-icon="Plus" aria-label="Añadir tarea" :disabled="!taskDraft.trim() || taskDraft.length > 500" @click="addTask()" />
          </div>
          <p v-else class="knote-home-empty">Quita una tarea para añadir otra. El límite es de 500.</p>
        </section>
        <section v-if="focusProject" class="knote-section knote-focus-section">
          <div class="knote-section-heading knote-section-heading--compact">
            <h2>Proyecto reciente</h2>
          </div>
          <Card variant="glass" padding="md" class="knote-focus-card">
            <div class="knote-focus-topline"><span class="knote-focus-icon" :style="pageIconStyle(focusProject)"><Icon :icon="pageIcon(focusProject)" size="md" /></span><div><strong>{{ focusProject.title || 'Sin título' }}</strong><small>{{ pageTypeLabel(focusProject.type) }} · {{ focusProject.entries.length }} {{ focusProject.entries.length === 1 ? 'elemento' : 'elementos' }}</small></div><span class="knote-task-count">{{ projectCompletion }}%</span></div>
            <Progress :label="completedEntries + ' de ' + focusProject.entries.length + (focusProject.entries.length === 1 ? ' tarea completada' : ' tareas completadas')" :value="projectCompletion" :show-value="false" color="info" size="sm" class="knote-project-progress" />
            <div class="knote-focus-bottom"><Link :href="'#' + encodeURIComponent(focusProject.id)" variant="text" size="sm" :suffix-icon="ArrowUpRight" @click.exact.prevent="setActive(focusProject.id)">Abrir proyecto</Link></div>
          </Card>
        </section>
      </div>
    </div>

    <section class="knote-home-band" aria-labelledby="home-film">
      <h2 id="home-film">KNote en 38 segundos</h2>
      <HomeFilm src="/media/lanzamiento.mp4" poster="/media/lanzamiento.webp" title="KNote en 38 segundos" duration="0:38" />
    </section>

    <Modal id="home-templates" v-model="templatesOpen" title="Plantillas" description="Se añaden a tu espacio en una carpeta propia, sin tocar lo que ya tienes." variant="glass" color="neutral" size="lg" close-label="Cerrar plantillas">
      <StarterPicker v-if="templatesOpen" :busy="startingUp" @pick="pickStarter" />
    </Modal>
  </div>
</template>
