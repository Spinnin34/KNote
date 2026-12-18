<script setup lang="ts">
import { computed } from 'vue';
import type { LucideIcon } from '@lucide/vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import Link from '@/components/ui/Link.vue';
import Progress from '@/components/ui/Progress.vue';
import Separator from '@/components/ui/Separator.vue';
import type { PageType, TodayTask, WorkspacePage } from '@/domain/workspace/types';
import { ArrowRight, ArrowUpRight, Plus, StickyNote } from '@lucide/vue';

const {
  dateLabel,
  greeting,
  homeTasksRemaining,
  pageCount,
  favoriteCount,
  todayDoneCount,
  todayTasks,
  recentPages,
  recentFolder,
  focusProject,
  projectCompletion,
  pageIcon,
  pageIconStyle,
  pageTypeLabel,
  formatRelative,
} = defineProps<{
  dateLabel: string;
  greeting: string;
  homeTasksRemaining: number;
  pageCount: number;
  favoriteCount: number;
  todayDoneCount: number;
  todayTasks: TodayTask[];
  recentPages: WorkspacePage[];
  recentFolder: WorkspacePage | null;
  focusProject: WorkspacePage | null;
  projectCompletion: number;
  pageIcon: (page: WorkspacePage) => LucideIcon;
  pageIconStyle: (page: WorkspacePage) => Record<string, string>;
  pageTypeLabel: (type: PageType) => string;
  formatRelative: (timestamp: number) => string;
}>();

const completedEntries = computed(() => focusProject?.entries.filter((entry) => entry.status === 'Hecho').length ?? 0);
const quickCapture = defineModel<string>('quickCapture', { required: true });
const emit = defineEmits<{
  'create-page': [];
  'select-page': [id: string];
  'capture-quick-note': [];
  'today-task-changed': [id: string, done: boolean];
}>();

function openCreatePage(): void { emit('create-page'); }
function setActive(id: string): void { emit('select-page', id); }
function captureQuickNote(): void {
  if (quickCapture.value.trim()) emit('capture-quick-note');
}
function onCaptureEnter(event: KeyboardEvent): void {
  if (event.isComposing || event.repeat) return;
  event.preventDefault();
  captureQuickNote();
}
function todayTaskChanged(id: string, done: boolean): void { emit('today-task-changed', id, done); }
</script>

<template>
  <div class="knote-home-dashboard">
    <header class="knote-home-heading">
      <div>
        <p>{{ dateLabel }}</p>
        <h1>{{ greeting }}</h1>
      </div>
      <Button variant="solid" size="sm" :prefix-icon="Plus" @click="openCreatePage()">Nueva página</Button>
    </header>
    <Card variant="glass" padding="sm" class="knote-quick-capture">
      <Icon :icon="StickyNote" size="md" />
      <Input id="quick-capture" v-model="quickCapture" label="Captura rápida" placeholder="Escribe una idea…" size="sm" variant="surface" @keydown.enter="onCaptureEnter" />
      <Button variant="soft" color="neutral" size="sm" :prefix-icon="ArrowUpRight" aria-label="Guardar idea" title="Guardar idea" :disabled="!quickCapture.trim()" @click="captureQuickNote" />
    </Card>
    <div class="knote-stat-line" aria-label="Resumen de tu espacio">
      <div><strong>{{ homeTasksRemaining }}</strong><span>{{ homeTasksRemaining === 1 ? 'pendiente' : 'pendientes' }}</span></div>
      <Separator orientation="vertical" decorative class="knote-stat-separator" />
      <div><strong>{{ pageCount }}</strong><span>{{ pageCount === 1 ? 'página' : 'páginas' }}</span></div>
      <Separator orientation="vertical" decorative class="knote-stat-separator" />
      <div><strong>{{ favoriteCount }}</strong><span>{{ favoriteCount === 1 ? 'favorito' : 'favoritos' }}</span></div>
    </div>
    <div class="knote-dashboard-grid">
      <div class="knote-dashboard-primary">
        <section class="knote-section">
          <div class="knote-section-heading knote-section-heading--compact">
            <h2>Recientes</h2>
            <Link v-if="recentFolder" :href="'#' + recentFolder.id" variant="text" size="sm" :suffix-icon="ArrowRight" @click.prevent="setActive(recentFolder.id)">{{ recentFolder.title }}</Link>
          </div>
          <Card variant="glass" padding="sm" class="knote-glass-surface knote-list-card">
            <p v-if="!recentPages.length" class="knote-home-empty">Guarda una idea o crea tu primera página para verla aquí.</p>
            <ul v-else class="knote-recent-list">
              <li v-for="page in recentPages" :key="page.id">
                <Link :href="'#' + page.id" variant="text" size="sm" :prefix-icon="pageIcon(page)" :title="page.title || 'Sin título'" class="knote-page-link" :style="pageIconStyle(page)" @click.prevent="setActive(page.id)"><span>{{ page.title || 'Sin título' }}</span></Link>
                <Badge variant="outline" color="secondary" size="sm">{{ pageTypeLabel(page.type) }}</Badge>
                <span class="knote-recent-time">{{ formatRelative(page.updatedAt) }}</span>
              </li>
            </ul>
          </Card>
        </section>
      </div>
      <div class="knote-dashboard-secondary">
        <section class="knote-section">
          <div class="knote-section-heading knote-section-heading--compact">
            <h2>Tareas de hoy</h2>
            <Badge variant="outline" color="secondary" size="sm">{{ todayDoneCount }}/{{ todayTasks.length }}</Badge>
          </div>
          <Card variant="glass" padding="sm" class="knote-glass-surface knote-list-card">
            <p v-if="!todayTasks.length" class="knote-home-empty">No tienes tareas para hoy.</p>
            <ul v-else class="knote-today-list">
              <li v-for="task in todayTasks" :key="task.id" :data-done="task.done">
                <Checkbox :id="'today-' + task.id" :model-value="task.done" :label="task.title" size="sm" variant="surface" @update:model-value="(done) => todayTaskChanged(task.id, Boolean(done))" />
                <Badge variant="soft" color="secondary" size="sm">{{ task.group }}</Badge>
              </li>
            </ul>
          </Card>
        </section>
        <section v-if="focusProject" class="knote-section knote-focus-section">
          <div class="knote-section-heading knote-section-heading--compact">
            <h2>Proyecto reciente</h2>
          </div>
          <Card variant="glass" padding="md" class="knote-focus-card">
            <div class="knote-focus-topline"><span class="knote-focus-icon" :style="pageIconStyle(focusProject)"><Icon :icon="pageIcon(focusProject)" size="md" /></span><div><strong>{{ focusProject.title || 'Sin título' }}</strong><small>{{ pageTypeLabel(focusProject.type) }} · {{ focusProject.entries.length }} {{ focusProject.entries.length === 1 ? 'elemento' : 'elementos' }}</small></div><Badge variant="outline" color="secondary" size="sm">{{ projectCompletion }}%</Badge></div>
            <Progress :label="completedEntries + ' de ' + focusProject.entries.length + ' completadas'" :value="projectCompletion" :show-value="false" color="info" size="sm" class="knote-project-progress" />
            <div class="knote-focus-bottom"><Link :href="'#' + focusProject.id" variant="text" size="sm" :suffix-icon="ArrowUpRight" @click.prevent="setActive(focusProject.id)">Abrir proyecto</Link></div>
          </Card>
        </section>
      </div>
    </div>
  </div>
</template>
