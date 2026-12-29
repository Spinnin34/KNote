import { createApp } from 'vue';
import App from './App.vue';
import ConnectPage from './components/workspace/ConnectPage.vue';
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/inter/wght-italic.css';
import './style.css';
import './styles/karmancos-app.css';
import './styles/karmancos-app-cloud.css';
import './styles/karmancos-app-live.css';
import './styles/karmancos-app-harmony.css';
import './styles/karmancos-app-ink.css';
import './styles/karmancos-app-home.css';
import './styles/karmancos-app-touch.css';
import './styles/karmancos-app-phone.css';
import './styles/karmancos-app-views.css';
import './styles/karmancos-app-agents.css';
import './styles/karmancos-app-access.css';
import { karmancosTheme } from '@/themes/karmancos';
import { createDesignThemeStore } from '@/theme/theme-store';
import { watchAccessibility } from '@/lib/accessibility';
import { applyTextSize, readTextSize } from '@/lib/text-size';
import { watchVisibleArea } from '@/lib/visible-area';
import { bootstrapDesktopVault, isDesktopRuntime } from '@/lib/desktop-vault';

// /carga keeps the startup screen from index.html looping, without opening the app.
if (window.location.pathname.replace(/\/$/, '') === '/carga') {
  document.title = 'Pantalla de carga · KNote';
} else {
  await bootstrapDesktopVault();

  const designThemeStore = createDesignThemeStore({
    themes: [karmancosTheme],
    ...(isDesktopRuntime() ? { storage: null } : {}),
  });
  designThemeStore.selectTheme(karmancosTheme.id);

  applyTextSize(readTextSize());
  watchAccessibility();
  watchVisibleArea();
  // /conectar is where other applications ask for access. It needs the look of KNote, not the workspace.
  createApp(window.location.pathname === '/conectar' ? ConnectPage : App).mount('#app');
}
