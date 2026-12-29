import { entryCalendarDate, entryDateLabel, entryDescription } from '@/domain/workspace/entry-text';
import { computed, nextTick, type ComputedRef, type Ref } from 'vue';
import type { CalendarModelValue } from '@/components/ui/Calendar.vue';
import type { ToastItem } from '@/components/ui/ToastViewport.vue';
import type { BoardStatus, DatabaseViewState, PageEntry, PageSubtask, WorkspacePage } from '@/domain/workspace/types';
import { DEFAULT_DATABASE_PROPERTIES } from '@/domain/workspace/constants';
import { applyStatus } from '@/domain/database/properties';
import { entryTags } from '@/domain/workspace/normalizers';
import { taskPath } from '@/domain/workspace/task-tree';
import { makeId } from '@/domain/workspace/ids';

type DatabaseWorkspaceContext = {
  pages: Ref<WorkspacePage[]>;
  selectedId: Ref<string>;
  databaseViewStates: Ref<Record<string, DatabaseViewState>>;
  activePage: ComputedRef<WorkspacePage | null>;
  entryInspectorOpen: Ref<boolean>;
  deleteEntryModalOpen: Ref<boolean>;
  detailPageId: Ref<string | null>;
  detailEntryId: Ref<string | null>;
  entryInspectorScroll: Ref<HTMLElement | null>;
  newSubtaskTitle: Ref<string>;
  selectedDate: Ref<CalendarModelValue>;
  touchPage: (page: WorkspacePage) => void;
  notify: (title: string, description: string, color?: ToastItem['color']) => void;
};

