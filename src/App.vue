<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { LucideIcon } from '@lucide/vue';
import {
  ChevronRight, Download, Maximize2, Minimize2, ArrowUpRight, CalendarDays, CircleAlert, Code2, Presentation, Copy, FileText, Folder, FolderInput, House, LayoutDashboard,
  Keyboard, Link2, ListTodo, LogIn, LogOut, Menu, MoreHorizontal, NotebookPen, PanelLeftClose, PanelLeftOpen, Paperclip, PenLine, Plus, Search, Settings, UserPlus,
  Star, Table2, Tag, Trash2, Users, X,
} from '@lucide/vue';
import KnoteMark from '@/components/KnoteMark.vue';
import Avatar from '@/components/ui/Avatar.vue';
import Badge from '@/components/ui/Badge.vue';
import Breadcrumb from '@/components/ui/Breadcrumb.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Collapsible from '@/components/ui/Collapsible.vue';
import ContextMenu from '@/components/ui/ContextMenu.vue';
import PropertyCell from '@/components/workspace/database/PropertyCell.vue';
import { PROPERTY_ICONS } from '@/components/workspace/database/context';
import { entryStage, fold, pagePriorities, pageProperties } from '@/domain/database/properties';
import Checkbox from '@/components/ui/Checkbox.vue';
import CommandMenu from '@/components/ui/CommandMenu.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import Link from '@/components/ui/Link.vue';
import Textarea from '@/components/ui/Textarea.vue';
import Modal from '@/components/ui/Modal.vue';
import Progress from '@/components/ui/Progress.vue';
import Sidebar from '@/components/ui/Sidebar.vue';
import ToastViewport, { type ToastItem } from '@/components/ui/ToastViewport.vue';
import Attachment from '@/components/ui/Attachment.vue';
import PageIconPicker from '@/components/PageIconPicker.vue';
import WorkspaceTransfer from '@/components/WorkspaceTransfer.vue';
import McpAccess from '@/components/workspace/McpAccess.vue';
import FolderContents from '@/components/workspace/FolderContents.vue';
import MobilePages from '@/components/workspace/MobilePages.vue';
import MobileTabBar from '@/components/workspace/MobileTabBar.vue';
import HomeDashboard from '@/components/workspace/HomeDashboard.vue';
import CreatePageDialog from '@/components/workspace/CreatePageDialog.vue';
import WorkspacePreferencesDialog from '@/components/workspace/WorkspacePreferencesDialog.vue';
import ShortcutsDialog from '@/components/workspace/ShortcutsDialog.vue';
import PageEntryDialog from '@/components/workspace/PageEntryDialog.vue';
import DeleteEntryDialog from '@/components/workspace/DeleteEntryDialog.vue';
import DatabaseWorkspace from '@/components/workspace/DatabaseWorkspace.vue';
import TrashDialog from '@/components/workspace/TrashDialog.vue';
import SignOutDialog from '@/components/workspace/SignOutDialog.vue';
import CloudConflictDialog from '@/components/workspace/CloudConflictDialog.vue';
import SaveCloud, { type SaveCloudState } from '@/components/workspace/SaveCloud.vue';
import PageShareDialog from '@/components/workspace/PageShareDialog.vue';
import PublicPage from '@/components/workspace/PublicPage.vue';
import AgentDock from '@/components/agents/AgentDock.vue';
import AgentLogo from '@/components/agents/AgentLogo.vue';
import AgentSpot from '@/components/agents/AgentSpot.vue';
import { AGENT_COLORS } from '@/components/agents/agent-logos';
import InvitationCard from '@/components/live/InvitationCard.vue';
import LivePresence from '@/components/live/LivePresence.vue';
import PageAccess from '@/components/live/PageAccess.vue';
import { liveContextKey, liveEntryAttributes } from '@/domain/live/context';
import type { LiveInvitation, LivePerson } from '@/domain/live/protocol';
import { useTouchNavigation } from '@/composables/useTouchNavigation';
import { sameValue } from '@/domain/live/page-patch';
import { isSharedPageId, ownPages, personColor, sharedPageRef } from '@/domain/live/shared-pages';
import type { MenuItem, MenuSelection } from '@/components/ui/menu';
import type { NavigationLink } from '@/components/ui/navigation';
import type { SidebarGroup, SidebarItem } from '@/components/ui/Sidebar.vue';
import type { SidebarDropPosition } from '@/components/SidebarTree.vue';
import { canMovePage, compareByPageOrder, descendantPageIds, effectiveParentId, movePage, movePageToParent } from '@/domain/workspace/page-order';
import { walkTasks } from '@/domain/workspace/task-tree';
import { pageAppearance } from '@/domain/workspace/page-appearance';
import { deleteBlockImage, saveBlockImage } from '@/lib/block-images';
import { announce } from '@/lib/accessibility';
import { setStartupSplash } from '@/lib/startup-splash';
import { getDesktopVaultError, isDesktopRuntime } from '@/lib/desktop-vault';
import type { WorkspaceSnapshot } from '@/lib/desktop-vault';
import type { TrashGroup, TrashItem } from '@/domain/workspace/trash';
import type { ImportedPdf } from '@/lib/pdf-import';
import type { PreparedWorkspaceTransfer } from '@/lib/workspace-transfer';
import type { DatabaseViewState, PageEntry, PageType, SidebarMode, TaskPriority, TodayTask, WorkspacePage, WorkspacePreferences } from '@/domain/workspace/types';
import { DATABASE_VIEWS_STORAGE_KEY, defaultPreferences, PAGE_STORAGE_KEY, PAGE_TYPE_LABELS, PREFERENCES_STORAGE_KEY, TASK_STORAGE_KEY } from '@/domain/workspace/constants';
import { pageIconOptions } from '@/domain/workspace/page-icons';
import { withoutCalendarType, type NewPageKind } from '@/domain/workspace/calendar-pages';
import { entryTags, normalizeDatabaseViewStates, normalizePages, normalizePreferences, normalizeTodayTasks, readPages, readPreferences, readTodayTasks, readDatabaseViewStates } from '@/domain/workspace/normalizers';
import { useWorkspacePersistence } from '@/composables/useWorkspacePersistence';
import { useCloudWorkspace } from '@/composables/useCloudWorkspace';
import { useTrash } from '@/composables/useTrash';
import { useAgentActivity, type Agent } from '@/composables/useAgentActivity';
import { playScene, readScene, type Tour } from '@/lib/agent-motion';
import { useLiveCollaboration } from '@/composables/useLiveCollaboration';
import { useDatabaseWorkspace } from '@/composables/useDatabaseWorkspace';
import { useKarmancosAuth } from '@/composables/useKarmancosAuth';
import { pushAddress, useBackToClose } from '@/composables/useBackToClose';
import { pageToResume, saveLastPage } from '@/lib/last-page';
import { connectPages } from '@/lib/open-link';
import { makeId } from '@/domain/workspace/ids';
import { STARTERS, buildStarter, readStarterDone, saveStarterDone, type StarterId } from '@/domain/workspace/starters';
import { forgetClosedAccounts, type CloudSnapshot } from '@/lib/cloud-cache';

const BlockEditor = defineAsyncComponent({ loader: () => import('@/components/BlockEditor.vue'), delay: 120, timeout: 15000 });
const PdfExportDialog = defineAsyncComponent(() => import('@/components/workspace/PdfExportDialog.vue'));
const WhiteboardWorkspace = defineAsyncComponent(() => import('@/components/workspace/WhiteboardWorkspace.vue'));
const CodeWorkspace = defineAsyncComponent({ loader: () => import('@/components/workspace/CodeWorkspace.vue'), delay: 100, timeout: 15000 });
const isPublicRoute = /^\/p\/[\da-zA-Z_-]{40,64}\/?$/.test(window.location.pathname);
const browserHadStoredWorkspace = !isDesktopRuntime() && [PAGE_STORAGE_KEY, TASK_STORAGE_KEY, PREFERENCES_STORAGE_KEY, DATABASE_VIEWS_STORAGE_KEY]
  .some((key) => localStorage.getItem(key) !== null);
const pages = ref<WorkspacePage[]>(readPages());
const todayTasks = ref<TodayTask[]>(readTodayTasks());
const preferences = ref<WorkspacePreferences>(readPreferences());
const databaseViewStates = ref<Record<string, DatabaseViewState>>(readDatabaseViewStates());
const workspaceSnapshot = computed<WorkspaceSnapshot>(() => ({
  pages: ownPages(pages.value),
  todayTasks: todayTasks.value,
  preferences: preferences.value,
  databaseViewStates: databaseViewStates.value,
}));
const currentTime = ref(Date.now());
function pageIdFromHash(): string {
  let requestedId: string;
  try { requestedId = decodeURIComponent(window.location.hash.slice(1)); }
  catch { requestedId = window.location.hash.slice(1); }
  return knownPage(requestedId) ?? 'home';
}
function knownPage(requestedId: string): string | null {
  if (pages.value.some((page) => page.id === requestedId)) return requestedId;
  // A link copied by its owner opens the shared page for a guest, and the other way round.
  const shared = sharedPageRef(requestedId);
  return pages.value.find((page) => page.id === shared?.page || sharedPageRef(page.id)?.page === requestedId)?.id ?? null;
}
const selectedId = ref(pageIdFromHash());
/** The page KNote was left on, until it is open again or another one is chosen. */
let resumePage = isPublicRoute ? null : pageToResume();
/** Until everything has loaded, being on the home page only means that the right one is not here yet. */
let started = false;
watch(selectedId, (id) => { if (started) saveLastPage(id); });
const SIDEBAR_STORAGE_KEY = 'knote.sidebar-mode.v1';
function readSidebarMode(): SidebarMode {
  try { return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'floating' ? 'floating' : 'fixed'; }
  catch { return 'fixed'; }
}
// "fixed" docks the navigation as a real column; "floating" keeps the hover panel.
const sidebarMode = ref<SidebarMode>(readSidebarMode());
const sidebarCollapsed = ref(sidebarMode.value !== 'fixed');
const SIDEBAR_HIDDEN_STORAGE_KEY = 'knote.sidebar-hidden.v1';
function readSidebarHidden(): boolean {
  try { return localStorage.getItem(SIDEBAR_HIDDEN_STORAGE_KEY) === 'true'; }
  catch { return false; }
}
// A docked sidebar that was put away stays away: only the floating mode reacts to the screen edge.
const sidebarHidden = ref(sidebarMode.value === 'fixed' && readSidebarHidden());
const sidebarDocked = computed(() => sidebarMode.value === 'fixed' && !sidebarHidden.value);
const sidebarRef = ref<{ reveal: (id: string, ancestors: readonly string[]) => void } | null>(null);
const pageContextMenu = ref<{ openAt: (left: number, top: number) => void } | null>(null);
const pageContextMenuOpen = ref(false);
const pageMenuTargetId = ref<string | null>(null);
const toastActions = new Map<string, () => void>();
const mobileSidebarOpen = ref(false);
/** A phone gets its pages as a sheet by the thumb; wider touch screens keep the side panel. */
const phoneQuery = window.matchMedia?.('(max-width: 680px)');
const onPhone = ref(Boolean(phoneQuery?.matches));
const updateOnPhone = () => { onPhone.value = Boolean(phoneQuery?.matches); };
phoneQuery?.addEventListener('change', updateOnPhone);
onBeforeUnmount(() => phoneQuery?.removeEventListener('change', updateOnPhone));
const pagesSheetOpen = computed({ get: () => onPhone.value && mobileSidebarOpen.value, set: (open) => { mobileSidebarOpen.value = open; } });
const sidePanelOpen = computed({ get: () => !onPhone.value && mobileSidebarOpen.value, set: (open) => { mobileSidebarOpen.value = open; } });
const createModalOpen = ref(false);
const preferencesOpen = ref(false);
const shortcutsOpen = ref(false);
const accountModalOpen = ref(false);
/** Turns on after visiting Karmancos ID: KNote keeps the profile it received when signing in. */
const profileMayHaveChanged = ref(false);
const dataTransferOpen = ref(false);
const trashOpen = ref(false);
const entryModalOpen = ref(false);
const entryTitle = ref('');
const entryTag = ref('');
const entryPriority = ref<TaskPriority | 'Sin prioridad'>('Media');
const entryDue = ref('');
const entryInspectorOpen = ref(false);
const expandedTask = ref(false);
const propertiesOpen = ref(true);
const subtasksOpen = ref(false);
/** What is being exported to PDF: a page, or one of its tasks. */
const pdfExport = shallowRef<{ page: WorkspacePage; entry?: PageEntry } | null>(null);
const pdfDialogOpen = ref(false);
function exportPdf(page: WorkspacePage, entry?: PageEntry): void {
  pdfExport.value = { page, entry };
  shareDialogOpen.value = false;
  pdfDialogOpen.value = true;
}
watch(entryInspectorOpen, (open) => { if (!open) expandedTask.value = false; });
const deleteEntryModalOpen = ref(false);
const detailPageId = ref<string | null>(null);
const detailEntryId = ref<string | null>(null);
const entryInspectorScroll = ref<HTMLElement | null>(null);
const newSubtaskTitle = ref('');
const createTitle = ref('');
const createType = ref<NewPageKind>('doc');
const createParentId = ref<string | null>(null);
const quickCapture = ref('');
const commandOpen = ref(false);
const documentEditor = ref<{ focusEnd: () => void } | null>(null);
// The phone navigation is a modal layer of its own: it has to leave before another dialog can be used.
watch([createModalOpen, preferencesOpen, commandOpen, accountModalOpen, trashOpen], (open) => { if (open.some(Boolean)) mobileSidebarOpen.value = false; });
const commandQuery = ref('');
watch(commandOpen, (open) => { if (open) commandQuery.value = ''; });
watch(pageContextMenuOpen, (open) => { if (!open) scheduleSidebarClose(true); });
const toasts = ref<readonly ToastItem[]>([]);
const shareDialogOpen = ref(false);
const conflictDialogOpen = ref(false);
let clockTimer: number | undefined;
useBackToClose([entryInspectorOpen, mobileSidebarOpen, accountModalOpen, preferencesOpen, shortcutsOpen, dataTransferOpen, trashOpen, createModalOpen, entryModalOpen, shareDialogOpen, pdfDialogOpen, commandOpen, deleteEntryModalOpen]);
let toastCounter = 0;
let removeDesktopCloseListener: (() => void) | undefined;
let desktopCloseInProgress = false;
let sidebarCloseTimer: number | undefined;
const {
  configured: karmancosConfigured,
  status: karmancosAuthStatus,
  profile: karmancosProfile,
  errorMessage: karmancosAuthError,
  errorCode: karmancosAuthErrorCode,
  initialize: initializeKarmancosAuth,
  signIn: signInWithKarmancos,
  signOut: signOutFromKarmancos,
  announceSignOut,
  onSignedOutElsewhere,
  manageUrl: karmancosManageUrl,
} = useKarmancosAuth();
const persistenceEnabled = ref(isDesktopRuntime());

const activePage = computed(() => pages.value.find((page) => page.id === selectedId.value) ?? null);
/** The board, the code editor and an open task need the bottom edge for themselves. */
const tabBarVisible = computed(() => !entryInspectorOpen.value && !['whiteboard', 'code'].includes(activePage.value?.type ?? ''));
const karmancosDisplayName = computed(() => {
  const profile = karmancosProfile.value;
  if (!profile) return 'Nombre no disponible';
  const nameFromParts = [profile.givenName, profile.familyName].filter((part): part is string => Boolean(part)).join(' ');
  return nameFromParts || profile.fullName || 'Nombre no disponible';
});
const accountTriggerName = computed(() => karmancosProfile.value?.username
  || karmancosProfile.value?.fullName
  || 'Mi espacio');
