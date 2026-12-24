export type AccessibilitySettings = { contrast: 'normal' | 'more'; motion: 'normal' | 'less'; reading: 'normal' | 'easy' };
type Option<K extends keyof AccessibilitySettings> = { id: AccessibilitySettings[K]; label: string };

export const contrastOptions: Option<'contrast'>[] = [{ id: 'normal', label: 'Normal' }, { id: 'more', label: 'Alto' }];
export const motionOptions: Option<'motion'>[] = [{ id: 'normal', label: 'Completas' }, { id: 'less', label: 'Mínimas' }];
export const readingOptions: Option<'reading'>[] = [{ id: 'normal', label: 'Normal' }, { id: 'easy', label: 'Cómoda' }];
export const defaultAccessibility: AccessibilitySettings = { contrast: 'normal', motion: 'normal', reading: 'normal' };

const STORAGE_KEY = 'knote.accessibility.v1';
const deviceAsks = (query: string) => window.matchMedia?.(query)?.matches === true;

/** Like the size of the text, these belong to the device and not to the account. */
export function readAccessibility(): AccessibilitySettings {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<AccessibilitySettings> | null;
    return {
      contrast: stored?.contrast === 'more' ? 'more' : 'normal',
      motion: stored?.motion === 'less' ? 'less' : 'normal',
      reading: stored?.reading === 'easy' ? 'easy' : 'normal',
    };
  } catch { return { ...defaultAccessibility }; }
}
/** What the device asks for always counts; the settings can only add to it. */
function paint(settings: AccessibilitySettings): void {
  const { dataset } = document.documentElement;
  dataset.contrast = settings.contrast === 'more' || deviceAsks('(prefers-contrast: more)') ? 'more' : 'normal';
  dataset.motion = settings.motion === 'less' || deviceAsks('(prefers-reduced-motion: reduce)') ? 'less' : 'normal';
  dataset.reading = settings.reading;
}
export function applyAccessibility(settings: AccessibilitySettings): void {
  paint(settings);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* They still apply to this visit. */ }
}
export function watchAccessibility(): void {
  paint(readAccessibility());
  for (const query of ['(prefers-contrast: more)', '(prefers-reduced-motion: reduce)']) {
    window.matchMedia?.(query)?.addEventListener?.('change', () => paint(readAccessibility()));
  }
}
/** Whether movement made from code has to be left out. */
export function wantsLessMotion(): boolean {
  return document.documentElement.dataset.motion === 'less' || deviceAsks('(prefers-reduced-motion: reduce)');
}

let region: HTMLElement | undefined;
/** Tells a screen reader about something that changed without the focus moving to it. */
export function announce(text: string): void {
  if (!region?.isConnected) {
    region = document.createElement('div');
    region.className = 'sr-only';
    region.setAttribute('role', 'status');
    document.body.append(region);
  }
  const target = region;
  target.textContent = '';
  // Emptied first, so the same words are read again when they happen twice.
  window.setTimeout(() => { target.textContent = text; }, 60);
}
