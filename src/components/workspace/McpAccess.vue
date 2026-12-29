<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import Select from '@/components/ui/Select.vue';
import AgentLogo from '@/components/agents/AgentLogo.vue';
import SegmentedChoice from '@/components/workspace/SegmentedChoice.vue';
import { agentBrand } from '@/domain/live/agents';
import { mcpLevels, type McpLevel } from '@/domain/live/mcp-access';

const levels = mcpLevels;
/** These sign in by themselves: they only need the address. */
const signsIn: Record<string, string> = {
  ChatGPT: 'En ChatGPT, abre Plugins, pulsa + y elige «Add custom MCP server». Pega la dirección, deja OAuth como autenticación y crea el plugin. Al conectarlo volverás aquí para elegir qué puede hacer.',
  Claude: 'En Claude, abre Ajustes → Conectores y añade un conector personalizado con esta dirección. Al conectarlo volverás aquí para elegir qué puede hacer.',
};
const options = ['ChatGPT', 'Claude', 'Claude Code', 'Codex', 'Cursor', 'VS Code', 'Otro cliente'].map(value => ({ value, label: value }));
const client = ref('ChatGPT');
const level = ref<McpLevel>('edit');
const apps = ref<ConnectedApp[]>([]);
const busy = ref(false);
const expires = ref(0);
const granted = ref('');
const token = ref('');
const message = ref('');
const endpoint = location.origin + '/api/mcp';

const hint = computed(() => levels.find(item => item.id === level.value)!.hint);
const grantedLabel = computed(() => levels.find(item => item.id === granted.value)?.label ?? 'Leer y crear notas');
interface ConnectedApp { id: string; name: string; place: string; access: McpLevel; createdAt: number; usedAt: number }
const day = (time: number) => new Date(time).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
/** Applications connected by signing in. With an id, disconnects that one. */
async function loadApps(remove?: ConnectedApp) {
  busy.value = Boolean(remove);
  try {
    const response = await fetch('/api/oauth/apps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(remove ? { remove: remove.id } : {}) });
    if (!response.ok) throw Error();
    apps.value = (await response.json()).apps;
    if (remove) message.value = remove.name + ' ya no tiene acceso.';
  } catch {
    message.value = 'No se pudieron consultar las aplicaciones conectadas. Comprueba tu conexión y tu sesión.';
  } finally { busy.value = false; }
}
/** What each client needs to connect, key included. */
const setup = computed(() => {
  const authorization = 'Bearer ' + token.value;
  const json = (value: unknown) => JSON.stringify(value, null, 2);
  switch (client.value) {
    case 'Claude Code': return { label: 'Copiar comando', where: 'Pega el comando en una terminal y abre Claude Code. Si ya tenías KNote conectado, ejecuta antes «claude mcp remove knote».', text: `claude mcp add --transport http --scope user knote ${endpoint} --header "Authorization: ${authorization}"` };
    case 'Codex': return { label: 'Copiar configuración', where: 'Añade la configuración a ~/.codex/config.toml.', text: `[mcp_servers.knote]\nurl = "${endpoint}"\nhttp_headers = { Authorization = "${authorization}" }\n` };
    case 'VS Code': return { label: 'Copiar configuración', where: 'Añade la configuración al archivo mcp.json de tu usuario.', text: json({ servers: { knote: { type: 'http', url: endpoint, headers: { Authorization: authorization } } } }) };
    case 'Cursor': return { label: 'Copiar configuración', where: 'Añade la configuración a ~/.cursor/mcp.json.', text: json({ mcpServers: { knote: { url: endpoint, headers: { Authorization: authorization } } } }) };
    default: return { label: 'Copiar configuración', where: 'La configuración sirve para clientes MCP con HTTP y cabeceras propias.', text: json({ mcpServers: { knote: { type: 'http', url: endpoint, headers: { Authorization: authorization } } } }) };
  }
});

async function access(action: 'status' | 'issue' | 'revoke') {
  busy.value = true;
  token.value = '';
  message.value = '';
  try {
    const response = await fetch('/api/mcp/access', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client: client.value, action, ...(action === 'issue' ? { access: level.value } : {}) }),
    });
    if (!response.ok) throw Error();
    const data = await response.json();
    expires.value = data.expires || 0;
    granted.value = data.access || '';
    token.value = data.token || '';
    if (action === 'revoke') message.value = 'Acceso revocado.';
  } catch {
    message.value = 'No se pudo consultar el acceso. Comprueba tu conexión y tu sesión.';
  } finally { busy.value = false; }
}
watch(client, () => {
  expires.value = 0;
  token.value = '';
  message.value = '';
  if (!signsIn[client.value]) void access('status');
});
onMounted(() => loadApps());
// The connection is made in another window.
const refresh = () => { if (!document.hidden) void loadApps(); };
document.addEventListener('visibilitychange', refresh);
onBeforeUnmount(() => document.removeEventListener('visibilitychange', refresh));

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    message.value = done;
  } catch { message.value = 'El navegador bloqueó el portapapeles. Permite copiar y vuelve a intentarlo.'; }
}
</script>

