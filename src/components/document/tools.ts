import type { LucideIcon } from '@lucide/vue';
import { readableOn } from '@/domain/components/table-style';
import { pageOf, shortAddress } from '@/domain/links';
import { pageIconOptions } from '@/domain/workspace/page-icons';

export const iconOf = (id: unknown): LucideIcon | undefined => pageIconOptions.find((option) => option.id === id)?.icon;
export const tint = (color: unknown): Record<string, string> | undefined => typeof color === 'string' ? { '--c': color, '--c-ink': readableOn(color) } : undefined;
/** What a question knows about the exam it is part of. */
export interface ExamPlace { state: 'open' | 'pending' | 'graded'; number: number }
/** What an exam knows about its questions. */
export interface ExamSummary { count: number; answered: number; points: number; results: ('right' | 'partial' | 'wrong' | 'pending')[] }

export function videoFrame(url: string): string | null {
  const youtube = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(url)?.[1];
  if (youtube) return `https://www.youtube-nocookie.com/embed/${youtube}?autoplay=1`;
  const vimeo = /vimeo\.com\/(?:video\/)?(\d{6,12})/.exec(url)?.[1];
  return vimeo ? `https://player.vimeo.com/video/${vimeo}?autoplay=1` : null;
}
export const siteOf = (url: string): string => { try { return pageOf(url) ? 'Página de KNote' : new URL(url).hostname.replace(/^www\./, '') || shortAddress(url); } catch { return /^(?:mailto|tel):/i.test(url) ? shortAddress(url) : url && 'Página de KNote'; } };
/** Nothing to click while there is no address. */
export const linkTarget = (url: string | undefined): Record<string, string> => !url ? {} : url.startsWith('#') ? { href: url } : { href: url, target: '_blank', rel: 'noopener noreferrer' };
