import { defineAsyncComponent, markRaw, type Component } from 'vue';
import type { DatabaseViewType } from '@/domain/workspace/types';
import BoardView from './BoardView.vue';
import TableView from './TableView.vue';

export const VIEW_COMPONENTS: Record<DatabaseViewType, Component> = {
  table: markRaw(TableView), board: markRaw(BoardView), gallery: defineAsyncComponent(() => import('./GalleryView.vue')), list: defineAsyncComponent(() => import('./ListView.vue')),
  calendar: defineAsyncComponent(() => import('./CalendarView.vue')), chart: defineAsyncComponent(() => import('./ChartView.vue')), dashboard: defineAsyncComponent(() => import('./DashboardView.vue')),
};
