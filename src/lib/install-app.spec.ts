import { expect, it, vi } from 'vitest';
import { canInstall, installApp, installStepsFor } from './install-app';

const SAFARI = 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15';

it('explains how to install it where the page cannot ask', () => {
  expect(installStepsFor(`Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) ${SAFARI}`, 5)).toContain('Compartir');
  expect(installStepsFor(`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI}`, 5)).toContain('Compartir');
  expect(installStepsFor(`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI}`)).toContain('Dock');
  expect(installStepsFor('Mozilla/5.0 (Android 16; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0', 5)).toContain('menú');
});
it('stays quiet in browsers with their own offer or without applications', () => {
  expect(installStepsFor('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36')).toBeNull();
  expect(installStepsFor('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0')).toBeNull();
});
it('keeps the offer of the browser until it is used', async () => {
  const prompt = vi.fn(async () => undefined);
  const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt });
  expect(canInstall.value).toBe(false);
  window.dispatchEvent(offer);
  expect(offer.defaultPrevented).toBe(true);
  expect(canInstall.value).toBe(true);
  await installApp();
  expect(prompt).toHaveBeenCalledOnce();
  expect(canInstall.value).toBe(false);
});
