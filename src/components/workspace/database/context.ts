import { inject, type ComputedRef, type InjectionKey } from 'vue';
import type { LucideIcon } from '@lucide/vue';
import {
  AlignLeft, ChartNoAxesCombined, CalendarDays, ChartNoAxesColumn, CircleDot, FileText, Flag, Hash, Image, LayoutDashboard, LayoutGrid, Link2, List, ListChecks, Mail, Percent, Phone, Sigma, SquareCheck, Star, Table2, Tag, TrendingUp, Banknote, ChevronDownCircle,
} from '@lucide/vue';
import { pageIconOptions } from '@/domain/workspace/page-icons';
import type { Property } from '@/domain/database/properties';
import type { DatabaseView, DatabaseViewState, DatabaseViewType, PageEntry, WorkspacePage } from '@/domain/workspace/types';
import { entryCalendarDate } from '@/domain/workspace/entry-text';

/** What every view of a board or table shares, so that each one only cares about how it looks. */
export interface DatabaseContext {
  page: ComputedRef<WorkspacePage>;
  view: ComputedRef<DatabaseView>;
  /** Entries that match the filters and the search, in order. */
  entries: ComputedRef<PageEntry[]>;
  properties: ComputedRef<Property[]>;
  /** The visible ones, without the title, in the order chosen. */
  visible: ComputedRef<Property[]>;
  readonly: boolean;
  /** Share link through which a published page reads its images. */
  token?: string;
  selectedId: ComputedRef<string | null>;
  icon: (entry: PageEntry) => LucideIcon;
  iconStyle: (entry: PageEntry) => Record<string, string>;
  open: (entry: PageEntry) => void;
  touch: () => void;
  /** Creates an entry that fits what is on screen and opens it. */
  create: (fill?: (entry: PageEntry) => void) => void;
  setView: (change: Partial<DatabaseView>) => void;
  /** The same for another view of the page, such as a chart of the dashboard that is open. */
  setViewOf: (id: string, change: Partial<DatabaseView>) => void;
  /** Subtasks that match, in the order of the view. */
  children: (entry: PageEntry) => PageEntry[];
  /** Something is narrowing the list, so folded branches have to be shown. */
  filtering: ComputedRef<boolean>;
  /** What each person sees in their own way: folded rows and groups. */
  state: ComputedRef<DatabaseViewState>;
  setState: (change: Partial<DatabaseViewState>) => void;
  setIcon: (entry: PageEntry, icon: string | undefined) => void;
  setIconColor: (entry: PageEntry, color: string) => void;
  /** Opens the editor of a property; without an id, a new one. */
  editProperty: (id?: string) => void;
  /** Opens the list of statuses, of priorities or of the options of a select. */
  editChoices: (property: string) => void;
  /** Adds a filter by a property and shows the filters. */
  filterBy: (property: Property) => void;
  addView: (type: DatabaseViewType) => void;
  notify: (title: string, description: string, color?: 'info' | 'warning') => void;
}
export const databaseContextKey: InjectionKey<DatabaseContext> = Symbol('knote-database');
/** For views that are only read, such as a published page. */
export const READ_ONLY_CONTEXT = { setView: () => {}, setViewOf: () => {}, setIcon: () => {}, setIconColor: () => {}, editProperty: () => {}, editChoices: () => {}, filterBy: () => {}, addView: () => {}, notify: () => {}, touch: () => {}, create: () => {} };
export function useDatabase(): DatabaseContext {
  const context = inject(databaseContextKey);
  if (!context) throw new Error('A database view needs its context.');
  return context;
}

/** Those on screen first: they are the ones people look for in a list. */
export const visibleFirst = (list: readonly Property[], visible: readonly Property[]): Property[] => {
  const shown = new Set(['title', ...visible.map(({ id }) => id)]);
  return [...list.filter(({ id }) => shown.has(id)), ...list.filter(({ id }) => !shown.has(id))];
};

export const VIEW_ICONS: Record<DatabaseViewType, LucideIcon> = { table: Table2, board: LayoutDashboard, gallery: LayoutGrid, list: List, calendar: CalendarDays, chart: ChartNoAxesColumn, dashboard: ChartNoAxesCombined };
export const viewIcon = (view: Pick<DatabaseView, 'type' | 'icon'>): LucideIcon => pageIconOptions.find((option) => option.id === view.icon)?.icon ?? VIEW_ICONS[view.type];
export const PROPERTY_ICONS: Record<Property['type'], LucideIcon> = {
  title: FileText, content: AlignLeft, status: CircleDot, priority: Flag, due: CalendarDays, tags: Tag, text: AlignLeft, number: Hash, currency: Banknote, percent: Percent, progress: TrendingUp, rating: Star,
  checkbox: SquareCheck, select: ChevronDownCircle, multiselect: ListChecks, date: CalendarDays, url: Link2, email: Mail, phone: Phone, image: Image, formula: Sigma,
};

export function dayText(date: Date): string {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}
export function textDay(value: unknown): Date | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + 'T12:00:00') : null;
}
/** The day a date property holds, also when it was written by hand. */
export function entryDay(entry: PageEntry, property: string, value: unknown): Date | null {
  return property === 'due' ? entryCalendarDate(entry) : textDay(value);
}
export const countLabel = (count: number): string => `${count} ${count === 1 ? 'elemento' : 'elementos'}`;
