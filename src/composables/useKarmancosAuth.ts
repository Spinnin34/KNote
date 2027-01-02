import { computed, readonly, ref, shallowRef } from 'vue';
import { isDesktopRuntime } from '@/lib/desktop-vault';
import { isIosHomeScreenApp } from '@/lib/install-app';

export interface KarmancosProfile {
  subject: string;
  username: string | null;
  givenName: string | null;
  familyName: string | null;
  fullName: string | null;
  picture: string | null;
}

/** Where people edit their name, photo and security; KNote only reads them. */
const MANAGE_URL = 'https://id.karmancos.space/cuenta#personal';

type AuthStatus = 'loading' | 'ready' | 'signing-in' | 'signed-in' | 'signed-out' | 'unconfigured';

interface SessionResponse {
  configured?: boolean;
  profile?: unknown;
}

const configured = ref(false);
const status = ref<AuthStatus>('loading');
const profile = shallowRef<KarmancosProfile | null>(null);
const errorMessage = ref('');
const errorCode = ref<string | null>(null);
const isBusy = computed(() => status.value === 'loading' || status.value === 'signing-in');

let initialization: Promise<void> | null = null;

function textClaim(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 180) : null;
}

function profileFromResponse(value: unknown): KarmancosProfile | null {
  if (typeof value !== 'object' || value === null) return null;
  const claims = value as Record<string, unknown>;
  const subject = textClaim(claims.subject);
  if (!subject) return null;

  let picture: string | null = null;
  const candidate = textClaim(claims.picture);
  if (candidate) {
    try {
      const url = new URL(candidate);
      if (url.protocol === 'https:') picture = url.href;
    } catch {
      // An invalid image URL does not prevent the account profile from loading.
    }
  }

  return {
    subject,
    username: textClaim(claims.username),
    givenName: textClaim(claims.givenName),
    familyName: textClaim(claims.familyName),
    fullName: textClaim(claims.fullName),
    picture,
  };
}

function showAuthError(code: string): void {
  const messages: Record<string, string> = {
    configuration: 'El inicio de sesión todavía no está configurado en el servidor.',
    denied: 'Has cancelado el acceso. KNote sigue funcionando en este dispositivo.',
    provider: 'Karmancos ID rechazó el inicio de sesión. Comprueba que la URL de retorno esté registrada exactamente para este cliente.',
    credentials: 'Karmancos ID rechazó las credenciales. Comprueba que el ID y el secreto pertenezcan al mismo cliente confidencial y estén actualizados en Vercel.',
    grant: 'Karmancos ID rechazó el código de acceso. Inicia sesión de nuevo y, si persiste, revisa la configuración del callback.',
    state: 'No se pudo validar el retorno de Karmancos ID. Vuelve a iniciar sesión.',
    callback: 'No se pudo validar tu cuenta con Karmancos ID. Revisa los registros del servidor para identificar el motivo.',
  };
  errorCode.value = code;
  errorMessage.value = messages[code] ?? messages.provider;
}

function consumeAuthError(): void {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('authError');
  if (!code) return;
  showAuthError(code);
  url.searchParams.delete('authError');
  window.history.replaceState(window.history.state, document.title, `${url.pathname}${url.search}${url.hash}`);
}