const karmancosAvatarLabel = computed(() => karmancosProfile.value
  ? `Foto de perfil de ${karmancosDisplayName.value}`
  : 'Identidad de KNote');
const karmancosInitials = computed(() => {
  const profile = karmancosProfile.value;
  if (!profile) return 'K';
  const nameParts = [profile.givenName, profile.familyName].filter((part): part is string => Boolean(part));
  if (nameParts.length) return nameParts.map((part) => part[0]).join('').toLocaleUpperCase('es');
  return profile.username?.slice(0, 2).toLocaleUpperCase('es') || 'K';
});
const karmancosCallbackUri = computed(() => `${window.location.origin}/auth/callback`);
const karmancosWebOrigin = computed(() => window.location.origin);
const appPreferencesStyle = computed(() => ({
  '--knote-glass-alpha': preferences.value.glass === 'soft' ? '50%' : preferences.value.glass === 'deep' ? '84%' : '68%',
  '--knote-glass-blur': preferences.value.glass === 'soft' ? '12px' : preferences.value.glass === 'deep' ? '30px' : '20px',
}));
const signOutDialogOpen = ref(false);
const signingOut = ref(false);
async function signOutAndCloseAccount(): Promise<void> {
  if (signingOut.value) return;
  signingOut.value = true;
  try {
    flushPendingChanges();
    await live.drain();
    // With a bad connection the person decides, instead of waiting without an end.
    await Promise.race([cloudWorkspace.flush().catch(() => undefined), new Promise((resolve) => { window.setTimeout(resolve, 15_000); })]);
    if (await cloudWorkspace.unsent()) signOutDialogOpen.value = true;
    else await finishSignOut(false);
  } finally { signingOut.value = false; }
}
async function finishSignOut(keepUnsent: boolean): Promise<void> {
  signingOut.value = true;
  try {
    await signOutFromKarmancos();
    signOutDialogOpen.value = false;
    if (karmancosAuthError.value) return;
    announceSignOut(keepUnsent);
    accountModalOpen.value = false;
    await leaveAccount(keepUnsent);
  } finally { signingOut.value = false; }
}
/** The notes of the account stay in the account: nothing of them remains in this browser. */
async function leaveAccount(keepUnsent: boolean): Promise<void> {
  live.stop();
  agentActivity.clear();
  entryInspectorOpen.value = false;
  // Undoing something in the account would bring its pages here.
  toasts.value = [];
  const guest = readGuestSnapshot();
  try {
    await cloudWorkspace.leave(guest, keepUnsent);
    persistenceEnabled.value = true;
    persist();
    await nextTick();
    await pruneUnusedBlockImages({ now: true });
    notify('Sesión cerrada', keepUnsent ? 'Lo que falta por subir se queda en este navegador hasta que vuelvas a entrar.'
      : `Las notas de tu cuenta ya no están en este navegador.${ownPages(guest.pages as WorkspacePage[]).length ? ' Las que escribiste sin cuenta siguen aquí.' : ''}`, 'info');
  } catch { notify('No se pudo limpiar este navegador', 'Borra los datos de KNote desde los ajustes del navegador si otras personas lo usan.', 'warning'); }
}
/** The session may have ended somewhere else, such as in Karmancos ID. */
async function forgetOtherAccounts(): Promise<void> {
  if (!karmancosProfile.value && karmancosAuthStatus.value !== 'ready') return;
  if (await forgetClosedAccounts(karmancosProfile.value?.subject ?? null).catch(() => false)) await pruneUnusedBlockImages({ now: true });
}
const sortedPages = computed(() => [...pages.value].sort((left, right) => right.updatedAt - left.updatedAt));
// Navigation keeps creation order (or the order chosen by dragging) instead of jumping on every edit.
const orderedPages = computed(() => [...pages.value].sort(compareByPageOrder));
const todayDoneCount = computed(() => todayTasks.value.filter((task) => task.done).length);
const greeting = computed(() => {
  const hour = new Date(currentTime.value).getHours();
  return hour < 12 ? 'Buenos días' : hour < 20 ? 'Buenas tardes' : 'Buenas noches';
});
const dateLabel = computed(() => new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(currentTime.value)));
const focusProject = computed(() => sortedPages.value.find((page) =>
  (page.type === 'board' || page.type === 'database') && page.entries.some((entry) => entry.status !== 'Hecho'),
) ?? sortedPages.value.find((page) =>
  (page.type === 'board' || page.type === 'database') && page.entries.length > 0,
) ?? null);
const projectCompletion = computed(() => {
  const entries = focusProject.value?.entries ?? [];
  return entries.length ? Math.round(entries.filter((entry) => entry.status === 'Hecho').length / entries.length * 100) : 0;
});
function pageTypeLabel(type: PageType): string {
  return PAGE_TYPE_LABELS[type];
}
function pageTypeIcon(type: PageType): LucideIcon {
  return { folder: Folder, doc: FileText, whiteboard: Presentation, code: Code2, board: LayoutDashboard, database: Table2, calendar: CalendarDays, tasks: ListTodo }[type];
}
function pageIcon(page: WorkspacePage): LucideIcon {
  const { icon } = pageAppearance(pages.value, page);
  return pageIconOptions.find((option) => option.id === icon)?.icon ?? pageTypeIcon(page.type);
}
function pageIconColor(page: WorkspacePage): string {
  return pageAppearance(pages.value, page).iconColor || 'var(--knote-icon)';
}
function pageIconStyle(page: WorkspacePage): Record<string, string> {
  return { '--knote-page-icon-color': pageIconColor(page) };
}
function entryIcon(entry: PageEntry): LucideIcon {
  return pageIconOptions.find((option) => option.id === entry.icon)?.icon ?? FileText;
}
function entryIconStyle(entry: PageEntry): Record<string, string> {
  return { color: entry.iconColor || 'var(--knote-icon)' };
}
function pageBannerStyle(page: WorkspacePage): Record<string, string> {
  if (!page.banner) return {};
  const assetId = page.banner.startsWith('knote-asset:') ? page.banner.slice('knote-asset:'.length) : '';
  const source = assetId ? bannerObjectUrls.value[assetId] : page.banner;
  return source ? { backgroundImage: `url("${source}")` } : {};
}
function formatRelative(timestamp: number): string {
  const minutes = Math.floor(Math.max(0, currentTime.value - (timestamp || currentTime.value)) / 60000);
  if (minutes < 1) return 'Ahora mismo';
  if (minutes < 60) return 'Hace ' + minutes + ' min';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return 'Hace ' + hours + ' h';
  if (hours < 48) return 'Ayer';
  return 'Hace ' + Math.floor(hours / 24) + ' días';
}
function pageChildren(parentId: string): WorkspacePage[] {
  return orderedPages.value.filter((page) => page.parentId === parentId);
}
/** The people on a page right now, or a mark that it is shared. */
function livePeopleFor(page: WorkspacePage): Pick<SidebarItem, 'shared' | 'people'> {
  const members = live.members.value[page.id];
  if (!members?.length) return {};
  const everyone = members.map((person) => person.id);
  const people = live.presentPeople.value.get(page.id)?.map((person) => ({ person, color: personColor(person.id, everyone) }));
  return { shared: members.some((person) => person.role !== 'owner' && !person.inherited), ...(people ? { people } : {}) };
}
function sidebarItemsFor(parentId: string | null): SidebarGroup['items'] {
  // Pages whose folder no longer exists stay reachable from the root.
  return orderedPages.value.filter((page) => effectiveParentId(pages.value, page) === parentId && (parentId || !isSharedPageId(page.id))).map((page) => {
    const children = sidebarItemsFor(page.id);
    return {
      ...livePeopleFor(page), ...(agentActivity.places.value.has(page.id) ? { agents: agentActivity.places.value.get(page.id) } : {}),
      id: page.id, label: page.title || 'Sin título', icon: pageIcon(page), iconColor: pageAppearance(pages.value, page).iconColor,
      kind: page.type === 'folder' && !isSharedPageId(page.id) ? 'folder' as const : 'page' as const, menu: true, draggable: !isSharedPageId(page.id),
      ...(children.length ? { children } : {}),
    };
  });
}
const sidebarGroups = computed<readonly SidebarGroup[]>(() => {
  const shortcuts = (items: WorkspacePage[]) => items.map((page) => ({
    id: page.id, label: page.title || 'Sin título', icon: pageIcon(page),
    iconColor: pageAppearance(pages.value, page).iconColor, menu: true,
  }));
  const favorites = shortcuts(orderedPages.value.filter(page => page.favorite));
  const sharedItems: SidebarItem[] = [
    ...live.invitations.value.filter((item) => postponedInvitations.value.has(item.id)).map((item) => ({
      id: 'invitation:' + item.id, label: item.title || 'Sin título', icon: pageTypeIcon(item.type), badge: 'Invitación',
    })),
    ...orderedPages.value.filter((page) => isSharedPageId(page.id) && effectiveParentId(pages.value, page) === null).map((page) => {
      const children = sidebarItemsFor(page.id);
      return {
        ...livePeopleFor(page), shared: false, id: page.id, label: page.title || 'Sin título', icon: pageIcon(page),
        iconColor: pageAppearance(pages.value, page).iconColor, menu: true, ...(children.length ? { children } : {}),
      };
    }),
  ];
  const recent = shortcuts(sortedPages.value.filter(page => page.type !== 'folder' && !page.favorite).slice(0, 5));
  return [
    ...(favorites.length ? [{ id: 'favorites', label: 'Favoritos', items: favorites }] : []),
    ...(recent.length ? [{ id: 'recents', label: 'Recientes', items: recent }] : []),
    { id: 'private', label: 'Privado', items: sidebarItemsFor(null), reorderable: true },
    ...(sharedItems.length ? [{ id: 'shared', label: 'Compartido conmigo', items: sharedItems }] : []),
  ];
});
const activeAncestorIds = computed<string[]>(() => {
  const ids: string[] = [];
  for (let page = activePage.value; page?.parentId && !ids.includes(page.parentId);) {
    const { parentId } = page;
    ids.push(parentId);
    page = pages.value.find((item) => item.id === parentId) ?? null;
  }
  return ids;
});
const breadcrumbItems = computed(() => {
  if (!activePage.value) return [{ label: 'Mi espacio', href: '#home' }, { label: 'Inicio', current: true }];
  const ancestors: WorkspacePage[] = [];
  let cursor: WorkspacePage | undefined = activePage.value;
  while (cursor) {
    ancestors.unshift(cursor);
    const parentId: string | null = cursor.parentId;
    cursor = parentId ? pages.value.find((page) => page.id === parentId) : undefined;
  }
  const openTask = entryInspectorOpen.value && expandedTask.value ? detailEntry.value : null;
  // Deep paths fold their middle into one step that leads to the nearest hidden folder.
  const folded = ancestors.length > 3 ? ancestors.splice(0, ancestors.length - 2) : [];
  return [
    { label: isSharedPageId(activePage.value.id) ? 'Compartido conmigo' : 'Mi espacio', href: '#home' },
    ...folded.slice(-1).map((page) => ({ label: '…', href: '#' + page.id })),
    ...ancestors.map((page, index) => index === ancestors.length - 1 && !openTask
      ? { label: page.title || 'Sin título', current: true }
      : { label: page.title || 'Sin título', href: '#' + page.id }),
    ...(openTask ? [{ label: openTask.title || 'Sin título', current: true }] : []),
  ];
});
const pageMenuItems = computed<readonly MenuItem[]>(() => [
  ...(activeShared.value ? [] : [{ id: 'favorite', label: activePage.value?.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos', icon: Star, disabled: !activePage.value }]),
  { id: 'share-page', label: activeShared.value ? 'Ver quién edita' : 'Compartir o publicar página', icon: Users, disabled: !activePage.value },
  { id: 'copy-local-link', label: 'Copiar enlace local', icon: Link2, disabled: !activePage.value },
  ...(activePage.value && activePage.value.type !== 'whiteboard' ? [{ id: 'export-page', label: 'Exportar a PDF', icon: Download }] : []),
  ...(saveState.value === 'pending' || saveState.value === 'error'
    ? [{ id: 'retry-save', label: 'Reintentar guardado', icon: CircleAlert }] : []),
  { id: 'duplicate-page', label: activeShared.value ? 'Duplicar en mi espacio' : 'Duplicar', icon: Copy, disabled: !activePage.value },
  ...(activeShared.value ? leaveItems(activePage.value!) : [
  { id: 'move-page', label: 'Mover a', icon: FolderInput, type: 'submenu', disabled: !activePage.value, children: activePage.value ? moveTargetItems(activePage.value) : [] },
  { id: 'menu-separator', type: 'separator' },
  { id: 'delete', label: activePage.value?.type === 'folder' ? 'Eliminar carpeta' : 'Eliminar página', icon: Trash2, destructive: true, disabled: !activePage.value },
  ] satisfies MenuItem[]),
]);
/** Only the page that was shared can be left, not each of those inside it. */
function leaveItems(page: WorkspacePage): MenuItem[] {
  return isSharedPageId(page.id) && !live.members.value[page.id]?.some((person) => person.id === live.me.value?.id && person.inherited)
    ? [{ id: 'menu-separator', type: 'separator' }, { id: 'leave', label: 'Dejar de colaborar', icon: LogOut, destructive: true }] : [];
}
const pageMenuTarget = computed(() => pages.value.find((page) => page.id === pageMenuTargetId.value) ?? null);
function moveTargetItems(page: WorkspacePage): MenuItem[] {
  const blocked = descendantPageIds(pages.value, page.id);
  const currentParent = effectiveParentId(pages.value, page);
  const folders = ownPages(orderedPages.value).filter((candidate) => candidate.type === 'folder' && !blocked.has(candidate.id));
  const titles = new Map(folders.map((folder) => [folder.id, folder.title || 'Sin título']));
  const here = (current: boolean) => current ? { disabled: true, hint: 'Está aquí' } : {};
  return [
    { id: 'move:root', label: 'Privado (sin carpeta)', icon: House, ...here(currentParent === null) },
    ...folders.map((folder) => ({ id: 'move:' + folder.id, label: folder.title || 'Sin título', icon: pageIcon(folder), iconColor: pageAppearance(pages.value, folder).iconColor,
      ...(folder.parentId && titles.has(folder.parentId) ? { description: 'En ' + titles.get(folder.parentId) } : {}), ...here(currentParent === folder.id) })),
  ];
}
const sidebarPageMenuItems = computed<readonly MenuItem[]>(() => {
  const page = pageMenuTarget.value;
  if (!page) return [];
  if (isSharedPageId(page.id)) return [
    { id: 'open', label: 'Abrir', icon: ArrowUpRight },
    { id: 'rename', label: 'Cambiar nombre', icon: PenLine },
    { id: 'duplicate-page', label: 'Duplicar en mi espacio', icon: Copy },
    { id: 'copy-local-link', label: 'Copiar enlace', icon: Link2 },
    ...(page.type === 'whiteboard' ? [] : [{ id: 'export-page', label: 'Exportar a PDF', icon: Download }]),
    ...leaveItems(page),
  ];
  return [
    { id: 'open', label: 'Abrir', icon: ArrowUpRight },
    ...(page.type === 'folder' ? [{ id: 'add-inside', label: 'Nueva página dentro', icon: Plus }] : []),
    { id: 'sidebar-menu-open-separator', type: 'separator' },
    { id: 'rename', label: 'Cambiar nombre', icon: PenLine, shortcut: 'F2' },
    { id: 'favorite', label: page.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos', icon: Star },
    { id: 'duplicate-page', label: 'Duplicar', icon: Copy },
    { id: 'copy-local-link', label: 'Copiar enlace', icon: Link2 },
    ...(page.type === 'whiteboard' ? [] : [{ id: 'export-page', label: 'Exportar a PDF', icon: Download }]),
    { id: 'move-page', label: 'Mover a', icon: FolderInput, type: 'submenu', children: moveTargetItems(page) },
    { id: 'sidebar-menu-separator', type: 'separator' },
    { id: 'delete', label: page.type === 'folder' ? 'Eliminar carpeta' : 'Eliminar página', icon: Trash2, destructive: true, shortcut: 'Supr' },
  ];
});
const detailEntryMenuItems = computed<readonly MenuItem[]>(() => [
  ...(saveState.value === 'error' ? [{ id: 'retry-save', label: 'Reintentar guardado', icon: CircleAlert }] : []),
  { id: 'export-entry', label: 'Exportar tarea a PDF', icon: Download },
  { id: 'duplicate-entry', label: 'Duplicar tarea', icon: FileText },
  { id: 'detail-entry-menu-separator', type: 'separator' },
  { id: 'delete-entry', label: 'Eliminar tarea', icon: Trash2, destructive: true },
]);
const pageCommands = computed(() => {
  if (!commandOpen.value) return [];
  const titles = new Map(pages.value.map(page => [page.id, page.title || 'Sin título']));
  return sortedPages.value.map(page => {
    const folder = page.parentId && titles.get(page.parentId);
    const description = [pageTypeLabel(page.type), folder].filter(Boolean).join(' · ');
    return {
      id: 'page:' + page.id, label: page.title || 'Sin título', description, icon: pageIcon(page),
      keywords: [description, page.type === 'code' ? page.content : entryDescription(page)],
    };
  });
});
const searchingEntries = computed(() => commandOpen.value && Boolean(commandQuery.value.trim()));
const entryCommands = computed(() => searchingEntries.value ? sortedPages.value.flatMap(page =>
  Array.from(walkTasks(page.entries), entry => ({
    id: 'entry:' + encodeURIComponent(page.id) + ':' + encodeURIComponent(entry.id),
    label: entry.title || 'Sin título', icon: entryIcon(entry),
    description: [page.title || 'Sin título', entryStage(page, entry).name].join(' · '),
    keywords: [page.title, entryStage(page, entry).name, entryDescription(entry), ...entryTags(entry), entry.due || '', pagePriorities(page).find((item) => item.id === entry.priority)?.name || ''],
    page, entry,
  })),
) : []);
const commandGroups = computed(() => [
  { id: 'pages', label: 'Páginas', items: pageCommands.value },
  { id: 'entries', label: 'Tareas y eventos', items: entryCommands.value },
  { id: 'today', label: 'Tareas de hoy', items: searchingEntries.value ? todayTasks.value.map(task => ({
    id: 'today:' + task.id, label: task.title, description: task.group, icon: ListTodo,
    keywords: [task.group, 'hoy', task.done ? 'completada' : 'pendiente'],
  })) : [] },
  { id: 'create', label: 'Crear', items: [
    { id: 'new:doc', label: 'Nuevo documento', keywords: ['página', 'nota'], icon: FileText },
    { id: 'new:whiteboard', label: 'Nueva pizarra', keywords: ['dibujo', 'diagrama', 'lienzo'], icon: Presentation },
    { id: 'new:code', label: 'Nuevo editor Python', keywords: ['código', 'python', 'script', 'programar'], icon: Code2 },
    { id: 'new:board', label: 'Nuevo tablero', keywords: ['kanban', 'proyecto'], icon: LayoutDashboard },
    { id: 'new:database', label: 'Nueva tabla', keywords: ['base de datos', 'lista'], icon: Table2 },
    { id: 'new:tasks', label: 'Nueva lista de tareas', keywords: ['pasos', 'objetivos'], icon: ListTodo },
    { id: 'new:folder', label: 'Nueva carpeta', keywords: ['organizar', 'agrupar'], icon: Folder },
    { id: 'new:calendar', label: 'Nuevo calendario', keywords: ['agenda', 'fecha'], icon: CalendarDays },
  ] },
  { id: 'help', label: 'Ayuda y ajustes', items: [
    { id: 'open:shortcuts', label: 'Atajos de teclado', keywords: ['ayuda', 'teclas', 'accesibilidad'], icon: Keyboard },
    { id: 'open:trash', label: 'Papelera', keywords: ['borrado', 'eliminado', 'recuperar', 'restaurar', 'deshacer'], icon: Trash2 },
    { id: 'open:settings', label: 'Ajustes y accesibilidad', keywords: ['contraste', 'tamaño', 'letra', 'animaciones', 'lectura'], icon: Settings },
  ] },
]);

function notify(title: string, description: string, color: ToastItem['color'] = 'success', action?: { label: string; run: () => void; duration?: number }, topic = ''): void {
  toastCounter += 1;
  // A newer notice about the same topic takes the place of the previous one instead of piling up.
  const prefix = 'toast-' + (topic ? topic + '-' : '');
  const id = prefix + toastCounter;
  if (topic) toasts.value = toasts.value.filter((toast) => !toast.id.startsWith(prefix));
  if (action) toastActions.set(id, action.run);
  toasts.value = [...toasts.value, {
    id, title, description, color, variant: 'surface', duration: action ? action.duration ?? 7000 : 3200, dismissible: true,
    ...(action ? { actionLabel: action.label } : {}),
  }];
}
/** A part of KNote that is downloaded when it is needed did not arrive. Reloading is up to the person: they may be writing. */
function missingCode(): void {
  if (!navigator.onLine) notify('Estás sin conexión', 'Esa parte de KNote aún no se había descargado. Vuelve a abrirla cuando tengas conexión.', 'warning', undefined, 'version');
  else notify('Recarga KNote para seguir', 'No se pudo abrir esa parte, seguramente porque hay una versión nueva. Lo que has escrito está guardado.', 'warning', { label: 'Recargar', run: () => window.location.reload(), duration: 600_000 }, 'version');
}
/** Something about what was pasted that is worth more than a glance. */
function pasteNotice(title: string, description: string): void { notify(title, description, 'warning', { label: 'Entendido', run: () => undefined }); }
function runToastAction(item: ToastItem): void {
  const action = toastActions.get(item.id);
  toastActions.delete(item.id);
  action?.();
}
function readGuestSnapshot(): CloudSnapshot {
  return { pages: readPages(), todayTasks: readTodayTasks(), preferences: readPreferences(), databaseViewStates: readDatabaseViewStates() };
}
function applyCloudSnapshot(snapshot: CloudSnapshot): void {
  pages.value = [...normalizePages(snapshot.pages), ...pages.value.filter((page) => isSharedPageId(page.id))];
  todayTasks.value = normalizeTodayTasks(snapshot.todayTasks);
  preferences.value = normalizePreferences(snapshot.preferences);
  databaseViewStates.value = normalizeDatabaseViewStates(snapshot.databaseViewStates);
  if (selectedId.value !== 'home' && !pages.value.some((page) => page.id === selectedId.value)) selectedId.value = 'home';
}
const cloudWorkspace = useCloudWorkspace({ pages, todayTasks, preferences, databaseViewStates, applySnapshot: applyCloudSnapshot, notify, isLivePage: (id) => live.isLive(id), beforeRemote: () => showAgentChanges() });
const postponedInvitations = ref(new Set<string>());
// ---- Connected assistants
const agentStepsOpen = ref(false);
const followAgent = ref(false);
const agentSpot = shallowRef<{ tour: Tour; name: string; brand: Agent['brand']; turn: number } | null>(null);
let agentDestination: string | null = null;
const agentActivity = useAgentActivity({
  onWrite: (step) => {
    agentDestination = step.pages[0] ?? null;
    goWithAgent();
  },
});
const agents = agentActivity.agents;
watch(agentStepsOpen, (open) => { agentActivity.held.value = open; });
const agentsHere = computed(() => agentActivity.places.value.get(selectedId.value) ?? []);
const titleOfPage = (id: string) => { const page = pages.value.find((item) => item.id === id); return page ? page.title.trim() || 'Sin título' : null; };
/** A page that has just been created is reached as soon as it arrives. */
function goWithAgent(): void {
  if (!followAgent.value || !agentDestination || titleOfPage(agentDestination) === null) return;
  if (agentDestination !== selectedId.value) setActive(agentDestination);
  agentDestination = null;
}
/** Remembers the page as it is and, once the changes are drawn, plays the difference. */
function showAgentChanges(pageId = selectedId.value): void {
  const page = activePage.value;
  if (!page || page.id !== pageId || document.hidden || !agents.value.length) return;
  const scene = readScene(page);
  void Promise.resolve().then(() => nextTick()).then(() => {
    const [now, agent] = [activePage.value, agentActivity.lastWriter(pageId)];
    if (!now || now.id !== scene.pageId || !agent) return;
    const tour = playScene(scene, now, AGENT_COLORS[agent.brand]);
    if (tour.total) agentSpot.value = { tour, name: agent.name, brand: agent.brand, turn: (agentSpot.value?.turn ?? 0) + 1 };
  });
}
const live = useLiveCollaboration({
  pages, selectedId,
  ownVersion: cloudWorkspace.pageVersion, acceptOwnVersion: cloudWorkspace.acceptPageVersion, settled: async () => { await cloudWorkspace.settled(); },
  released: () => { persist(); },
  onInvitation: () => undefined,
  onWorkspace: () => { void bringChanges(); },
  onAgent: agentActivity.receive,
  onRemote: (id, apply) => { showAgentChanges(id); apply(); },
  onLost: (page) => {
    if (detailPageId.value === page.id) entryInspectorOpen.value = false;
    if (selectedId.value === page.id) { shareDialogOpen.value = false; setActive('home'); }
    if (!page.parentId) notify('Ya no tienes acceso', `«${page.title || 'Sin título'}» ha dejado de compartirse contigo.`, 'info');
  },
  onError: (page, message) => notify('No se guardó un cambio', `${page.title || 'Sin título'}: ${message}`, 'destructive'),
});
/** Shows what a connected agent did in this space, without reloading. */
async function bringChanges(): Promise<void> {
  const known = new Map(pages.value.map((page) => [page.id, page.title]));
  const removed = await cloudWorkspace.pull();
  if (detailPageId.value && removed.includes(detailPageId.value)) entryInspectorOpen.value = false;
  if (removed.includes(selectedId.value)) {
    const title = known.get(selectedId.value);
    shareDialogOpen.value = false;
    setActive('home');
    notify('Página eliminada', `«${title || 'Sin título'}» se eliminó desde otra conexión.`, 'info');
  }
  goWithAgent();
  // A page that arrived in a shared folder joins the live connection.
  void live.refresh();
}
provide(liveContextKey, { visitors: live.visitors, setCursor: live.setCursor, pointers: live.pointers, onPointer: live.onPointer, setPointer: live.setPointer, sendDraft: live.sendDraft, onDraft: live.onDraft, playTime: live.playTime });
const activeShared = computed(() => Boolean(activePage.value && isSharedPageId(activePage.value.id)));
const activeMembers = computed(() => live.members.value[selectedId.value] ?? []);
/** People from every shared page, so that inviting them again takes one tap. */
const liveContacts = computed(() => [...new Map(Object.values(live.members.value).flat().filter((person) => person.id !== live.me.value?.id).map((person) => [person.id, person])).values()]);
const presentIds = computed(() => new Set(live.visitors.value.map(({ person }) => person.id)));
const openInvitation = computed(() => live.invitations.value.find((item) => !postponedInvitations.value.has(item.id)) ?? null);
const entryPresence = (entryId: string) => liveEntryAttributes(live.visitors.value, entryId);
function postponeInvitation(id: string): void { postponedInvitations.value = new Set([...postponedInvitations.value, id]); }
async function answerInvitation(invitation: LiveInvitation, accept: boolean): Promise<void> {
  try {
    const id = await live.answer(invitation, accept);
    if (id && pages.value.some((page) => page.id === id)) {
      setActive(id);
      notify('Ya podéis editar juntos', `Tienes «${invitation.title || 'Sin título'}» en Compartido conmigo.`);
    }
  } catch (cause) {
    notify('No se pudo responder', cause instanceof Error ? cause.message : 'Vuelve a intentarlo.', 'warning');
    void live.refresh();
  }
}
async function leavePage(page: WorkspacePage): Promise<void> {
  try {
    if (selectedId.value === page.id) setActive('home');
    shareDialogOpen.value = false;
    await live.leave(page.id);
    notify('Has dejado de colaborar', page.title || 'Sin título', 'info');
  } catch (cause) { notify('No se pudo salir de la página', cause instanceof Error ? cause.message : 'Vuelve a intentarlo.', 'warning'); }
}
/** Goes to where someone is working on this page. */
function goToPerson(person: LivePerson): void {
  const client = live.visitors.value.find((visitor) => visitor.person.id === person.id)?.client;
  const place = client ? document.querySelector(`[data-live-client="${CSS.escape(client)}"]`) : null;
  if (place) place.scrollIntoView({ block: 'center', behavior: 'smooth' });
  else shareDialogOpen.value = true;
}
async function startLive(): Promise<void> {
  if (!cloudWorkspace.active.value || !cloudWorkspace.ready.value) return;
  await live.start();
  openStartPage();
}
const appReady = cloudWorkspace.ready;
if (!isPublicRoute) {
  watch(() => !appReady.value, setStartupSplash, { immediate: true, flush: 'post' });
}
const cloudConflict = computed(() => cloudWorkspace.conflicts.value[0] ?? null);
/** Someone with the same account may see a conflict of another device: then the page here has nothing of it. */
const conflictPage = computed(() => {
  const conflict = cloudConflict.value;
  if (conflict?.kind !== 'page' || !conflict.pageId) return null;
  const [page, agreed] = [pages.value.find((item) => item.id === conflict.pageId), cloudWorkspace.pageVersion(conflict.pageId)?.page];
  return page && agreed && !sameValue(page, agreed) ? page : null;
});
watch(() => cloudWorkspace.conflicts.value.length, (count) => {
  conflictDialogOpen.value = count > 0;
});
const {
  bannerFiles, bannerObjectUrls, saveState,
  persist, queueSave, queueDatabaseViewSave, flushPendingChanges,
  pruneUnusedBlockImages, hydratePageBanners, migrateLegacyBanners, touchPage,
  waitForPendingSaves, saveSnapshot, dispose,
} = useWorkspacePersistence({
  pages, todayTasks, preferences, databaseViewStates, snapshot: workspaceSnapshot, notify,
  enabled: persistenceEnabled, cloudActive: cloudWorkspace.active, persistCloud: (serialized) => { live.touchOwnPages(); return cloudWorkspace.flush(serialized); },
  onTouch: (page) => live.touched(page.id),
});
const trash = useTrash({
  pages, cloudActive: cloudWorkspace.active, notify,
  flush: () => { flushPendingChanges(); return cloudWorkspace.flush(); },
  restore: (found) => restorePages(found), freed: () => { void pruneUnusedBlockImages(); },
});
watch(trashOpen, (open) => { if (open) void trash.load(); });
async function restoreFromTrash(group: TrashGroup): Promise<void> {
  if (await trash.bringBack(group) && !trash.groups.value.length) trashOpen.value = false;
}
function trashIcon(item: TrashItem): LucideIcon {
  return pageIconOptions.find((option) => option.id === item.icon)?.icon ?? pageTypeIcon(item.type);
}
async function resolveCloudChoice(choice: 'cloud' | 'local' | 'both'): Promise<void> {
  if (cloudConflict.value && await cloudWorkspace.resolveConflict(cloudConflict.value.id, choice)) persist();
}
/** The page on screen may be saved by the live connection instead of the regular sync. */
const pageSaveState = computed(() => {
  const state = live.pageStates.value[selectedId.value];
  if (!state || state === 'error') return state ?? saveState.value;
  return activeShared.value || state !== 'saved' ? state : saveState.value;
});
/** One glance at the foot of the sidebar tells where the notes live and whether they are safe. */
const accountStatus = computed(() => {
  const status = cloudWorkspace.status.value;
  if (saveState.value === 'conflict' || status === 'conflict') return { state: 'error', label: 'Hay un conflicto' };
  if (saveState.value === 'error') return { state: 'error', label: 'Error al guardar' };
  if (!cloudWorkspace.active.value) return { state: 'local', label: 'Solo en este dispositivo' };
  if (status === 'syncing') return { state: 'busy', label: 'Guardando…' };
  return status === 'pending' ? { state: 'busy', label: 'Cambios sin subir' } : { state: 'saved', label: 'Guardado en la nube' };
});
/** The cloud in the top bar speaks for the page on screen. Someone else's page does not depend on the regular sync. */
const saveCloudState = computed<SaveCloudState>(() => {
  const page = pageSaveState.value;
  const status = activeShared.value ? 'synced' : cloudWorkspace.status.value;
  if (!activeShared.value && (saveState.value === 'conflict' || status === 'conflict')) return 'conflict';
  if (page === 'error') return 'error';
  if (!cloudWorkspace.active.value) return page === 'saving' || status === 'loading' ? 'saving' : karmancosProfile.value ? 'offline' : 'local';
  if (page === 'saving' || status === 'syncing') return 'saving';
  return page === 'pending' || status === 'pending' ? 'pending' : status === 'error' ? 'error' : 'saved';
});
const {
  defaultDatabaseViewState, databaseState, updateDatabaseState, parseEntryTags, touchDetailEntry,
  detailPage, detailEntry, detailParent, closeEntryDetails, entrySubtasks, entryDescription,
  detailSubtaskProgress, openEntryDetails, duplicateDetailEntry, deleteDetailEntry,
  updateDetailTitle, updateDetailContent, addDetailSubtask, focusNewSubtask, setDetailSubtaskTitle, setDetailSubtaskDone,
  entryDoneChanged,
} = useDatabaseWorkspace({
  pages, selectedId, databaseViewStates, activePage, entryInspectorOpen,
  deleteEntryModalOpen, detailPageId, detailEntryId, entryInspectorScroll,
  newSubtaskTitle, touchPage, notify,
});
/** What an entry has besides its title and its document, in the words of its page. */
const detailProperties = computed(() => {
  const page = detailPage.value;
  if (!page) return [];
  const isDatabase = page.type === 'board' || page.type === 'database';
  return pageProperties(page).filter(({ id }) => id !== 'title' && id !== 'content' && (isDatabase || (id !== 'tags' && (id !== 'status' || Boolean(detailParent.value)))));
});
function updateDetailTags(value: string[]) {
  if (!detailEntry.value) return;
  detailEntry.value.tags = value;
  detailEntry.value.tag = value[0];
  touchDetailEntry();
}
function updateDetailTagsText(value: string | number) {
  detailTagsText.value = String(value);
  updateDetailTags(parseEntryTags(detailTagsText.value));
}
const detailTagsText = ref('');
watch([detailEntryId, entryInspectorOpen], () => { detailTagsText.value = detailEntry.value ? entryTags(detailEntry.value).join(', ') : ''; });
watch(detailEntryId, () => { subtasksOpen.value = false; });
watch([entryInspectorOpen, detailEntryId], ([open, entry]) => { live.setCursor(open && entry ? { entry } : null); });
function setActive(id: string, updateHistory = true): void {
  if (updateHistory) { started = true; resumePage = null; }
  if (id !== 'home' && !pages.value.some((page) => page.id === id)) id = 'home';
  entryInspectorOpen.value = false;
  deleteEntryModalOpen.value = false;
  selectedId.value = id;
  bannerFiles.value = [];
  mobileSidebarOpen.value = false;
  const page = pages.value.find((item) => item.id === id);
  if (page?.type === 'database' || page?.type === 'board') {
    if (!databaseViewStates.value[page.id]) databaseViewStates.value[page.id] = defaultDatabaseViewState(page);
  }
  if (updateHistory) {
    const fragment = id === 'home' ? '' : '#' + encodeURIComponent(id);
    if (window.location.hash !== fragment) pushAddress({ pageId: id }, window.location.pathname + window.location.search + fragment);
  }
}
function updateWhiteboard(page: WorkspacePage, content: string): void {
  if (page.type !== 'whiteboard' || page.content === content) return;
  page.content = content;
  touchPage(page);
}
function updatePythonCode(pageId: string, code: string): void {
  const page = pages.value.find((item) => item.id === pageId);
  if (page?.type !== 'code' || page.content === code) return;
  page.content = code;
  touchPage(page);
}
watch(() => activePage.value?.title, (title) => {
  if (!isPublicRoute) document.title = (title?.trim() || (activePage.value ? 'Sin título' : 'Mi espacio')) + ' · KNote';
}, { immediate: true });

watch(selectedId, () => {
  window.scrollTo({ top: 0, behavior: 'instant' });
  document.querySelector('.knote-main')?.scrollTo({ top: 0, behavior: 'instant' });
}, { flush: 'post' });

/** Clicking the empty part of the page continues the text. Letting go there after selecting text is not a click on it. */
let canvasPressed = false;
function pressCanvas(event: PointerEvent): void { canvasPressed = event.target === event.currentTarget; }
function writeAtEnd(): void {
  if (activePage.value?.type !== 'doc' || !canvasPressed || window.getSelection()?.isCollapsed === false) return;
  documentEditor.value?.focusEnd();
}

function finishTitle(event: KeyboardEvent): void {
  if (event.isComposing) return;
  event.preventDefault();
  if (activePage.value?.type === 'doc') documentEditor.value?.focusEnd();
  else (event.target as HTMLElement).blur();
}

function syncPageFromHistory(): void { setActive(pageIdFromHash(), false); }
function openStartPage(): void {
  if (resumePage && (resumePage === 'home' || pages.value.some((page) => page.id === resumePage))) {
    const fragment = resumePage === 'home' ? '' : '#' + encodeURIComponent(resumePage);
    window.history.replaceState({ ...window.history.state, pageId: resumePage }, '', window.location.pathname + window.location.search + fragment);
    resumePage = null;
  }
  syncPageFromHistory();
}
function finishStart(): void {
  started = true;
  if (!resumePage) saveLastPage(selectedId.value);
  resumePage = null;
}
function flushWhenHidden(): void {
  if (document.visibilityState === 'hidden') flushPendingChanges();
}
function revealSidebar(): void {
  if (sidebarCloseTimer !== undefined) window.clearTimeout(sidebarCloseTimer);
  sidebarCollapsed.value = false;
}
function scheduleSidebarClose(keepWhenFocused = false): void {
  if (sidebarCloseTimer !== undefined) window.clearTimeout(sidebarCloseTimer);
  if (mobileSidebarOpen.value || sidebarMode.value === 'fixed' || pageContextMenuOpen.value) return;
  sidebarCloseTimer = window.setTimeout(() => {
    const navigation = document.getElementById('knote-navigation');
    if (keepWhenFocused && navigation?.contains(document.activeElement)) return;
    sidebarCollapsed.value = true;
  }, 180);
}
function handleSidebarPointerLeave(): void {
  scheduleSidebarClose(true);
}
function handleSidebarFocusOut(): void { scheduleSidebarClose(true); }
function onSidebarSelect(item: { id: string }): void {
  if (item.id.startsWith('invitation:')) {
    postponedInvitations.value = new Set([...postponedInvitations.value].filter((id) => id !== item.id.slice(11)));
    return;
  }
  setActive(item.id);
}
/** On a touch screen a sideways swipe opens the navigation, closes it, or leaves the open task. */
useTouchNavigation((direction, target) => {
  if (mobileSidebarOpen.value) {
    if (direction === 'left') mobileSidebarOpen.value = false;
    return;
  }
  if (direction !== 'right' || window.innerWidth >= 1024 || target.closest('[role="dialog"], [role="menu"], [role="listbox"]')) return;
  if (entryInspectorOpen.value) closeEntryDetails();
  else if (!onPhone.value) mobileSidebarOpen.value = true;
});
// Moving between pages changes the screen without loading anything, so it is said out loud.
watch(selectedId, (id) => announce(id === 'home' ? 'Inicio' : 'Página abierta: ' + (activePage.value?.title || 'Sin título')));
function skipToContent(): void {
  document.getElementById('knote-content')?.focus();
}
function goHome(): void { setActive('home'); }
function goBreadcrumb(item: NavigationLink, event: MouseEvent): void {
  event.preventDefault();
  if (entryInspectorOpen.value && expandedTask.value) closeEntryDetails();
  setActive(item.link.slice(1) || 'home');
}
function openCreatePage(type: NewPageKind = 'doc', parentId: string | null = activePage.value?.type === 'folder' && !activeShared.value ? activePage.value.id : null): void {
  createType.value = type;
  createParentId.value = parentId;
  createTitle.value = '';
  createModalOpen.value = true;
}
/** The steps of a list. Boards and tables create theirs in place. */
function openEntryModal(): void {
  const page = activePage.value;
  if (!page) return;
  entryTitle.value = '';
  entryTag.value = '';
  entryPriority.value = pagePriorities(page).some((item) => item.id === 'Media') ? 'Media' : 'Sin prioridad';
  entryDue.value = '';
  entryModalOpen.value = true;
}
function saveEntry(close?: () => void): void {
  const page = activePage.value;
  const title = entryTitle.value.trim();
  if (!page || !title) {
    notify('Falta un nombre', 'Escribe un título para guardar este elemento.', 'warning');
    return;
  }
  const tags = parseEntryTags(entryTag.value);
  const priority: TaskPriority | undefined = entryPriority.value === 'Sin prioridad' ? undefined : entryPriority.value;
  page.entries.unshift({
    id: makeId(), title, tag: tags[0], tags, priority, due: entryDue.value.trim() || undefined, status: 'Por hacer', content: '', ...(page.type === 'tasks' ? { done: false } : {}),
  });
  touchPage(page);
  entryModalOpen.value = false;
  close?.();
  notify('Elemento añadido', title);
}
function submitNewPage(close?: () => void, pdf?: ImportedPdf): void {
  if (pdf && !pdf.page) createType.value = 'doc';
  const titles: Record<NewPageKind, string> = { folder: 'Nueva carpeta', doc: 'Sin título', whiteboard: 'Nueva pizarra', code: 'Python', board: 'Nuevo tablero', database: 'Nueva tabla', calendar: 'Calendario', tasks: 'Lista de tareas' };
  const title = createTitle.value.trim().slice(0, 500) || pdf?.title || titles[createType.value];
  const timestamp = Date.now();
  const page = withoutCalendarType({
    ...pdf?.page,
    id: makeId(), title, type: pdf?.page?.type ?? createType.value, parentId: createParentId.value, content: pdf?.content ?? (createType.value === 'code' ? 'print("Hola desde KNote")' : ''),
    favorite: false, createdAt: timestamp, updatedAt: timestamp, entries: pdf?.page?.entries ?? [],
  }) as WorkspacePage;
  pages.value.unshift(page);
  createModalOpen.value = false;
  close?.();
  setActive(page.id);
  persist();
  focusCreatedPage(page, Boolean(createTitle.value.trim() || pdf));
  if (pdf?.page) notify('Página recuperada', title + ' vuelve a estar como en KNote.');
  else if (pdf) notify('PDF importado', pdf.scannedPages ? `Se conservaron como imagen ${pdf.scannedPages} páginas sin texto seleccionable.` : title);
  else notify('Página creada', title + ' ya está en tu espacio.');
}
/**
 * The dialog hands focus back to the button that opened it, so typing straight
 * after creating a page would press that button again. Move focus into the new
 * page instead: its body when it already has a name, otherwise its title.
 */
function focusCreatedPage(page: WorkspacePage, named: boolean, attempt = 0): void {
  window.requestAnimationFrame(() => {
    if (selectedId.value !== page.id || attempt > 60) return;
    const dialogGone = !document.getElementById('create-page-dialog');
    const title = document.getElementById('title-' + page.id);
    const editorReady = page.type !== 'doc' || !named || Boolean(documentEditor.value);
    if (!dialogGone || !title || !editorReady) { focusCreatedPage(page, named, attempt + 1); return; }
    if (page.type === 'doc' && named) { documentEditor.value?.focusEnd(); return; }
    if (!(title instanceof HTMLInputElement || title instanceof HTMLTextAreaElement)) return;
    title.focus({ preventScroll: true });
    if (!named) title.select();
  });
}
function captureQuickNote(): void {
  const content = quickCapture.value.trim();
  if (!content) return;
  const timestamp = Date.now();
  const personalFolder = ownPages(pages.value).find((page) => page.type === 'folder'
    && page.title.trim().toLocaleLowerCase('es') === 'personal');
  const page: WorkspacePage = {
    id: makeId(), title: content.length > 48 ? content.slice(0, 47).trimEnd() + '…' : content,
    type: 'doc', parentId: personalFolder?.id ?? null, content: content.length > 48 ? content : '',
    favorite: false, createdAt: timestamp, updatedAt: timestamp, entries: [],
  };
  pages.value.unshift(page);
  quickCapture.value = '';
  persist();
  notify('Idea guardada', personalFolder ? 'Se añadió a ' + personalFolder.title + '.' : 'Se añadió a tu espacio.',
    'success', { label: 'Abrir', run: () => setActive(page.id) });
}
function toggleFavorite(page: WorkspacePage): void {
  if (isSharedPageId(page.id)) return;
  page.favorite = !page.favorite;
  // Starring a page should not move the row under the pointer or change its edit time.
  queueSave();
  notify(page.favorite ? 'Añadido a favoritos' : 'Quitado de favoritos', page.title || 'Sin título', 'success', undefined, 'favorite');
}
/** Every page type can be deleted. It can be undone right away, and brought back from the trash for a month. */
function deletePage(page: WorkspacePage): void {
  if (isSharedPageId(page.id)) return;
  const removedIds = descendantPageIds(pages.value, page.id);
  const removed = pages.value.filter((item) => removedIds.has(item.id));
  pages.value = pages.value.filter((item) => !removedIds.has(item.id));
  if (removedIds.has(selectedId.value)) setActive('home');
  if (detailPageId.value && removedIds.has(detailPageId.value)) entryInspectorOpen.value = false;
  void trash.keep(removed);
  persist();
  const extra = removed.length - 1;
  notify(
    page.type === 'folder' ? 'Carpeta eliminada' : 'Página eliminada',
    (page.title || 'Sin título') + (extra > 0 ? ` y ${extra === 1 ? 'la página que contenía' : extra + ' páginas que contenía'}` : '') + ' · Está en la papelera',
    'info',
    { label: 'Deshacer', run: () => restorePages(removed) },
  );
}
function restorePages(removed: readonly WorkspacePage[]): void {
  const existing = new Set(pages.value.map((item) => item.id));
  const restored = removed.filter((item) => !existing.has(item.id));
  if (!restored.length) return;
  pages.value = [...pages.value, ...restored];
  persist();
  const extra = restored.length - 1;
  notify(extra ? `${restored.length} páginas restauradas` : 'Página restaurada', restored[0].title || 'Sin título', 'success', { label: 'Abrir', run: () => setActive(restored[0].id) });
}
function duplicatePage(page: WorkspacePage): void {
  const timestamp = Date.now();
  const copy: WorkspacePage = {
    ...JSON.parse(JSON.stringify(page)) as WorkspacePage,
    id: makeId(), title: (page.title || 'Sin título') + ' (copia)', favorite: false, createdAt: timestamp, updatedAt: timestamp,
  };
  delete copy.sortOrder;
  pages.value = [...pages.value, copy];
  if (isSharedPageId(page.id)) copy.parentId = null;
  else movePage(pages.value, copy.id, page.id, 'after');
  persist();
  notify('Página duplicada', copy.title, 'success', { label: 'Abrir', run: () => setActive(copy.id) });
}
function moveToFolder(page: WorkspacePage, folderId: string | null): void {
  if (!movePageToParent(pages.value, page.id, folderId)) {
    notify('No se pudo mover', 'Una carpeta no puede ir dentro de sí misma.', 'warning');
    return;
  }
  queueSave();
  const folder = folderId ? pages.value.find((item) => item.id === folderId) : null;
  if (folder) revealInSidebar(folder.id);
  notify('Página movida', (page.title || 'Sin título') + ' → ' + (folder?.title || 'Privado'));
}
function revealInSidebar(id: string): void {
  const ancestors: string[] = [];
  let cursor = pages.value.find((item) => item.id === id);
  while (cursor?.parentId) {
    ancestors.push(cursor.parentId);
    cursor = pages.value.find((item) => item.id === cursor?.parentId);
  }
  sidebarRef.value?.reveal(id, ancestors);
}
function focusPageTitle(page: WorkspacePage): void {
  setActive(page.id);
  void nextTick(() => {
    const input = document.getElementById('title-' + page.id);
    if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) { input.focus(); input.select(); }
  });
}
async function copyPageLink(page: WorkspacePage | null = activePage.value): Promise<void> {
  if (!page) return;
  try {
    await navigator.clipboard.writeText(window.location.origin + window.location.pathname + window.location.search + '#' + encodeURIComponent(page.id));
    notify('Enlace copiado', live.members.value[page.id]?.length ? 'Abre esta página para las personas que tienen acceso.' : 'Abre esta página en esta instalación. Los datos siguen guardados en este dispositivo.');
  } catch { notify('No se pudo copiar', 'El navegador no ha dado acceso al portapapeles.', 'warning'); }
}
function handlePageAction(page: WorkspacePage, id: string): void {
  if (id === 'open') setActive(page.id);
  if (id === 'add-inside') openCreatePage('doc', page.id);
  if (id === 'rename') focusPageTitle(page);
  if (id === 'favorite') toggleFavorite(page);
  if (id === 'duplicate-page') duplicatePage(page);
  if (id === 'copy-local-link') void copyPageLink(page);
  if (id === 'export-page') exportPdf(page);
  if (id === 'delete') deletePage(page);
  if (id === 'leave') void leavePage(page);
  if (id.startsWith('move:')) moveToFolder(page, id === 'move:root' ? null : id.slice(5));
}
function onPageMenu(selection: MenuSelection): void {
  if (selection.id === 'retry-save') { persist(); return; }
  if (selection.id === 'share-page') { shareDialogOpen.value = true; return; }
  if (activePage.value) handlePageAction(activePage.value, selection.id);
}
function onSidebarPageMenu(selection: MenuSelection): void {
  const page = pageMenuTarget.value;
  pageMenuTargetId.value = null;
  if (page) handlePageAction(page, selection.id);
}
function openSidebarPageMenu(item: SidebarItem, point: { x: number; y: number }): void {
  if (!pages.value.some((page) => page.id === item.id)) return;
  pageMenuTargetId.value = item.id;
  if (mobileSidebarOpen.value) {
    // The phone drawer is a modal dialog: the menu could not appear above it, so it closes first.
    mobileSidebarOpen.value = false;
    window.setTimeout(() => pageContextMenu.value?.openAt(point.x, point.y), 220);
    return;
  }
  revealSidebar();
  void nextTick(() => pageContextMenu.value?.openAt(point.x, point.y));
}
function canDropSidebarPage(draggedId: string, targetId: string, position: SidebarDropPosition): boolean {
  if (isSharedPageId(draggedId) || isSharedPageId(targetId)) return false;
  if (position === 'root') {
    const page = pages.value.find((item) => item.id === draggedId);
    return Boolean(page && effectiveParentId(pages.value, page) !== null);
  }
  return canMovePage(pages.value, draggedId, targetId, position);
}
function moveSidebarPage(draggedId: string, targetId: string | null, position: SidebarDropPosition): void {
  const page = pages.value.find((item) => item.id === draggedId);
  if (!page) return;
  const previousParent = effectiveParentId(pages.value, page);
  const moved = position === 'root' || !targetId
    ? movePageToParent(pages.value, draggedId, null)
    : movePage(pages.value, draggedId, targetId, position);
  if (!moved) return;
  queueSave();
  const parent = effectiveParentId(pages.value, page);
  if (parent) revealInSidebar(parent);
  if (parent !== previousParent) {
    const folder = parent ? pages.value.find((item) => item.id === parent) : null;
    notify('Página movida', (page.title || 'Sin título') + ' → ' + (folder?.title || 'Privado'));
  }
}
function setSidebarMode(mode: SidebarMode): void {
  sidebarMode.value = mode;
  sidebarCollapsed.value = mode !== 'fixed';
  setSidebarHidden(false);
  // The floating panel stays open while it holds focus, so release it when hiding.
  const active = document.activeElement;
  if (mode !== 'fixed' && active instanceof HTMLElement && document.getElementById('knote-navigation')?.contains(active)) active.blur();
  try { localStorage.setItem(SIDEBAR_STORAGE_KEY, mode); } catch { /* The mode still applies for this visit. */ }
}
function setSidebarHidden(hidden: boolean): void {
  sidebarHidden.value = hidden;
  try { localStorage.setItem(SIDEBAR_HIDDEN_STORAGE_KEY, String(hidden)); } catch { /* It still applies for this visit. */ }
  if (hidden && document.getElementById('knote-navigation')?.contains(document.activeElement)) {
    void nextTick(() => document.querySelector<HTMLElement>('.knote-sidebar-show')?.focus());
  }
}
/** Shows or hides the docked sidebar; from the floating one it docks it. The mode itself is chosen in the settings. */
function toggleSidebar(): void {
  if (sidebarMode.value === 'fixed') setSidebarHidden(!sidebarHidden.value);
  else setSidebarMode('fixed');
}
function onDetailEntryMenu(selection: MenuSelection): void {
  if (selection.id === 'export-entry' && detailPage.value && detailEntry.value) exportPdf(detailPage.value, detailEntry.value);
  if (selection.id === 'retry-save') persist();
  if (selection.id === 'duplicate-entry') duplicateDetailEntry();
  if (selection.id === 'delete-entry') deleteEntryModalOpen.value = true;
}
function setPageIcon(iconId: string | undefined): void {
  if (!activePage.value) return;
  if (iconId && !pageIconOptions.some((option) => option.id === iconId)) return;
  activePage.value.icon = iconId;
  touchPage(activePage.value);
}
function setPageIconColor(color: string): void {
  if (!activePage.value) return;
  if (color && !/^#[\da-f]{6}$/i.test(color)) return;
  activePage.value.iconColor = color ? color.toLowerCase() : undefined;
  touchPage(activePage.value);
}
function setEntryIcon(page: WorkspacePage, entry: PageEntry, iconId: string | undefined): void {
  if (iconId && !pageIconOptions.some((option) => option.id === iconId)) return;
  entry.icon = iconId;
  touchPage(page);
}
function setEntryIconColor(page: WorkspacePage, entry: PageEntry, color: string): void {
  if (color && !/^#[\da-f]{6}$/i.test(color)) return;
  entry.iconColor = color ? color.toLowerCase() : undefined;
  touchPage(page);
}
async function optimizeBanner(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Elige una imagen para la portada.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2400 / bitmap.width, 1400 / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) { bitmap.close(); throw new Error('No se pudo preparar la imagen.'); }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const toBlob = (quality: number) => new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('No se pudo comprimir la imagen.')), 'image/webp', quality);
  });
  let blob = await toBlob(.9);
  if (blob.size > 930000) blob = await toBlob(.86);
  if (blob.size > 930000) blob = await toBlob(.82);
  if (blob.size > 930000) throw new Error('La portada es demasiado grande. Prueba con una imagen más pequeña.');
  return blob;
}
async function setPageBanner(files: readonly File[]): Promise<void> {
  const file = files[0];
  const pageId = activePage.value?.id;
  bannerFiles.value = files;
  if (!file || !pageId) return;
  try {
    const image = await optimizeBanner(file);
    const assetId = await saveBlockImage(image);
    const page = pages.value.find((item) => item.id === pageId);
    if (!page) { await deleteBlockImage(assetId); return; }
    const previousAssetId = page.banner?.startsWith('knote-asset:') ? page.banner.slice('knote-asset:'.length) : null;
    page.banner = `knote-asset:${assetId}`;
    bannerObjectUrls.value = { ...bannerObjectUrls.value, [assetId]: URL.createObjectURL(image) };
    if (previousAssetId && bannerObjectUrls.value[previousAssetId]) {
      URL.revokeObjectURL(bannerObjectUrls.value[previousAssetId]);
      const next = { ...bannerObjectUrls.value };
      delete next[previousAssetId];
      bannerObjectUrls.value = next;
    }
    touchPage(page);
    notify('Portada actualizada', 'La imagen quedó optimizada y guardada fuera de los datos del documento.');
  } catch (error) {
    notify('No se pudo usar la portada', error instanceof Error ? error.message : 'Elige otra imagen.', 'warning');
  } finally { bannerFiles.value = []; }
}
function openPageBannerPicker(pageId: string): void {
  const input = document.getElementById(`banner-${pageId}`);
  if (input instanceof HTMLInputElement) input.click();
}
function removePageBanner(): void {
  if (!activePage.value) return;
  activePage.value.banner = undefined;
  touchPage(activePage.value);
}
function setPreference<K extends keyof WorkspacePreferences>(key: K, value: WorkspacePreferences[K]): void {
  preferences.value = { ...preferences.value, [key]: value };
}
function resetPreferences(): void {
  preferences.value = { ...defaultPreferences };
  notify('Apariencia restablecida', 'Se aplicaron los ajustes equilibrados.');
}
async function importWorkspaceTransfer(transfer: PreparedWorkspaceTransfer): Promise<void> {
  const rawPages = transfer.snapshot.pages;
  const rawTasks = transfer.snapshot.todayTasks;
  const rawPreferences = transfer.snapshot.preferences as Partial<WorkspacePreferences> | undefined;
  if (!Array.isArray(rawPages) || !rawPages.every((page) => page && typeof page === 'object'
    && typeof page.id === 'string' && typeof page.title === 'string' && Array.isArray(page.entries))) {
    notify('No se importó la transferencia', 'El archivo no contiene páginas válidas.', 'destructive');
    return;
  }
  if (!Array.isArray(rawTasks) || !rawPreferences
    || !['soft', 'balanced', 'deep'].includes(rawPreferences.glass || '')
    || !['compact', 'standard', 'wide'].includes(rawPreferences.width || '')
    || !['comfortable', 'compact'].includes(rawPreferences.density || '')) {
    notify('No se importó la transferencia', 'El archivo no contiene preferencias y tareas válidas.', 'destructive');
    return;
  }
  try {
    for (const asset of transfer.assets) await saveBlockImage(asset.blob, asset.id);
    const arriving = normalizePages(rawPages);
    const arrivingIds = new Set(arriving.map((page) => page.id));
    await trash.keep(ownPages(pages.value).filter((page) => !arrivingIds.has(page.id)));
    pages.value = [...arriving, ...pages.value.filter((page) => isSharedPageId(page.id))];
    todayTasks.value = normalizeTodayTasks(rawTasks);
    preferences.value = normalizePreferences(rawPreferences);
    databaseViewStates.value = normalizeDatabaseViewStates(transfer.snapshot.databaseViewStates);
    selectedId.value = 'home';
    await nextTick();
    if (isDesktopRuntime()) {
      await saveSnapshot(JSON.stringify(workspaceSnapshot.value));
    } else {
      persist();
    }
    void hydratePageBanners();
    void pruneUnusedBlockImages();
    notify('Transferencia importada', `${ownPages(pages.value).length} páginas y ${transfer.assets.length} imágenes quedaron en este dispositivo.`);
  } catch (error) {
    notify('No se importó la transferencia', error instanceof Error ? error.message : 'No se pudieron guardar los datos.', 'destructive');
  }
}
function onCommandSelect(item: { id: string }): void {
  if (item.id.startsWith('open:')) {
    commandOpen.value = false;
    (item.id === 'open:settings' ? preferencesOpen : item.id === 'open:trash' ? trashOpen : shortcutsOpen).value = true;
    return;
  }
  if (item.id.startsWith('today:')) {
    commandOpen.value = false;
    goHome();
    void nextTick(() => {
      const checkbox = document.getElementById('today-' + item.id.slice(6));
      checkbox?.focus({ preventScroll: true });
      checkbox?.scrollIntoView({ block: 'center' });
    });
    return;
  }
  if (item.id.startsWith('entry:')) {
    const result = entryCommands.value.find(command => command.id === item.id);
    if (!result) return;
    commandOpen.value = false;
    expandedTask.value = false;
    setActive(result.page.id);
    openEntryDetails(result.page, result.entry);
    return;
  }
  if (item.id.startsWith('page:')) { setActive(item.id.slice(5)); commandOpen.value = false; return; }
  if (item.id.startsWith('new:')) {
    const type = item.id.slice(4) as PageType;
    commandOpen.value = false;
    openCreatePage(type);
  }
}
const starterDone = ref(readStarterDone());
const startingUp = ref(false);
/** A space with nothing of its own, on a device where nobody has chosen yet how to begin. */
const firstTime = computed(() => !starterDone.value && !ownPages(pages.value).length && !todayTasks.value.length);
/** Fills the space with a template, or leaves it as it is when the choice was to start with nothing. */
async function pickStarter(id: StarterId | null): Promise<void> {
  if (startingUp.value) return;
  const starter = STARTERS.find((item) => item.id === id);
  if (starter) {
    startingUp.value = true;
    const { pages: added, todayTasks: tasks, databaseViewStates: views, mainId } = buildStarter(starter.id);
    try {
      const response = await fetch(starter.cover);
      if (!response.ok) throw new Error('cover');
      const assetId = await saveBlockImage(await response.blob());
      const main = added.find((page) => page.id === mainId);
      if (main) main.banner = 'knote-asset:' + assetId;
    } catch { /* Without a connection the pages are just as useful without their cover. */ }
    startingUp.value = false;
    pages.value.unshift(...added);
    const room = Math.max(0, 500 - todayTasks.value.length);
    todayTasks.value.push(...tasks.slice(0, room));
    databaseViewStates.value = { ...databaseViewStates.value, ...views };
    setActive(mainId);
    notify('Plantilla añadida', `${starter.label}: ${added.length - 1} páginas en su carpeta.`);
  }
  starterDone.value = true;
  saveStarterDone();
  persist();
  if (starter) return;
  // The button that was pressed is gone: go back to the top, ready for the first idea.
  await nextTick();
  document.getElementById('knote-content')?.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}
