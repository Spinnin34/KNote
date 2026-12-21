// The startup screen lives in index.html so it is visible before the bundle loads.
export function setStartupSplash(visible: boolean): void {
  document.getElementById('knote-splash')?.toggleAttribute('data-hidden', !visible);
}