<template>
  <section class="mcp" aria-label="Acceso MCP">
    <strong>Conexiones MCP</strong>
    <p>Conecta una IA para que trabaje en tu KNote. Verás cada paso que da y sus cambios al momento.</p>
    <div class="mcp-client"><AgentLogo :brand="agentBrand(client)" size="md" /><Select id="mcp-client" v-model="client" label="Cliente" :options="options" :disabled="busy" size="sm" /></div>
    <template v-if="signsIn[client]">
      <p>{{ signsIn[client] }}</p>
      <div><Button size="sm" @click="copy(endpoint, 'Dirección copiada.')">Copiar dirección</Button></div>
    </template>
    <template v-else-if="token">
      <p>La clave está lista y solo se muestra ahora. {{ setup.where }}</p>
      <div>
        <Button size="sm" @click="copy(setup.text, 'Copiado. Contiene tu clave: no lo compartas.')">{{ setup.label }}</Button>
        <Button size="sm" color="neutral" variant="soft" @click="copy(token, 'Clave copiada. Guárdala en un gestor de secretos.')">Copiar solo la clave</Button>
      </div>
    </template>
    <template v-else>
      <p v-if="expires">
        Conectado con permiso «{{ grantedLabel }}» hasta el {{ new Date(expires).toLocaleDateString('es') }}.
        {{ granted === 'create' ? 'Es una clave antigua: crea otra para usar todas las herramientas.' : '' }}
      </p>
      <SegmentedChoice label="Permiso" :options="levels" :value="level" @change="level = $event" />
      <p>{{ hint }}</p>
    </template>
    <div v-if="!signsIn[client]">
      <Button v-if="!token" size="sm" :color="expires ? 'neutral' : undefined" :variant="expires ? 'soft' : undefined" :disabled="busy" @click="access('issue')">{{ expires ? 'Crear clave nueva' : 'Autorizar ' + client }}</Button>
      <Button v-if="expires" size="sm" color="destructive" variant="soft" :disabled="busy" @click="access('revoke')">Revocar acceso</Button>
    </div>
    <p v-if="!token && !signsIn[client]">{{ expires ? 'Una clave nueva sustituye a la anterior.' : 'La clave dura 30 días y puedes revocarla cuando quieras. Cualquiera que la tenga podrá usarla.' }}</p>
    <code>{{ endpoint }}</code>
    <template v-if="apps.length">
      <strong>Aplicaciones conectadas</strong>
      <ul>
        <li v-for="app in apps" :key="app.id">
          <AgentLogo :brand="agentBrand(app.name)" size="md" />
          <span>{{ app.name }}<small>{{ levels.find(item => item.id === app.access)?.label }} · {{ app.place }} · desde el {{ day(app.createdAt) }}</small></span>
          <Button size="sm" color="destructive" variant="soft" :disabled="busy" :aria-label="'Desconectar ' + app.name" @click="loadApps(app)">Desconectar</Button>
        </li>
      </ul>
    </template>
    <p role="status">{{ message }}</p>
  </section>
</template>

<style scoped>
.mcp { display: grid; gap: .65rem; padding-top: 1rem; border-top: 1px solid var(--balsa-role-border); font-size: .88rem; }
.mcp p, .mcp code { color: var(--balsa-role-secondary); font-size: .8rem; overflow-wrap: anywhere; }
.mcp > div:not([role]) { display: flex; flex-wrap: wrap; gap: .5rem; }
.mcp ul { display: grid; gap: .5rem; margin: 0; padding: 0; list-style: none; }
.mcp li { display: flex; align-items: center; justify-content: space-between; gap: .75rem; }
.mcp > .mcp-client { flex-wrap: nowrap; align-items: end; }
.mcp-client > :last-child { min-width: 0; flex: 1; }
.mcp li > span:not(.knote-agent-logo) { display: grid; min-width: 0; flex: 1; overflow-wrap: anywhere; }
.mcp li small { color: var(--balsa-role-secondary); font-size: .76rem; }
.mcp :deep(label[for="mcp-client"]) { align-self: center; }
</style>