async function initialize(): Promise<void> {
  if (isDesktopRuntime()) {
    configured.value = false;
    status.value = 'unconfigured';
    return;
  }
  if (initialization) return initialization;

  initialization = (async () => {
    consumeAuthError();
    try {
      const response = await fetch('/auth/session', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error('No se pudo consultar la sesión.');
      const session = await response.json() as SessionResponse;
      configured.value = session.configured === true;
      profile.value = profileFromResponse(session.profile);
      status.value = profile.value ? 'signed-in' : configured.value ? 'ready' : 'unconfigured';
    } catch {
      profile.value = null;
      configured.value = false;
      status.value = 'signed-out';
      errorCode.value = 'session';
      errorMessage.value = 'No se pudo comprobar la sesión de Karmancos ID. Vuelve a intentarlo.';
    }
  })();
  return initialization;
}

const POPUP_WIDTH = 460;
const POPUP_HEIGHT = 720;
let channel: BroadcastChannel | null = null;
let chooseAccount = false;

function openSignInWindow(url: string): boolean {
  // From the home screen of an iPhone, another window is a separate browser that may not be able to answer.
  if (typeof BroadcastChannel !== 'function' || isIosHomeScreenApp()) return false;
  const left = Math.round(window.screenX + Math.max(0, (window.outerWidth - POPUP_WIDTH) / 2));
  const top = Math.round(window.screenY + Math.max(0, (window.outerHeight - POPUP_HEIGHT) / 2.5));
  if (!window.open(url, 'knote-auth', `popup,width=${POPUP_WIDTH},height=${POPUP_HEIGHT},left=${left},top=${top}`)) return false;

  channel?.close();
  channel = new BroadcastChannel('knote-auth');
  channel.onmessage = (event: MessageEvent<{ error?: unknown }>) => {
    channel?.close();
    channel = null;
    const error = event.data?.error;
    if (typeof error === 'string') {
      status.value = 'ready';
      showAuthError(error);
      return;
    }
    // Starting over loads the account's workspace the same way as opening KNote already signed in.
    window.location.reload();
  };
  // KNote is isolated and cannot know whether the window was closed, so coming back here enables the button again.
  window.addEventListener('focus', () => {
    window.setTimeout(() => { if (status.value === 'signing-in') status.value = 'ready'; }, 600);
  }, { once: true });
  return true;
}

function signIn(): void {
  errorMessage.value = '';
  errorCode.value = null;
  if (!configured.value) {
    status.value = 'unconfigured';
    errorCode.value = 'configuration';
    errorMessage.value = 'El inicio de sesión todavía no está configurado en el servidor.';
    return;
  }

  status.value = 'signing-in';
  const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const query = new URLSearchParams({ returnTo: returnTo || '/', ...(chooseAccount ? { prompt: 'select_account' } : {}) });
  if (!openSignInWindow(`/auth/login?${query}&display=popup`)) window.location.assign(`/auth/login?${query}`);
}

async function signOut(): Promise<void> {
  if (isDesktopRuntime()) return;
  errorMessage.value = '';
  errorCode.value = null;
  try {
    const response = await fetch('/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    if (!response.ok) throw new Error('No se pudo cerrar la sesión.');
    chooseAccount = true;
    profile.value = null;
    status.value = configured.value ? 'signed-out' : 'unconfigured';
  } catch {
    errorCode.value = 'logout';
    errorMessage.value = 'No se pudo cerrar la sesión de KNote. Inténtalo de nuevo.';
  }
}

/** Every tab of this browser shares the session, so closing it in one closes the account in all of them. */
const sessionChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('knote-session') : null;

function announceSignOut(keepUnsent: boolean): void {
  sessionChannel?.postMessage({ signedOut: true, keepUnsent });
}
function onSignedOutElsewhere(callback: (keepUnsent: boolean) => void): void {
  if (!sessionChannel) return;
  sessionChannel.onmessage = ({ data }: MessageEvent<{ signedOut?: unknown; keepUnsent?: unknown } | null>) => {
    if (data?.signedOut !== true || !profile.value) return;
    chooseAccount = true;
    profile.value = null;
    status.value = configured.value ? 'signed-out' : 'unconfigured';
    callback(data.keepUnsent !== false);
  };
}

export function useKarmancosAuth() {
  return {
    configured: readonly(configured),
    status: readonly(status),
    isBusy: readonly(isBusy),
    profile: readonly(profile),
    errorMessage: readonly(errorMessage),
    errorCode: readonly(errorCode),
    initialize,
    signIn,
    signOut,
    announceSignOut,
    onSignedOutElsewhere,
    manageUrl: MANAGE_URL,
  };
}
