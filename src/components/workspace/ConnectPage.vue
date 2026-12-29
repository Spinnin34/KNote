<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import KnoteMark from '@/components/KnoteMark.vue';
import Button from '@/components/ui/Button.vue';
import SegmentedChoice from '@/components/workspace/SegmentedChoice.vue';
import { mcpLevels, type McpLevel } from '@/domain/live/mcp-access';
import { setStartupSplash } from '@/lib/startup-splash';

/** Where an application sends people so that they let it into their KNote. */
interface ConnectRequest { app: { name: string; place: string }; access: McpLevel; account: { id: string; name: string; username: string | null } }
const state = ref<'loading' | 'signed-out' | 'asking' | 'leaving' | 'failed'>('loading');
const details = ref<ConnectRequest | null>(null);
const level = ref<McpLevel>('edit');
const busy = ref(false);
const failure = ref('');
const back = ref('');
const signInFailed = ref(false);
const hint = computed(() => mcpLevels.find((item) => item.id === level.value)!.hint);

/** The request as it arrived, without what the sign-in may have added to the address. */
function readQuery(): string {
  const parameters = new URLSearchParams(window.location.search);
  signInFailed.value = parameters.has('authError');
  parameters.delete('authError');
  return parameters.toString();
}
const query = readQuery();

async function send(path: string, body: Record<string, unknown>): Promise<{ status: number; data: Record<string, unknown> }> {
  const response = await fetch(path, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, ...body }) });
  return { status: response.status, data: await response.json() as Record<string, unknown> };
}
function fail(data?: Record<string, unknown>): void {
  failure.value = typeof data?.error === 'string' ? data.error : 'No se pudo hablar con KNote. Comprueba tu conexión.';
  back.value = typeof data?.back === 'string' ? data.back : '';
  state.value = 'failed';
}

async function load(): Promise<void> {
  state.value = 'loading';
  try {
    const { status, data } = await send('/api/oauth/request', {});
    if (status === 401) state.value = 'signed-out';
    else if (status !== 200) fail(data);
    else {
      details.value = data as unknown as ConnectRequest;
      level.value = details.value.access;
      state.value = 'asking';
    }
  } catch { fail(); }
  finally { setStartupSplash(false); }
}

function signIn(another = false): void {
  busy.value = true;
  const parameters = new URLSearchParams({ returnTo: `/conectar?${query}`, ...(another ? { prompt: 'select_account' } : {}) });
  window.location.assign(`/auth/login?${parameters}`);
}
async function decide(access: McpLevel | null): Promise<void> {
  busy.value = true;
  try {
    const { status, data } = await send('/api/oauth/decide', { access, account: details.value?.account.id });
    if (status === 401) state.value = 'signed-out';
    else if (status !== 200 || typeof data.redirect !== 'string') fail(data);
    else {
      state.value = 'leaving';
      window.location.assign(data.redirect);
    }
  } catch { fail(); }
  finally { busy.value = false; }
}

function goBack(): void { window.location.assign(back.value); }

onMounted(() => {
  document.title = 'Conectar una aplicación · KNote';
  void load();
});
// Coming back with the browser's button shows the page as it was left.
window.addEventListener('pageshow', (event) => { if (event.persisted) window.location.reload(); });
</script>

<template>
  <main class="connect">
    <div class="connect-card">
      <span class="connect-brand"><KnoteMark /><strong>KNote</strong></span>

      <p v-if="state === 'loading'" role="status">Comprobando la solicitud…</p>

      <template v-else-if="state === 'signed-out'">
        <h1>Conecta una aplicación a tu KNote</h1>
        <p>Inicia sesión para ver qué aplicación lo pide y decidir qué puede hacer.</p>
        <p v-if="signInFailed" class="connect-problem" role="alert">No se pudo iniciar sesión. Vuelve a intentarlo.</p>
        <Button :disabled="busy" @click="signIn()">Iniciar sesión con Karmancos ID</Button>
      </template>

      <template v-else-if="state === 'asking' && details">
        <h1>{{ details.app.name }} quiere conectarse a tu KNote</h1>
        <p>Al autorizar, volverás a <strong>{{ details.app.place }}</strong>. Continúa solo si has empezado tú la conexión allí.</p>
        <div class="connect-account">
          <span><strong>{{ details.account.name }}</strong><small v-if="details.account.username">@{{ details.account.username }}</small></span>
          <Button size="sm" color="neutral" variant="soft" :disabled="busy" @click="signIn(true)">Cambiar</Button>
        </div>
        <div class="connect-level">
          <SegmentedChoice label="Qué puede hacer" :options="mcpLevels" :value="level" @change="level = $event" />
          <p aria-live="polite">{{ hint }}</p>
        </div>
        <div class="connect-actions">
          <Button color="neutral" variant="soft" :disabled="busy" @click="decide(null)">Cancelar</Button>
          <Button :disabled="busy" @click="decide(level)">Autorizar</Button>
        </div>
        <p class="connect-note">Lo que lea la aplicación saldrá de KNote y se tratará según sus condiciones. Puedes desconectarla cuando quieras en Tu cuenta → Conexiones MCP.</p>
      </template>

      <template v-else-if="state === 'leaving'">
        <h1>Listo</h1>
        <p role="status">Volviendo a {{ details?.app.place }}… Ya puedes cerrar esta ventana si no se cierra sola.</p>
      </template>

      <template v-else>
        <h1>No se puede conectar</h1>
        <p role="alert">{{ failure }}</p>
        <div class="connect-actions">
          <Button color="neutral" variant="soft" @click="load">Reintentar</Button>
          <Button v-if="back" color="neutral" variant="soft" @click="goBack">Volver a la aplicación</Button>
        </div>
      </template>
    </div>
  </main>
</template>

<style scoped>
.connect { display: grid; min-height: 100dvh; padding: 1.25rem; place-items: center; background: var(--balsa-color-background); color: var(--balsa-color-foreground); }
.connect-card { display: grid; gap: 1.1rem; width: min(27rem, 100%); padding: 1.75rem; border: 1px solid var(--balsa-role-border); border-radius: 1.25rem; background: var(--balsa-color-surface); }
.connect-brand { display: flex; align-items: center; gap: .55rem; }
.connect-brand :deep(svg), .connect-brand :deep(img) { width: 1.6rem; height: 1.6rem; }
h1 { margin: 0; font-size: 1.4rem; font-weight: 650; line-height: 1.25; letter-spacing: -.02em; overflow-wrap: anywhere; }
p { margin: 0; color: var(--balsa-role-secondary); font-size: .92rem; line-height: 1.5; overflow-wrap: anywhere; }
p strong { color: var(--balsa-color-foreground); }
.connect-account { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: .7rem .85rem; border: 1px solid var(--balsa-role-border); border-radius: .8rem; }
.connect-account span { display: grid; min-width: 0; font-size: .92rem; overflow-wrap: anywhere; }
.connect-account small { color: var(--balsa-role-secondary); }
.connect-level { display: grid; gap: .6rem; }
.connect-level :deep(.knote-segmented) { width: 100%; }
/* The three texts take one to three lines: the buttons below stay in place. */
.connect-level p { min-height: 4.5em; }
.connect-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: .6rem; }
.connect-note { font-size: .8rem; }
.connect-problem { color: var(--balsa-color-destructive); }
</style>