export function useDatabaseWorkspace(context: DatabaseWorkspaceContext) {
  const {
    pages, selectedId, databaseViewStates, activePage, entryInspectorOpen,
    deleteEntryModalOpen, detailPageId, detailEntryId, entryInspectorScroll,
    newSubtaskTitle, selectedDate, touchPage, notify,
  } = context;
function defaultDatabaseViewState(page: WorkspacePage): DatabaseViewState {
  return {
    view: page.type === 'database' ? 'table' : 'board', query: '', filter: 'Todas', sort: 'manual',
    properties: [...DEFAULT_DATABASE_PROPERTIES], collapsedEntryIds: [],
  };
}
function getDatabaseViewState(pageId = selectedId.value): DatabaseViewState | null {
  const page = pages.value.find((item) => item.id === pageId);
  if (!page || (page.type !== 'board' && page.type !== 'database')) return null;
  return databaseViewStates.value[pageId] ?? defaultDatabaseViewState(page);
}
/** How this person sees the page: search, folded rows and the view on screen. */
const databaseState = computed(() => getDatabaseViewState());
function updateDatabaseState(change: Partial<DatabaseViewState>): void {
  const page = activePage.value;
  const current = page && getDatabaseViewState(page.id);
  if (current) databaseViewStates.value[page.id] = { ...current, ...change };
}
const detailPage = computed(() => pages.value.find((page) => page.id === detailPageId.value) ?? null);
const detailEntryPath = computed(() => detailPage.value && detailEntryId.value ? taskPath(detailPage.value.entries, detailEntryId.value) : []);
const detailEntry = computed(() => detailEntryPath.value.at(-1) ?? null);
const detailParent = computed(() => detailEntryPath.value.at(-2) ?? null);

function appendSubtask(page: WorkspacePage, parent: PageEntry, title: string, status: BoardStatus = 'Por hacer'): boolean {
  if (entrySubtasks(parent).length >= 100) {
    notify('Límite de subtareas alcanzado', 'Cada elemento admite hasta 100 subtareas directas.', 'warning');
    return false;
  }
  parent.subtasks = [...entrySubtasks(parent), { id: makeId(), title, status, done: status === 'Hecho' }];
  const folded = getDatabaseViewState(page.id);
  if (folded?.collapsedEntryIds.includes(parent.id)) databaseViewStates.value[page.id] = { ...folded, collapsedEntryIds: folded.collapsedEntryIds.filter((id) => id !== parent.id) };
  touchPage(page);
  return true;
}
function entrySubtasks(entry: PageEntry): PageSubtask[] {
  return entry.subtasks ?? [];
}
const detailSubtaskProgress = computed(() => {
  const subtasks = detailEntry.value ? entrySubtasks(detailEntry.value) : [];
  return { done: subtasks.filter((subtask) => subtask.done).length, total: subtasks.length };
});
function parseEntryTags(value: string): string[] {
  return [...new Set(value.split(',').map((tag) => tag.trim()).filter(Boolean))].slice(0, 12);
}
let returnTarget: HTMLElement | null = null;
function closeEntryDetails() {
  entryInspectorOpen.value = false;
  const target = returnTarget;
  void nextTick(() => { if (target?.isConnected) target.focus({ preventScroll: true }); });
}
function openEntryDetails(page: WorkspacePage, entry: PageEntry): void {
  if (document.activeElement instanceof HTMLElement && !document.activeElement.closest('.knote-entry-inspector')) returnTarget = document.activeElement;
  detailPageId.value = page.id;
  detailEntryId.value = entry.id;
  newSubtaskTitle.value = '';
  entryInspectorOpen.value = true;
  void nextTick(() => { if (entryInspectorScroll.value) {
    entryInspectorScroll.value.scrollTop = 0;
    document.getElementById('task-document-header')?.focus({ preventScroll: true });
  } });
}
function duplicateDetailEntry(): void {
  const page = detailPage.value;
  const entry = detailEntry.value;
  if (!page || !entry) return;
  function copyTask<T extends PageEntry>(task: T): T {
    return {
      ...task, id: makeId(), tags: entryTags(task),
      fields: task.fields && { ...task.fields },
      subtasks: entrySubtasks(task).map(copyTask),
    };
  }
  const copy = copyTask(entry);
  copy.title = `${entry.title || 'Sin título'} (copia)`;
  const siblings = detailParent.value ? detailParent.value.subtasks : page.entries;
  if (!siblings) return;
  siblings.splice(siblings.findIndex((item) => item.id === entry.id) + 1, 0, copy);
  touchPage(page);
  openEntryDetails(page, copy);
  notify('Elemento duplicado', copy.title);
}
function deleteDetailEntry(): void {
  const page = detailPage.value;
  const entry = detailEntry.value;
  if (!page || !entry) return;
  const parent = detailParent.value;
  if (parent) parent.subtasks = parent.subtasks?.filter((item) => item.id !== entry.id);
  else page.entries = page.entries.filter((item) => item.id !== entry.id);
  deleteEntryModalOpen.value = false;
  touchPage(page);
  if (parent) openEntryDetails(page, parent);
  else {
    closeEntryDetails();
    detailEntryId.value = null;
  }
  notify('Elemento eliminado', entry.title || 'Sin título');
}
function updateDetailTitle(value: string | number): void {
  if (!detailEntry.value) return;
  detailEntry.value.title = String(value);
  touchDetailEntry();
}
function updateDetailContent(value: string): void {
  if (!detailEntry.value) return;
  detailEntry.value.content = value;
  touchDetailEntry();
}
function touchDetailEntry(): void {
  if (detailPage.value) touchPage(detailPage.value);
}
function addDetailSubtask(): void {
  const title = newSubtaskTitle.value.trim();
  const entry = detailEntry.value;
  if (!entry) return;
  if (!title) {
    document.getElementById('entry-detail-new-subtask')?.focus();
    return;
  }
  const page = detailPage.value;
  if (!page || !appendSubtask(page, entry, title)) return;
  newSubtaskTitle.value = '';
  void nextTick(() => document.getElementById('entry-detail-new-subtask')?.focus({ preventScroll: true }));
}
function focusNewSubtask(): void {
  void nextTick(() => document.getElementById('entry-detail-new-subtask')?.focus({ preventScroll: true }));
}
function setDetailSubtaskTitle(subtaskId: string, value: string): void {
  const subtask = detailEntry.value ? entrySubtasks(detailEntry.value).find((item) => item.id === subtaskId) : undefined;
  if (!subtask) return;
  subtask.title = value;
  touchDetailEntry();
}
function setDetailSubtaskDone(subtaskId: string, done: boolean): void {
  const subtask = detailEntry.value ? entrySubtasks(detailEntry.value).find((item) => item.id === subtaskId) : undefined;
  if (!subtask) return;
  if (done) applyStatus(subtask, 'Hecho');
  else applyStatus(subtask, subtask.status === 'Hecho' ? 'Por hacer' : subtask.status);
  touchDetailEntry();
}
function entriesForSelectedDate(page: WorkspacePage): PageEntry[] {
  const selected = selectedDate.value;
  if (!(selected instanceof Date)) return [];
  return page.entries.filter((entry) => {
    const date = entryCalendarDate(entry);
    return date?.toDateString() === selected.toDateString();
  });
}
/** The next dated entries from today on, without the ones already listed for the selected day. */
function upcomingEntries(page: WorkspacePage, limit = 5): PageEntry[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const selected = selectedDate.value instanceof Date ? selectedDate.value.toDateString() : '';
  return page.entries
    .map((entry) => ({ entry, date: entryCalendarDate(entry) }))
    .filter((item): item is { entry: PageEntry; date: Date } => Boolean(item.date && item.date >= today && item.date.toDateString() !== selected))
    .sort((left, right) => left.date.getTime() - right.date.getTime())
    .slice(0, limit)
    .map(({ entry }) => entry);
}
function entryDoneChanged(page: WorkspacePage, entry: PageEntry, done: boolean): void {
  entry.done = done;
  entry.status = done ? 'Hecho' : 'Por hacer';
  touchPage(page);
}

  return {
    defaultDatabaseViewState, databaseState, updateDatabaseState, parseEntryTags, touchDetailEntry,
    detailPage, detailEntry, detailParent, closeEntryDetails, entrySubtasks, entryDescription,
    detailSubtaskProgress, openEntryDetails, duplicateDetailEntry, deleteDetailEntry,
    updateDetailTitle, updateDetailContent, addDetailSubtask, focusNewSubtask, setDetailSubtaskTitle, setDetailSubtaskDone,
    entryDateLabel, entryCalendarDate, entriesForSelectedDate, upcomingEntries, entryDoneChanged,
  };
}
