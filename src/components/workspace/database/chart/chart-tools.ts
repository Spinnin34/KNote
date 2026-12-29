import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue';
import { SERIES_TONES, type ChartPanel, type ChartSeries } from '@/domain/database/charts';
import type { Tone } from '@/domain/workspace/types';

/** A series alone needs no colour to be told apart: it wears the accent. */
export function seriesTone(series: ChartSeries, panel: Pick<ChartPanel, 'series'>): Tone | undefined {
  if (series.color) return series.color;
  return panel.series.length > 1 ? SERIES_TONES[series.slot % SERIES_TONES.length] : undefined;
}
/** Width in real pixels, so that what is drawn keeps its text at reading size. */
export function useWidth(): { box: Ref<HTMLElement | null>; width: Ref<number> } {
  const box = ref<HTMLElement | null>(null);
  const width = ref(640);
  let observer: ResizeObserver | undefined;
  onMounted(() => {
    const measure = () => { const next = box.value?.clientWidth; if (next) width.value = next; };
    measure();
    observer = new ResizeObserver(measure);
    if (box.value) observer.observe(box.value);
  });
  onBeforeUnmount(() => observer?.disconnect());
  return { box, width };
}
export const LETTER = 6.3;
export const textWidth = (text: string): number => text.length * LETTER;
export const shorten = (text: string, room: number): string => { const most = Math.max(2, Math.floor(room / LETTER)); return text.length <= most ? text : text.slice(0, most - 1).trimEnd() + '…'; };