function addTodayTask(title: string): void {
  if (!title.trim() || title.length > 500 || todayTasks.value.length >= 500) return;
  todayTasks.value.push({ id: makeId(), title: title.trim(), done: false, group: '' });
  queueSave();
}
function removeTodayTask(id: string): void {
  const tasks = todayTasks.value;
  const index = tasks.findIndex(task => task.id === id);
  if (index < 0) return;
  const [removed] = tasks.splice(index, 1);
  queueSave();
  notify('Tarea eliminada', removed.title, 'success', {
    label: 'Deshacer',
    run: () => {
      if (todayTasks.value !== tasks || tasks.some(task => task.id === id)) return;
      if (tasks.length >= 500) {
        notify('No se pudo recuperar la tarea', 'Has alcanzado el límite de 500 tareas.', 'warning');
        return;
      }
      tasks.splice(index, 0, removed);
      queueSave();
    },
  });
}
function todayTaskChanged(id: string, done: boolean): void {
  const task = todayTasks.value.find((item) => item.id === id);
  if (!task) return;
  task.done = done;
  queueSave();
}
function removeToast(item: ToastItem): void {
  toastActions.delete(item.id);
  toasts.value = toasts.value.filter((toast) => toast.id !== item.id);
}
function onItemCommand(item: SidebarItem, command: 'rename' | 'delete'): void {
  const page = pages.value.find(({ id }) => id === item.id);
  if (page && (command === 'rename' || !isSharedPageId(page.id))) handlePageAction(page, command);
}
function onGlobalKeydown(event: KeyboardEvent): void {
  if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyN') { event.preventDefault(); openCreatePage(); }
  if ((event.metaKey || event.ctrlKey) && (event.key === '/' || event.code === 'Slash' || event.code === 'NumpadDivide')) { event.preventDefault(); shortcutsOpen.value = !shortcutsOpen.value; }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'n') { event.preventDefault(); openCreatePage(); }
  if ((event.metaKey || event.ctrlKey) && (event.key === '\\' || event.code === 'Backslash')) { event.preventDefault(); toggleSidebar(); }
  if (event.key === 'Escape') {
    const overlayVisible = Array.from(document.querySelectorAll('dialog[open], [popover]:popover-open, [role="listbox"], [role="menu"]'))
      .some((element) => element.getClientRects().length > 0);
    if (entryInspectorOpen.value && !event.defaultPrevented && !overlayVisible && !deleteEntryModalOpen.value && !commandOpen.value) {
      closeEntryDetails();
    }
    mobileSidebarOpen.value = false;
    if (sidebarMode.value !== 'fixed') sidebarCollapsed.value = true;
    preferencesOpen.value = false;
    if (commandOpen.value) commandOpen.value = false;
  }
}
watch(preferences, (value) => {
  if (isDesktopRuntime() || cloudWorkspace.active.value) { void value; queueSave(); return; }
  if (!persistenceEnabled.value) return;
  try { localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(value)); }
  catch { notify('No se guardaron los ajustes', 'El navegador no permitió guardar las preferencias.', 'warning'); }
}, { deep: true });
watch(databaseViewStates, (value) => {
  void value;
  queueDatabaseViewSave();
}, { deep: true });
watch(() => pages.value.map((page) => `${page.id}:${page.banner || ''}`).join('|'), () => { void hydratePageBanners(); });
const disconnectPages = connectPages({
  open: (id) => {
    const page = id === 'home' ? id : knownPage(id);
    if (page) setActive(page);
    else notify('Esa página ya no está', 'Puede que se haya borrado o que nadie la comparta contigo.', 'warning', undefined, 'link');
  },
  title: (id) => id === 'home' ? 'Mi espacio' : knownPage(id) && (pages.value.find((page) => page.id === knownPage(id))?.title.trim() || 'Sin título'),
  find: (words) => {
    const wanted = fold(words);
    return pages.value.filter((page) => fold(page.title).includes(wanted)).slice(0, 5).map(({ id, title }) => ({ id, title }));
  },
});
onMounted(() => {
  if (isPublicRoute) return;
  window.addEventListener('keydown', onGlobalKeydown);
  window.addEventListener('popstate', syncPageFromHistory);
  window.addEventListener('pagehide', flushPendingChanges);
  window.addEventListener('vite:preloadError', missingCode);
  document.addEventListener('visibilitychange', flushWhenHidden);
  if (isDesktopRuntime()) {
    void getCurrentWindow().onCloseRequested(async (event) => {
      if (desktopCloseInProgress) return;
      event.preventDefault();
      desktopCloseInProgress = true;
      flushPendingChanges();
      try {
        await waitForPendingSaves();
        await getCurrentWindow().destroy();
      } catch {
        desktopCloseInProgress = false;
        notify('No se pudo cerrar KNote', 'El último cambio no quedó guardado. Revisa el archivo local y vuelve a intentarlo.', 'destructive');
      }
    }).then((unlisten) => { removeDesktopCloseListener = unlisten; });
  }
  clockTimer = window.setInterval(() => { currentTime.value = Date.now(); }, 60_000);
  const vaultError = getDesktopVaultError();
  if (vaultError) notify('No se pudo abrir el archivo local', vaultError, 'destructive');
  void (async () => {
    await migrateLegacyBanners();
    await hydratePageBanners();
    if (isDesktopRuntime()) {
      persistenceEnabled.value = true;
      cloudWorkspace.activateGuest({ pages: pages.value, todayTasks: todayTasks.value, preferences: preferences.value, databaseViewStates: databaseViewStates.value });
      openStartPage();
      finishStart();
      persist();
      return;
    }
    await initializeKarmancosAuth();
    if (karmancosProfile.value) {
      // Without this answer in a reasonable time the space opens anyway, and the shared pages arrive later.
      await Promise.race([live.prepare(), new Promise((resolve) => { window.setTimeout(resolve, 3_000); })]);
      await cloudWorkspace.connect(karmancosProfile.value.subject, {
        pages: pages.value, todayTasks: todayTasks.value, preferences: preferences.value, databaseViewStates: databaseViewStates.value,
      }, browserHadStoredWorkspace);
    } else {
      cloudWorkspace.activateGuest(readGuestSnapshot());
    }
    onSignedOutElsewhere((keepUnsent) => { void leaveAccount(keepUnsent); });
    void forgetOtherAccounts();
    if (cloudWorkspace.ready.value) {
      openStartPage();
      persistenceEnabled.value = true;
      persist();
      await startLive().catch(() => undefined);
      finishStart();
    }
  })();
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKeydown);
  window.removeEventListener('popstate', syncPageFromHistory);
  window.removeEventListener('pagehide', flushPendingChanges);
  window.removeEventListener('vite:preloadError', missingCode);
  document.removeEventListener('visibilitychange', flushWhenHidden);
  removeDesktopCloseListener?.();
  disconnectPages();
  flushPendingChanges();
  if (clockTimer !== undefined) window.clearInterval(clockTimer);
  if (sidebarCloseTimer !== undefined) window.clearTimeout(sidebarCloseTimer);
  dispose();
});
</script>

