export type PageType = 'folder' | 'doc' | 'code' | 'whiteboard' | 'board' | 'database' | 'tasks';
export type BoardStatus = 'Por hacer' | 'En curso' | 'Hecho';
/** Id of one of the priorities of the page. These four are what a page has until it makes its own. */
export type TaskPriority = 'Baja' | 'Media' | 'Alta' | 'Urgente' | (string & {});
export type DatabaseProperty = 'content' | 'status' | 'priority' | 'due' | 'tags';
export type DatabaseSort = 'manual' | 'title' | 'title-desc' | 'due' | 'due-desc' | 'priority' | 'status';
export type DatabaseFilter = 'Todas' | BoardStatus;
export interface DatabaseViewState {
  view: 'board' | 'table'; query: string; filter: DatabaseFilter; sort: DatabaseSort;
  columnOrder?: string[]; columnWidths?: Record<string, number>;
  properties: DatabaseProperty[]; hiddenFields?: string[]; collapsedEntryIds: string[];
  /** The saved view on screen. The rest of the settings above are only used by pages without saved views. */
  activeViewId?: string; collapsedGroups?: string[];
}
export type NamedTone = 'gray' | 'brown' | 'orange' | 'yellow' | 'green' | 'teal' | 'blue' | 'purple' | 'pink' | 'red';
/** One of the colours with a name, or any other as #rrggbb in lower case. */
export type Tone = NamedTone | `#${string}`;
export type FieldType = 'text' | 'number' | 'currency' | 'percent' | 'progress' | 'rating' | 'checkbox' | 'select' | 'multiselect' | 'date' | 'url' | 'email' | 'phone' | 'image' | 'formula';
export interface FieldOption { id: string; name: string; color: Tone }
export interface DatabaseField {
  id: string; name: string; type: FieldType;
  /** Choices of select and multiselect. Their values are option ids, separated by commas. */
  options?: FieldOption[];
  /** ISO code used by prices, and by formulas shown as a price. */
  currency?: string; decimals?: number;
  /** What a number is measured in, such as ms, and which end of the scale is the good one. */
  unit?: string; better?: 'higher' | 'lower';
  /** Refers to other properties by id, as {field-…} or {status}. */
  formula?: string; format?: 'number' | 'currency' | 'percent';
}
/** A column of the board. `status` says what it means for the rest of KNote, such as whether the entry is done. */
export interface BoardStage { id: string; name: string; color: Tone; status: BoardStatus; limit?: number }
export interface DatabaseSettings { stages?: BoardStage[]; /** From the least to the most urgent. */ priorities?: FieldOption[]; labels?: Partial<Record<'title' | DatabaseProperty, string>>; tagColors?: { name: string; color: Tone }[] }
export type DatabaseViewType = 'table' | 'board' | 'gallery' | 'list' | 'calendar' | 'chart' | 'dashboard';
export type FilterOperator = 'is' | 'is_not' | 'contains' | 'not_contains' | 'gt' | 'gte' | 'lt' | 'lte' | 'empty' | 'not_empty' | 'today' | 'this_week' | 'this_month' | 'next_7_days' | 'past';
export interface FilterRule { id: string; property: string; operator: FilterOperator; value?: string; /** Several choices, when there is more than one: any of them counts. `value` is the first. */ values?: string[] }
export interface SortRule { property: string; direction: 'asc' | 'desc' }
export type SummaryKind = 'count' | 'sum' | 'average' | 'min' | 'max' | 'median' | 'filled' | 'empty' | 'unique' | 'checked' | 'percent_checked';
export interface Measure { property: string; kind: SummaryKind }
export type ChartStyle = 'bars' | 'columns' | 'line' | 'area' | 'donut' | 'dots' | 'matrix' | 'scatter' | 'number';
export type ChartOrder = 'auto' | 'best' | 'high' | 'low' | 'name' | 'natural';
export type ChartPeriod = 'day' | 'week' | 'month' | 'quarter' | 'year';
/** How a chart is drawn. What each bar is comes from `groupBy` of the view, and what it measures from `measure` or, when there are several, from here. */
export interface ChartSettings {
  style?: ChartStyle; measures?: Measure[];
  /** Id of a property: one series for each of its values. */
  splitBy?: string; stack?: 'stacked' | 'percent';
  /** Measures of different size or unit go in panels of their own, unless it says otherwise. */
  panels?: 'together' | 'apart';
  order?: ChartOrder; limit?: number; period?: ChartPeriod;
  /** Name of the group or series the rest are compared with. */
  baseline?: string; target?: number; highlight?: boolean; values?: boolean;
  /** Numeric properties of the two axes of a scatter chart. */
  x?: string; y?: string;
}
/** Of a card, or how much of the line of a dashboard a chart takes: a third, half, two thirds or all of it. */
export type ChartSize = 'small' | 'medium' | 'wide' | 'large';
/** A saved way of looking at a board or table. Everyone who edits the page shares them. */
export interface DatabaseView {
  id: string; name: string; type: DatabaseViewType; filters: FilterRule[]; match: 'all' | 'any'; sorts: SortRule[]; hidden: string[];
  groupBy?: string; colorBy?: string; dateBy?: string; cover?: string; size?: ChartSize; hideEmpty?: boolean;
  chart?: ChartSettings;
  /** Ids of the charts of a dashboard, in order. Without them, all of the page. */
  panels?: string[];
  /** Kept, but out of the tabs. */
  tucked?: boolean; icon?: string; note?: string;
  /** Whether the row of totals is there. Without it, only when something is calculated. */
  totals?: boolean;
  measure?: Measure; summaries?: Record<string, SummaryKind>; columnOrder?: string[]; columnWidths?: Record<string, number>;
}
export interface PageSubtask extends PageEntry { done: boolean }
export interface PageEntry {
  id: string; title: string; status: BoardStatus; /** Id of the board column, when the page has its own. */ stage?: string; due?: string; tag?: string; tags?: string[];
  fields?: Record<string, string | boolean>; priority?: TaskPriority; content?: string; subtasks?: PageSubtask[]; done?: boolean;
  icon?: string; iconColor?: string;
}
export interface WorkspacePage {
  id: string; title: string; type: PageType; parentId: string | null; content: string;
  favorite: boolean; updatedAt: number; createdAt: number; sortOrder?: number; entries: PageEntry[]; tagOptions?: string[]; fields?: DatabaseField[]; views?: DatabaseView[]; database?: DatabaseSettings; icon?: string; iconColor?: string; banner?: string;
}
export interface TodayTask { id: string; title: string; done: boolean; group: string }
export type GlassStrength = 'soft' | 'balanced' | 'deep';
export type CanvasWidth = 'compact' | 'standard' | 'wide';
export type ReadingDensity = 'comfortable' | 'compact';
export interface WorkspacePreferences { glass: GlassStrength; width: CanvasWidth; density: ReadingDensity }
export type SidebarMode = 'fixed' | 'floating';
