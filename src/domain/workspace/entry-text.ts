import type { PageEntry } from '@/domain/workspace/types';

export function entryDescription(entry: Pick<PageEntry, 'content'>): string {
  return (entry.content || '')
    .replace(/^knote-rich-v1:/, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(?:p|div|li|h[1-6])\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function entryDateLabel(entry: PageEntry): string {
  if (!entry.due) return 'Sin fecha';
  if (/^\d{4}-\d{2}-\d{2}$/.test(entry.due)) return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(new Date(entry.due + 'T12:00:00'));
  return entry.due;
}

/** The day of an entry. Old entries may say «hoy» or «5 mar» instead of a date. */
export function entryCalendarDate(entry: PageEntry): Date | null {
  if (!entry.due) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(entry.due)) {
    const [year, month, day] = entry.due.split('-').map(Number);
    const date = new Date(year, month - 1, day, 12);
    return date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day ? null : date;
  }
  const base = new Date();
  if (entry.due.toLocaleLowerCase('es') === 'hoy') return new Date(base.getFullYear(), base.getMonth(), base.getDate(), 12);
  if (entry.due.toLocaleLowerCase('es') === 'mañana') return new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, 12);
  if (entry.due.toLocaleLowerCase('es') === 'ayer') return new Date(base.getFullYear(), base.getMonth(), base.getDate() - 1, 12);
  const match = entry.due.match(/^(\d{1,2})\s+([a-záéíóúñ.]+)/i);
  if (!match) return null;
  const months: Record<string, number> = { ene: 0, enero: 0, feb: 1, febrero: 1, mar: 2, marzo: 2, abr: 3, abril: 3, may: 4, mayo: 4, jun: 5, junio: 5, jul: 6, julio: 6, ago: 7, agosto: 7, sep: 8, sept: 8, septiembre: 8, oct: 9, octubre: 9, nov: 10, noviembre: 10, dic: 11, diciembre: 11 };
  const month = months[match[2].toLocaleLowerCase('es').replace('.', '')];
  if (month === undefined) return null;
  const day = Number(match[1]);
  const date = new Date(base.getFullYear(), month, day, 12);
  return date.getMonth() === month && date.getDate() === day ? date : null;
}
