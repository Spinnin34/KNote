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
