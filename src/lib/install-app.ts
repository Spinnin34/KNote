import { computed, shallowRef } from 'vue';
import { isDesktopRuntime } from '@/lib/desktop-vault';

/** Only Chromium browsers have it, so TypeScript does not know it. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

/** Opened from its icon, in a window of its own. */
export function isInstalledApp(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches === true || isIosHomeScreenApp();
}
/** Only iPhone and iPad have this property. */
export function isIosHomeScreenApp(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** The steps for browsers that install applications but do not let a page ask for it. */
export function installStepsFor(userAgent: string, touchPoints = 0): string | null {
  // An iPad introduces itself as a Mac, but no Mac has a touch screen.
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) {
    return 'Toca Compartir y elige «Añadir a pantalla de inicio».';
  }
  if (/Android/.test(userAgent) && /Firefox\//.test(userAgent)) {
    return 'Abre el menú del navegador y elige «Añadir a pantalla de inicio».';
  }
  if (/Macintosh/.test(userAgent) && /Version\/[\d.]+ Safari\//.test(userAgent)) {
    return 'En el menú Archivo de Safari, elige «Añadir al Dock».';
  }
  return null;
}

const pending = shallowRef<InstallPromptEvent | null>(null);
const installed = shallowRef(isInstalledApp());

// The browser offers it once, soon after loading: listen from the start, not when the settings open.
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  pending.value = event as InstallPromptEvent;
});
window.addEventListener('appinstalled', () => {
  pending.value = null;
  installed.value = true;
});

export const canInstall = computed(() => pending.value !== null);
export const installSteps = computed(() => installed.value || isDesktopRuntime()
  ? null
  : installStepsFor(navigator.userAgent, navigator.maxTouchPoints));

export async function installApp(): Promise<void> {
  const event = pending.value;
  // Each offer can be used only once; the browser sends another if it is turned down.
  pending.value = null;
  await event?.prompt();
}