<template>
  <PublicPage v-if="isPublicRoute" />
  <template v-else>
    <div v-if="appReady" class="knote-shell" :data-density="preferences.density" :data-width="preferences.width" :data-sidebar="sidebarMode" :data-sidebar-hidden="sidebarHidden || undefined" :data-tabbar="tabBarVisible || undefined" :style="appPreferencesStyle">
    <button type="button" class="knote-skip" @click="skipToContent">Saltar al contenido</button>
    <button
      v-if="sidebarMode !== 'fixed'"
      class="knote-edge-trigger"
      type="button"
      aria-label="Mostrar navegación"
      aria-controls="knote-navigation"
      :aria-expanded="!sidebarCollapsed"
      @pointerenter="revealSidebar"
      @focus="revealSidebar"
      @blur="handleSidebarFocusOut"
      @click="revealSidebar"
    />
    <Sidebar
      id="knote-navigation"
      ref="sidebarRef"
      :model-value="selectedId"
      v-model:collapsed="sidebarCollapsed"
      v-model:mobile-open="sidePanelOpen"
      class="knote-sidebar"
      label="Navegación de KNote"
      :groups="sidebarGroups"
      variant="glass"
      collapsible="none"
      width="16.75rem"
      rail-width="4.25rem"
      mobile-breakpoint-label="Abrir navegación"
      shortcut="b"
      :can-drop="canDropSidebarPage"
      @pointerenter="revealSidebar"
      @pointerleave="handleSidebarPointerLeave"
      @focusin="revealSidebar"
      @focusout="handleSidebarFocusOut"
      @select="onSidebarSelect"
      @item-menu="openSidebarPageMenu"
      @item-add="(item) => openCreatePage('doc', item.id)"
      @item-command="onItemCommand"
      @item-move="moveSidebarPage"
    >
      <template #header>
        <div class="knote-sidebar-header">
          <div class="knote-brand-row">
            <Button variant="soft" color="neutral" size="sm" class="knote-brand" aria-label="KNote, ir al inicio" @click="goHome"><KnoteMark /><span>KNote</span></Button>
            <Button
              class="knote-sidebar-dock"
              variant="soft"
              color="neutral"
              size="sm"
              :prefix-icon="sidebarMode === 'fixed' ? PanelLeftClose : PanelLeftOpen"
              :aria-label="sidebarMode === 'fixed' ? 'Ocultar barra lateral' : 'Fijar barra lateral'"
              :title="(sidebarMode === 'fixed' ? 'Ocultar barra lateral' : 'Fijar barra lateral') + ' (Ctrl + \\)'"
              @click="toggleSidebar"
            />
          </div>
          <div class="knote-side-search">
            <Button variant="soft" color="neutral" size="sm" :prefix-icon="Search" class="knote-side-search-trigger" aria-keyshortcuts="Control+K" title="Buscar (Ctrl + K)" @click="commandOpen = true"><span>Buscar</span><kbd aria-hidden="true">Ctrl K</kbd></Button>
            <Button variant="soft" color="neutral" size="sm" :prefix-icon="NotebookPen" class="knote-side-new" aria-label="Nueva página" title="Nueva página (Alt + N)" aria-keyshortcuts="Alt+N" @click="openCreatePage('doc')" />
          </div>
          <div class="knote-side-shortcuts">
            <Button variant="soft" color="neutral" size="sm" :prefix-icon="House" :aria-current="selectedId === 'home' ? 'page' : undefined" @click="goHome">Inicio</Button>
          </div>
        </div>
      </template>
      <template #footer>
        <div class="knote-side-shortcuts knote-side-shortcuts--end">
          <Button variant="soft" color="neutral" size="sm" :prefix-icon="Trash2" aria-haspopup="dialog" @click="trashOpen = true">Papelera</Button>
        </div>
        <div class="knote-workspace-heading knote-workspace-heading--footer">
          <Button
            v-if="!isDesktopRuntime()"
            variant="glass"
            color="neutral"
            size="sm"
            class="knote-workspace-account-trigger"
            aria-haspopup="dialog"
            aria-controls="karmancos-account-modal"
            :aria-expanded="accountModalOpen"
            @click="accountModalOpen = true"
          >
            <Avatar
              :src="karmancosProfile?.picture ?? undefined"
              :label="karmancosAvatarLabel"
              :fallback="karmancosProfile ? karmancosInitials : 'K'"
              size="sm"
              shape="circle"
              loading="eager"
              class="knote-workspace-avatar"
            />
            <span class="knote-workspace-trigger-copy"><strong>{{ accountTriggerName }}</strong><small class="knote-account-status" :data-state="accountStatus.state">{{ accountStatus.label }}</small></span>
          </Button>
          <template v-else>
            <span class="knote-workspace-mark">K</span>
            <span class="knote-workspace-trigger-copy"><strong>Mi espacio</strong><small class="knote-account-status" :data-state="accountStatus.state">{{ accountStatus.label }}</small></span>
          </template>
          <Button variant="glass" color="neutral" size="sm" :prefix-icon="Settings" aria-label="Personalizar espacio" title="Ajustes" @click="preferencesOpen = true" />
        </div>
      </template>
    </Sidebar>

    <Modal
      v-if="!isDesktopRuntime()"
      id="karmancos-account-modal"
      v-model="accountModalOpen"
      title="Tu cuenta"
      description="Consulta tu perfil de Karmancos ID y gestiona el acceso a KNote."
      presentation="dialog"
      variant="glass"
      color="neutral"
      size="sm"
      close-label="Cerrar cuenta"
    >
      <div class="knote-account-modal-content">
        <template v-if="karmancosProfile">
          <Link
            :href="karmancosManageUrl"
            external
            color="neutral"
            :suffix-icon="ArrowUpRight"
            class="knote-account-profile"
            title="Se abre en otra pestaña"
            @navigate="profileMayHaveChanged = true"
          >
            <Avatar
              :src="karmancosProfile.picture ?? undefined"
              :label="karmancosAvatarLabel"
              :fallback="karmancosInitials"
              size="xl"
              shape="circle"
              loading="eager"
              class="knote-account-profile-avatar"
            />
            <span class="knote-account-profile-copy">
              <strong>{{ karmancosDisplayName }}</strong>
              <small>Gestionar en Karmancos ID</small>
            </span>
          </Link>
          <div v-if="profileMayHaveChanged" class="knote-account-refresh" role="status">
            <p class="knote-account-message">¿Has cambiado tus datos? Actualízalos para verlos en KNote.</p>
            <Button
              variant="soft"
              color="neutral"
              size="sm"
              :loading="karmancosAuthStatus === 'signing-in'"
              :disabled="karmancosAuthStatus === 'signing-in'"
              @click="signInWithKarmancos"
            >Actualizar</Button>
          </div>
          <dl class="knote-account-details">
            <div><dt>Nombre de usuario</dt><dd>{{ karmancosProfile.username ? '@' + karmancosProfile.username : 'No disponible' }}</dd></div>
            <div><dt>Nombre</dt><dd>{{ karmancosProfile.givenName || 'No disponible' }}</dd></div>
            <div><dt>Apellidos</dt><dd>{{ karmancosProfile.familyName || 'No disponible' }}</dd></div>
          </dl>
          <McpAccess v-if="accountModalOpen" :key="karmancosProfile.subject" />
        </template>
        <p v-else class="knote-account-intro">
          Inicia sesión con Karmancos ID para sincronizar tus páginas con MongoDB y publicar documentos mediante enlaces que puedes revocar.
        </p>

        <p v-if="karmancosAuthError" class="knote-account-message knote-account-message--error" role="alert">{{ karmancosAuthError }}</p>
        <section
          v-if="(!karmancosConfigured && (!karmancosAuthErrorCode || karmancosAuthErrorCode === 'configuration')) || karmancosAuthErrorCode === 'provider'"
          class="knote-account-registration-note"
          aria-label="Configuración necesaria"
        >
          <strong>Comprueba la URL de retorno registrada</strong>
          <code>{{ karmancosCallbackUri }}</code>
          <p>Debe estar registrada exactamente en el cliente de Karmancos ID. El origen web actual es <code>{{ karmancosWebOrigin }}</code>.</p>
        </section>
        <section v-else-if="karmancosAuthErrorCode === 'credentials'" class="knote-account-registration-note" aria-label="Credenciales del cliente">
          <strong>Revisa las credenciales del cliente</strong>
          <p>El ID y el secreto deben pertenecer al mismo cliente confidencial y estar actualizados en las variables de entorno de Vercel.</p>
        </section>
        <section v-else-if="karmancosAuthErrorCode === 'grant'" class="knote-account-registration-note" aria-label="Respuesta de acceso">
          <strong>Vuelve a iniciar sesión</strong>
          <p>Si el problema continúa, comprueba el callback registrado y los registros del servidor.</p>
        </section>
        <p v-else-if="!karmancosProfile && karmancosAuthStatus === 'loading'" class="knote-account-message" role="status">Comprobando la sesión…</p>
      </div>
      <template #footer="{ close }">
        <Button
          v-if="karmancosProfile"
          variant="soft"
          color="neutral"
          size="sm"
          :prefix-icon="LogOut"
          class="knote-account-modal-action"
          :loading="signingOut"
          :disabled="signingOut"
          @click="signOutAndCloseAccount"
        >Cerrar sesión</Button>
        <template v-else>
          <Button
            variant="solid"
            color="primary"
            size="sm"
            :prefix-icon="LogIn"
            :loading="karmancosAuthStatus === 'signing-in'"
            :disabled="!karmancosConfigured || karmancosAuthStatus === 'loading' || karmancosAuthStatus === 'signing-in'"
            class="knote-account-modal-action"
            @click="signInWithKarmancos"
          >Iniciar sesión</Button>
          <Button variant="glass" color="neutral" size="sm" @click="close">Cerrar</Button>
        </template>
      </template>
    </Modal>

    <PdfExportDialog v-if="pdfExport" v-model="pdfDialogOpen" :page="pdfExport.page" :entry="pdfExport.entry"
      :child-titles="pdfExport.page.type === 'folder' ? orderedPages.filter((item) => item.parentId === pdfExport?.page.id).map((item) => item.title) : []" />
    <PageShareDialog
      v-model="shareDialogOpen"
      :page="activePage"
      :signed-in="Boolean(karmancosProfile)"
      :cloud-active="cloudWorkspace.active.value"
      :save-state="pageSaveState"
      :guest="activeShared"
      @sign-in="signInWithKarmancos"
      @notify="notify"
      @export-pdf="activePage && exportPdf(activePage)"
    >
      <template v-if="activePage && karmancosProfile && cloudWorkspace.active.value" #people>
        <PageAccess :page="activePage" :members="activeMembers" :me="live.me.value" :present="presentIds" :guest="activeShared" :can-invite="pageSaveState === 'saved'"
          :contacts="liveContacts" @changed="live.refresh()" @leave="leavePage(activePage)" />
      </template>
    </PageShareDialog>
    <TrashDialog v-model="trashOpen" :groups="trash.groups.value" :loading="trash.loading.value" :failure="trash.failure.value" :busy="trash.busy.value"
      :icon-of="trashIcon" :ago="formatRelative" @restore="restoreFromTrash" @purge="trash.purge" @retry="trash.load()" />
    <SignOutDialog v-model="signOutDialogOpen" :busy="signingOut" @leave="finishSignOut" />
    <CloudConflictDialog
      v-model="conflictDialogOpen"
      :conflict="cloudConflict"
      :current="conflictPage"
      :ago="formatRelative"
      :total="cloudWorkspace.conflicts.value.length"
      :busy="cloudWorkspace.isResolving.value"
      @choose="resolveCloudChoice"
    />

    <div class="knote-main" :class="{ 'knote-main--inspector': entryInspectorOpen && Boolean(detailEntry && detailPage), 'knote-main--task-page': entryInspectorOpen && expandedTask }">
      <header class="knote-topbar" :class="{ 'knote-topbar--writing': activePage?.type === 'doc' }">
        <h1 v-if="activePage" class="sr-only">{{ activePage.title || 'Sin título' }}</h1>
        <div class="knote-topbar-left">
          <Button class="knote-mobile-nav" variant="glass" color="neutral" size="sm" :prefix-icon="Menu" aria-label="Abrir navegación" @click="mobileSidebarOpen = true" />
          <Button v-if="!sidebarDocked" class="knote-sidebar-show" variant="soft" color="neutral" size="sm" :prefix-icon="PanelLeftOpen" aria-label="Mostrar barra lateral" title="Mostrar barra lateral (Ctrl + \\)" @click="setSidebarMode('fixed')" />
          <div v-if="activePage?.type === 'whiteboard'" class="knote-whiteboard-title">
            <div class="knote-page-glyph knote-page-glyph-controls">
              <PageIconPicker :id="'page-icon-' + activePage.id" :label="'Personalizar icono de ' + activePage.title" :icon="pageIcon(activePage)" :icon-id="activePage.icon" :options="pageIconOptions" :color="pageAppearance(pages, activePage).iconColor" @update:icon-id="setPageIcon" @update:color="setPageIconColor" />
            </div>
            <Input :id="'title-' + activePage.id" v-model="activePage.title" label="Título de la página" placeholder="Nueva pizarra" size="md" variant="surface" class="knote-title-field" @update:model-value="touchPage(activePage)" />
          </div>
          <Breadcrumb v-else :items="breadcrumbItems" separator="slash" size="sm" aria-label="Ubicación actual" @navigate="goBreadcrumb" />
        </div>
        <div v-if="activePage?.type === 'whiteboard'" id="whiteboard-actions" />
        <div class="knote-topbar-actions">
          <Button v-if="!activePage" class="knote-home-search" variant="soft" color="neutral" size="sm" :prefix-icon="Search" aria-label="Buscar en tu espacio" title="Buscar (Ctrl + K)" @click="commandOpen = true">
            Buscar
          </Button>
          <div v-if="activePage?.type === 'code'" id="knote-code-actions-target" class="knote-code-actions-target" />
          <SaveCloud id="page-save-state" :state="saveCloudState" :can-retry="!activeShared" :can-sign-in="!isDesktopRuntime()"
            @retry="persist()" @resolve="conflictDialogOpen = true" @sign-in="signInWithKarmancos" />
          <button v-if="agentsHere.length" type="button" class="knote-agent-here" :style="{ '--agent': AGENT_COLORS[agentsHere[0].brand] }" :aria-label="agentsHere[0].name + ' está trabajando en esta página. Ver los pasos'" @click="agentStepsOpen = true"><AgentLogo :brand="agentsHere[0].brand" size="sm" busy /><span>Trabajando</span></button>
          <LivePresence v-if="activePage && activeMembers.length" :members="activeMembers" :me="live.me.value" :present="presentIds" @select="goToPerson" @more="shareDialogOpen = true" />
          <Button v-if="activePage" variant="soft" color="neutral" size="sm" :prefix-icon="activeMembers.length ? Users : UserPlus" aria-label="Compartir página" title="Invita a otras personas a editar o publica la página con un enlace." class="knote-topbar-copy-link" @click="shareDialogOpen = true">Compartir</Button>
          <Button v-if="activePage && !activeShared" variant="soft" color="neutral" size="sm" :prefix-icon="Star" :aria-pressed="activePage.favorite" :aria-label="activePage.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos'" :title="activePage.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos'" class="knote-topbar-favorite" :class="{ 'knote-is-favorite': activePage.favorite }" @click="toggleFavorite(activePage)" />
          <DropdownMenu v-if="activePage" id="page-actions" label="Más acciones de página" align="end" variant="surface" :items="pageMenuItems" @select="onPageMenu">
            <template #trigger><Icon :icon="MoreHorizontal" size="sm" /></template>
          </DropdownMenu>
        </div>
      </header>

      <main id="knote-content" :key="selectedId" tabindex="-1" :class="['knote-canvas', { 'knote-canvas--home': !activePage, 'knote-canvas--board': activePage?.type === 'board' || activePage?.type === 'database', 'knote-canvas--document': activePage?.type === 'doc' || activePage?.type === 'folder', 'knote-canvas--writing': activePage?.type === 'doc', 'knote-canvas--code': activePage?.type === 'code', 'knote-canvas--whiteboard': activePage?.type === 'whiteboard', 'knote-canvas--tasks': activePage?.type === 'tasks', 'knote-canvas--reading': activePage?.type === 'doc' || activePage?.type === 'folder' || activePage?.type === 'tasks', 'knote-canvas--wide': activePage?.type === 'board' || activePage?.type === 'database' }]" @pointerdown="pressCanvas" @click.self="writeAtEnd">
        <HomeDashboard
          v-if="!activePage"
          v-model:quick-capture="quickCapture"
          :date-label="dateLabel"
          :greeting="greeting"
          :today-done-count="todayDoneCount"
          :today-tasks="todayTasks"
          :pages="sortedPages"
          :focus-project="focusProject"
          :project-completion="projectCompletion"
          :page-icon="pageIcon"
          :page-icon-style="pageIconStyle"
          :page-type-label="pageTypeLabel"
          :format-relative="formatRelative"
          :first-time="firstTime"
          :starting-up="startingUp"
          @pick-starter="pickStarter"
          @create-page="openCreatePage"
          @select-page="setActive"
          @capture-quick-note="captureQuickNote"
          @toggle-favorite="toggleFavorite"
          @add-today-task="addTodayTask"
          @remove-today-task="removeTodayTask"
          @today-task-changed="todayTaskChanged"
        />

        <template v-else-if="activePage.type === 'folder'">
          <div v-if="activePage.banner" class="knote-page-banner" :style="pageBannerStyle(activePage)">
            <div class="knote-page-banner-actions">
              <Attachment :id="'banner-' + activePage.id" v-model="bannerFiles" class="knote-banner-file-picker" label="Cambiar portada" accept="image/*" :max-size="10485760" size="sm" rounded="lg" hint="Se reduce para guardarse localmente." @update:model-value="setPageBanner" />
              <Button variant="glass" color="neutral" size="sm" :prefix-icon="Paperclip" class="knote-banner-change" @click="openPageBannerPicker(activePage.id)">Cambiar portada</Button>
              <Button variant="glass" color="neutral" size="sm" :prefix-icon="Trash2" class="knote-banner-remove" @click="removePageBanner">Quitar portada</Button>
            </div>
          </div>
          <div v-else class="knote-page-banner-empty">
            <Attachment :id="'banner-' + activePage.id" v-model="bannerFiles" label="Añadir portada" accept="image/*" :max-size="10485760" size="sm" rounded="lg" hint="Opcional · se reduce para guardarse localmente." @update:model-value="setPageBanner" />
          </div>
          <header class="knote-page-heading">
            <div class="knote-page-glyph knote-page-glyph-controls">
              <PageIconPicker :id="'page-icon-' + activePage.id" :label="'Personalizar icono de ' + activePage.title" :icon="pageIcon(activePage)" :icon-id="activePage.icon" :options="pageIconOptions" :color="pageAppearance(pages, activePage).iconColor" @update:icon-id="setPageIcon" @update:color="setPageIconColor" />
            </div>
            <Badge variant="outline" color="secondary" size="sm">CARPETA</Badge>
            <Textarea :id="'title-' + activePage.id" v-model="activePage.title" label="Nombre de la carpeta" placeholder="Nueva carpeta" :rows="1" auto-expand resizable="none" @keydown.enter="finishTitle" size="md" variant="surface" class="knote-title-field" @update:model-value="touchPage(activePage)" />
          </header>
          <BlockEditor @notice="pasteNotice" :key="activePage.id + '-folder-content'" v-model="activePage.content" :page-id="activePage.id" placeholder="Añade una nota sobre esta carpeta…" class="knote-folder-description" @update:model-value="touchPage(activePage)" />
          <FolderContents :pages="pageChildren(activePage.id)" :all-pages="pages" :icon="pageIcon" :icon-color="pageIconColor" :type-label="(page) => pageTypeLabel(page.type)"
            :time="formatRelative" :banner="pageBannerStyle" :editable="!activeShared" @open="setActive" @create="openCreatePage('doc', activePage.id)" />
        </template>

        <WhiteboardWorkspace v-else-if="activePage.type === 'whiteboard'" :page="activePage" @change="updateWhiteboard" />
        <template v-else-if="activePage.type === 'code'">
          <header class="knote-page-heading knote-document-heading knote-code-page-heading">
            <div class="knote-page-glyph knote-page-glyph-controls">
              <PageIconPicker :id="'page-icon-' + activePage.id" :label="'Personalizar icono de ' + activePage.title" :icon="pageIcon(activePage)" :icon-id="activePage.icon" :options="pageIconOptions" :color="pageAppearance(pages, activePage).iconColor" @update:icon-id="setPageIcon" @update:color="setPageIconColor" />
            </div>
            <Badge variant="outline" color="secondary" size="sm">PYTHON</Badge>
            <Input :id="'title-' + activePage.id" v-model="activePage.title" label="Título de la página" placeholder="Python" size="md" variant="surface" class="knote-title-field" @update:model-value="touchPage(activePage)" />
          </header>
          <CodeWorkspace :key="activePage.id + '-python-editor'" :code="activePage.content" :page-id="activePage.id" :page-title="activePage.title" @update-code="updatePythonCode" />
        </template>

        <template v-else>
          <div v-if="activePage.banner" class="knote-page-banner" :style="pageBannerStyle(activePage)">
            <div class="knote-page-banner-actions">
              <Attachment :id="'banner-' + activePage.id" v-model="bannerFiles" class="knote-banner-file-picker" label="Cambiar portada" accept="image/*" :max-size="10485760" size="sm" rounded="lg" hint="Se reduce para guardarse localmente." @update:model-value="setPageBanner" />
              <Button variant="glass" color="neutral" size="sm" :prefix-icon="Paperclip" class="knote-banner-change" @click="openPageBannerPicker(activePage.id)">Cambiar portada</Button>
              <Button variant="glass" color="neutral" size="sm" :prefix-icon="Trash2" class="knote-banner-remove" @click="removePageBanner">Quitar portada</Button>
            </div>
          </div>
          <div v-else class="knote-page-banner-empty">
            <Attachment :id="'banner-' + activePage.id" v-model="bannerFiles" label="Añadir portada" accept="image/*" :max-size="10485760" size="sm" rounded="lg" hint="Opcional · se reduce para guardarse localmente." @update:model-value="setPageBanner" />
          </div>
          <header class="knote-page-heading knote-document-heading">
            <div class="knote-page-glyph knote-page-glyph-controls">
              <PageIconPicker :id="'page-icon-' + activePage.id" :label="'Personalizar icono de ' + activePage.title" :icon="pageIcon(activePage)" :icon-id="activePage.icon" :options="pageIconOptions" :color="pageAppearance(pages, activePage).iconColor" @update:icon-id="setPageIcon" @update:color="setPageIconColor" />
            </div>
            <Badge v-if="activePage.type !== 'doc'" variant="outline" color="secondary" size="sm">{{ pageTypeLabel(activePage.type).toUpperCase() }}</Badge>
            <Textarea :id="'title-' + activePage.id" v-model="activePage.title" label="Título de la página" placeholder="Sin título" :rows="1" auto-expand resizable="none" @keydown.enter="finishTitle" size="md" variant="surface" class="knote-title-field" @update:model-value="touchPage(activePage)" />
          </header>

          <template v-if="activePage.type === 'doc'">
            <BlockEditor @notice="pasteNotice" ref="documentEditor" :key="activePage.id + '-document-content'" v-model="activePage.content" :page-id="activePage.id" placeholder="Empieza a escribir…" class="knote-document-editor" @update:model-value="touchPage(activePage)" />
          </template>
          <template v-else>
            <BlockEditor @notice="pasteNotice" :key="activePage.id + '-page-content'" v-model="activePage.content" :page-id="activePage.id" :placeholder="'Organiza aquí el trabajo y las ideas del proyecto…'" class="knote-page-summary-editor" @update:model-value="touchPage(activePage)" />

            <template v-if="activePage.type === 'tasks'">
              <section class="knote-section knote-task-page">
                <div class="knote-section-heading knote-section-heading--compact"><h2>Pasos de la lista</h2><div class="knote-section-actions"><Badge variant="outline" color="secondary" size="sm">{{ activePage.entries.filter((entry) => entry.done).length }} / {{ activePage.entries.length }}</Badge><Button variant="glass" color="neutral" size="sm" :prefix-icon="Plus" @click="openEntryModal()">Añadir paso</Button></div></div>
                <Progress label="Progreso de la lista" :value="activePage.entries.length ? Math.round(activePage.entries.filter((entry) => entry.done).length / activePage.entries.length * 100) : 0" :show-value="false" color="info" size="sm" />
                <TransitionGroup tag="ul" name="knote-row" class="knote-today-list knote-page-task-list">
                  <li v-for="entry in activePage.entries" :key="entry.id" v-bind="entryPresence(entry.id)" :data-done="Boolean(entry.done)">
                    <Icon v-if="entry.icon" :icon="entryIcon(entry)" size="sm" class="knote-task-list-icon" :style="entryIconStyle(entry)" aria-hidden="true" />
                    <Checkbox :id="'entry-' + entry.id" :model-value="Boolean(entry.done)" :label="entry.title" size="sm" variant="surface" @update:model-value="(done) => entryDoneChanged(activePage!, entry, done)" />
                    <Badge v-if="entry.tag" variant="outline" color="secondary" size="sm">{{ entry.tag }}</Badge>
                    <Button variant="soft" color="neutral" size="sm" shape="fab" :prefix-icon="ArrowUpRight" :aria-label="'Editar ' + entry.title" :title="'Editar ' + entry.title" @click="openEntryDetails(activePage, entry)" />
                  </li>
                  <li v-if="!activePage.entries.length" key="empty" class="knote-empty-row">Esta lista está vacía. Añade un paso para empezar.</li>
                </TransitionGroup>
              </section>
            </template>

            <DatabaseWorkspace v-else-if="databaseState && (activePage.type === 'board' || activePage.type === 'database')" :key="activePage.id"
              :page="activePage" :state="databaseState" :selected-entry-id="entryInspectorOpen && detailPageId === activePage.id ? detailEntryId : null"
              :entry-icon="entryIcon" :entry-icon-style="entryIconStyle"
              @change="activePage && touchPage(activePage)" @state="updateDatabaseState" @open="(entry) => activePage && openEntryDetails(activePage, entry)"
              @set-icon="(entry, icon) => activePage && setEntryIcon(activePage, entry, icon)" @set-icon-color="(entry, color) => activePage && setEntryIconColor(activePage, entry, color)"
              @notify="notify"
            />
          </template>
        </template>
      </main>

      <aside v-if="entryInspectorOpen && detailEntry && detailPage" class="knote-entry-inspector" :aria-label="'Editar ' + detailEntry.title">
        <Card variant="surface" padding="none" class="knote-entry-inspector-card" :aria-label="detailEntry.title" role="region">
          <header id="task-document-header" tabindex="-1" class="knote-entry-inspector-header">
            <div class="knote-task-path"><Icon :icon="pageIcon(detailPage)" size="sm" :style="{ color: pageIconColor(detailPage) }" /><small>{{ detailPage.title }}</small><Icon :icon="ChevronRight" size="xs" />
              <Button v-if="detailParent" variant="soft" color="neutral" size="sm" class="knote-parent-task"
                :title="detailParent.title" :aria-label="'Volver a la tarea ' + detailParent.title" @click="openEntryDetails(detailPage, detailParent)"><span>{{ detailParent.title }}</span></Button>
              <Icon v-if="detailParent" :icon="ChevronRight" size="xs" /><span>{{ detailParent ? 'Subtarea' : 'Tarea' }}</span></div>
            <div class="knote-entry-inspector-header-actions">
              <Button class="knote-task-expand" variant="soft" color="neutral" size="sm" shape="rounded" :prefix-icon="expandedTask ? Minimize2 : Maximize2" :aria-label="expandedTask ? 'Volver al panel lateral' : 'Ampliar página de tarea'" :title="expandedTask ? 'Volver al panel lateral' : 'Ampliar página de tarea'" @click="expandedTask = !expandedTask" />
              <DropdownMenu id="entry-detail-actions" label="Acciones de la tarea" side="bottom" align="end" variant="surface" color="neutral" rounded="lg" class="knote-task-detail-menu" :items="detailEntryMenuItems" @select="onDetailEntryMenu">
                <template #trigger><Icon :icon="MoreHorizontal" size="sm" /><span class="sr-only">Acciones de la tarea</span></template>
              </DropdownMenu>
              <Button variant="soft" color="neutral" size="sm" shape="rounded" :prefix-icon="X" aria-label="Cerrar panel de tarea" title="Cerrar panel" @click="closeEntryDetails" />
            </div>
          </header>
          <div ref="entryInspectorScroll" class="knote-entry-inspector-scroll">
            <div class="knote-entry-detail-title-row">
              <PageIconPicker :id="'entry-icon-' + detailEntry.id" :label="'Personalizar icono de ' + detailEntry.title" :icon="entryIcon(detailEntry)" :icon-id="detailEntry.icon" :options="pageIconOptions" :color="detailEntry.iconColor" subject="tarea" class="knote-entry-icon-picker" @update:icon-id="setEntryIcon(detailPage, detailEntry, $event)" @update:color="setEntryIconColor(detailPage, detailEntry, $event)" />
              <Textarea id="entry-detail-title" :model-value="detailEntry.title" label="Título de la tarea" placeholder="Sin título" :rows="1" auto-expand resizable="none" variant="surface" class="knote-entry-inspector-title" @update:model-value="updateDetailTitle" @keydown.enter.prevent />
            </div>

            <Collapsible id="task-properties" v-model="propertiesOpen" title="Propiedades" size="sm" class="knote-task-disclosure">
              <div class="knote-entry-detail-properties">
                <div v-for="property in detailProperties" :key="detailEntry.id + property.id" class="knote-detail-property-row knote-detail-cell">
                  <Icon :icon="PROPERTY_ICONS[property.type]" size="sm" class="knote-detail-property-icon" aria-hidden="true" />
                  <span class="knote-detail-property-label" aria-hidden="true" :title="property.name">{{ property.name }}</span>
                  <div class="knote-detail-cell-value"><PropertyCell :id="'detail-' + property.id" :page="detailPage" :entry="detailEntry" :property="property" :label="property.name" @change="touchDetailEntry" /></div>
                </div>
                <div v-if="detailPage.type === 'tasks'" class="knote-detail-property-row">
                  <Icon :icon="Tag" size="sm" class="knote-detail-property-icon" aria-hidden="true" />
                  <Input id="entry-detail-tags" :model-value="detailTagsText" label="Etiquetas" placeholder="Añadir etiquetas…" size="sm" variant="surface" @update:model-value="updateDetailTagsText" />
                </div>
              </div>
            </Collapsible>
            <Collapsible id="task-subtasks" v-model="subtasksOpen" :title="'Subtareas · ' + detailSubtaskProgress.done + ' / ' + detailSubtaskProgress.total" size="sm" class="knote-task-disclosure">
              <div class="knote-task-checklist">
                <ul v-if="entrySubtasks(detailEntry).length" class="knote-task-checklist-items">
                  <li v-for="(subtask, index) in entrySubtasks(detailEntry)" :key="subtask.id">
                    <Checkbox :id="'entry-subtask-check-' + subtask.id" :model-value="subtask.done" :label="'Completar ' + subtask.title"
                      size="sm" rounded="sm" variant="outline" class="knote-subtask-tick" @update:model-value="setDetailSubtaskDone(subtask.id, $event)" />
                    <Input :id="'entry-subtask-title-' + subtask.id" :model-value="subtask.title" :label="'Nombre de subtarea ' + (index + 1)"
                      size="sm" variant="surface" class="knote-subtask-text" @update:model-value="setDetailSubtaskTitle(subtask.id, String($event))"
                      @keydown.enter.stop.prevent="focusNewSubtask" />
                    <Button variant="soft" color="neutral" size="sm" :prefix-icon="ArrowUpRight"
                      :aria-label="'Abrir subtarea ' + subtask.title" title="Abrir subtarea" class="knote-task-open-child"
                      @click="openEntryDetails(detailPage, subtask)" />
                  </li>
                </ul>
                <form class="knote-sheet-inline-form" @submit.prevent="addDetailSubtask">
                  <Icon :icon="Plus" size="sm" />
                  <Input id="entry-detail-new-subtask" v-model="newSubtaskTitle" label="Nueva subtarea" placeholder="Nueva subtarea" size="sm" variant="surface" maxlength="500" />
                  <Button v-if="newSubtaskTitle.trim()" type="submit" variant="soft" color="neutral" size="sm">Añadir</Button>
                </form>
              </div>
            </Collapsible>

            <section class="knote-inspector-section knote-entry-detail-content">
              <div class="knote-inspector-section-heading"><h2>Documento</h2><SaveCloud id="entry-save-state" :state="saveCloudState" :can-retry="!activeShared" :can-sign-in="!isDesktopRuntime()" @retry="persist()" @resolve="conflictDialogOpen = true" @sign-in="signInWithKarmancos" /></div>
              <BlockEditor @notice="pasteNotice" :key="'detail-' + detailEntry.id" :model-value="detailEntry.content || ''" :page-id="'detail-' + detailEntry.id" :live-entry="detailEntry.id" placeholder="Escribe o usa / para insertar un bloque…" class="knote-task-detail-editor" @update:model-value="updateDetailContent" />
            </section>
          </div>
        </Card>
      </aside>

            <DeleteEntryDialog v-model="deleteEntryModalOpen" :entry-title="detailEntry?.title || ''" @delete="deleteDetailEntry" />

            <CreatePageDialog
        v-model="createModalOpen"
        v-model:title="createTitle"
        v-model:page-type="createType"
        v-model:parent-id="createParentId"
        :pages="ownPages(pages)"
        :page-type-label="pageTypeLabel"
        @submit="submitNewPage"
        @import-pdf="(pdf) => submitNewPage(undefined, pdf)"
      />

      <MobilePages
        v-if="onPhone"
        v-model="pagesSheetOpen"
        :groups="sidebarGroups"
        :active-id="selectedId"
        :ancestors="activeAncestorIds"
        :account="{ name: isDesktopRuntime() ? 'Mi espacio' : accountTriggerName, status: accountStatus.label, state: accountStatus.state, initials: karmancosProfile ? karmancosInitials : 'K', picture: karmancosProfile?.picture ?? undefined, canOpen: !isDesktopRuntime() }"
        @open="(id) => onSidebarSelect({ id })"
        @trash="trashOpen = true"
        @menu="openSidebarPageMenu"
        @add="(item) => openCreatePage('doc', item.id)"
        @home="goHome"
        @create="openCreatePage('doc')"
        @account="accountModalOpen = true"
        @settings="preferencesOpen = true"
      />
            <MobileTabBar v-if="tabBarVisible" :home="!activePage" :menu-open="mobileSidebarOpen" @home="goHome" @search="commandOpen = true" @create="openCreatePage('doc')" @menu="mobileSidebarOpen = true" />
            <WorkspacePreferencesDialog
        v-model="preferencesOpen"
        :preferences="preferences"
        :sidebar-mode="sidebarMode"
        @set-sidebar-mode="setSidebarMode"
        @set-preference="setPreference"
        @set-width="(value) => setPreference('width', value)"
        @set-density="(value) => setPreference('density', value)"
        @reset="resetPreferences"
        @open-transfer="dataTransferOpen = true"
        @open-shortcuts="preferencesOpen = false; shortcutsOpen = true"
      />
      <ShortcutsDialog v-model="shortcutsOpen" />

      <WorkspaceTransfer v-model="dataTransferOpen" :snapshot="workspaceSnapshot" @import="importWorkspaceTransfer" />

            <PageEntryDialog
        v-model="entryModalOpen"
        v-model:entry-title="entryTitle"
        v-model:entry-due="entryDue"
        v-model:entry-tag="entryTag"
        v-model:entry-priority="entryPriority"
        dialog-title="Añadir paso" :page="activePage"
        @save="saveEntry"
      />

      <CommandMenu id="knote-command-menu" v-model="commandOpen" v-model:query="commandQuery" label="Buscar en KNote" title="Buscar en tu espacio" description="Busca por título, contenido o etiqueta." :groups="commandGroups" mode="dialog" variant="surface" size="md" placeholder="Buscar páginas, tareas y acciones…" hotkey="k" @select="onCommandSelect">
        <template #empty><p class="knote-command-empty">Sin resultados. Prueba con otra palabra o etiqueta.</p></template>
        <template #footer><span><kbd>↑</kbd><kbd>↓</kbd> Moverse</span><span><kbd>↵</kbd> Abrir</span><span><kbd>Esc</kbd> Cerrar</span></template>
      </CommandMenu>
      <ContextMenu
        id="knote-page-context-menu"
        ref="pageContextMenu"
        v-model="pageContextMenuOpen"
        class="knote-page-context-anchor"
        :label="'Acciones de ' + (pageMenuTarget?.title || 'Sin título')"
        :heading="pageMenuTarget?.title || 'Sin título'"
        :heading-icon="pageMenuTarget ? pageIcon(pageMenuTarget) : undefined"
        variant="surface"
        color="neutral"
        :items="sidebarPageMenuItems"
        @select="onSidebarPageMenu"
      />
      <Transition name="knote-invitation" mode="out-in">
        <InvitationCard v-if="openInvitation" :key="openInvitation.id" :invitation="openInvitation" :icon="pageTypeIcon(openInvitation.type)" :type-label="pageTypeLabel(openInvitation.type)"
          :waiting="live.invitations.value.length" :answer="answerInvitation" @later="postponeInvitation(openInvitation.id)" />
      </Transition>
      <AgentSpot :spot="agentSpot" />
      <AgentDock v-model:open="agentStepsOpen" v-model:follow="followAgent" :agents="agents" :title-of="titleOfPage" :current="selectedId" @go="setActive" @dismiss="agentActivity.dismiss" />
      <ToastViewport v-model="toasts" position="bottom-end" :limit="3" label="Avisos de KNote" @dismiss="removeToast" @action="runToastAction" />
    </div>
    </div>
  </template>
</template>
