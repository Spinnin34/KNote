export type TextSize = 'normal' | 'large' | 'larger';
export const textSizeOptions: { id: TextSize; label: string }[] = [
  { id: 'normal', label: 'Normal' }, { id: 'large', label: 'Grande' }, { id: 'larger', label: 'Muy grande' },
];
const STORAGE_KEY = 'knote.text-size.v1';
const scale: Record<TextSize, string> = { normal: '', large: '112.5%', larger: '125%' };

/** It belongs to the device, not to the account: a phone and a big screen rarely need the same size. */
export function readTextSize(): TextSize {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return textSizeOptions.find(({ id }) => id === stored)?.id ?? 'normal';
  } catch { return 'normal'; }
}
/** Every measure of the interface is in rem, so the whole of it grows with the text. */
export function applyTextSize(size: TextSize): void {
  document.documentElement.style.fontSize = scale[size];
  try { localStorage.setItem(STORAGE_KEY, size); } catch { /* The size still applies to this visit. */ }
}
