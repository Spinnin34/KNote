export type PageType = 'folder' | 'doc' | 'code' | 'whiteboard' | 'board' | 'database' | 'calendar' | 'tasks';
export type BoardStatus = 'Por hacer' | 'En curso' | 'Hecho';
export type TaskPriority = 'Baja' | 'Media' | 'Alta' | 'Urgente';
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
export type Tone = 'gray' | 'brown' | 'orange' | 'yellow' | 'green' | 'teal' | 'blue' | 'purple' | 'pink' | 'red';
export type FieldType = 'text' | 'number' | 'currency' | 'percent' | 'progress' | 'rating' | 'checkbox' | 'select' | 'multiselect' | 'date' | 'url' | 'email' | 'phone' | 'image' | 'formula';
export interface FieldOption { id: string; name: string; color: Tone }
export interface DatabaseField {
  id: string; name: string; type: FieldType;
  /** Choices of select and multiselect. Their values are option ids, separated by commas. */
  options?: FieldOption[];
  /** ISO code used by prices, and by formulas shown as a price. */
  currency?: string; decimals?: number;
  /** Refers to other properties by id, as {field-…} or {status}. */
  formula?: string; format?: 'number' | 'currency' | 'percent';
}
/** A column of the board. `status` says what it means for the rest of KNote, such as whether the entry is done. */
export interface BoardStage { id: string; name: string; color: Tone; status: BoardStatus; limit?: number }
export interface DatabaseSettings { stages?: BoardStage[]; labels?: Partial<Record<'title' | DatabaseProperty, string>>; tagColors?: { name: string; color: Tone }[] }
export type DatabaseViewType = 'table' | 'board' | 'gallery' | 'list' | 'calendar' | 'chart';
export type FilterOperator = 'is' | 'is_not' | 'contains' | 'not_contains' | 'gt' | 'gte' | 'lt' | 'lte' | 'empty' | 'not_empty' | 'today' | 'this_week' | 'this_month' | 'next_7_days' | 'past';
export interface FilterRule { id: string; property: string; operator: FilterOperator; value?: string }
export interface SortRule { property: string; direction: 'asc' | 'desc' }
export type SummaryKind = 'count' | 'sum' | 'average' | 'min' | 'max' | 'median' | 'filled' | 'empty' | 'unique' | 'checked' | 'percent_checked';
export interface Measure { property: string; kind: SummaryKind }
/** A saved way of looking at a board or table. Everyone who edits the page shares them. */
export interface DatabaseView {
  id: string; name: string; type: DatabaseViewType; filters: FilterRule[]; match: 'all' | 'any'; sorts: SortRule[]; hidden: string[];
  groupBy?: string; colorBy?: string; dateBy?: string; cover?: string; size?: 'small' | 'medium' | 'large'; hideEmpty?: boolean;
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
