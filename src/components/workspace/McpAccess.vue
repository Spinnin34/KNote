<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import Select from '@/components/ui/Select.vue';
import SegmentedChoice from '@/components/workspace/SegmentedChoice.vue';

type Level = 'read' | 'edit' | 'full';
const levels: { id: Level; label: string; hint: string }[] = [
  { id: 'read', label: 'Leer', hint: 'Busca y lee todas tus páginas y las que comparten contigo. No cambia nada.' },
  { id: 'edit', label: 'Editar', hint: 'Además crea, edita, mueve y elimina páginas, tareas, tablas, pizarras e imágenes. Cada cambio se puede deshacer durante 30 días.' },
  { id: 'full', label: 'Control total', hint: 'Además publica páginas con un enlace, invita a personas y gestiona quién tiene acceso.' },
];
const options = ['Claude Code', 'Codex', 'Cursor', 'VS Code', 'Otro cliente'].map(value => ({ value, label: value }));
const client = ref('Claude Code');
const level = ref<Level>('edit');
const busy = ref(false);
const expires = ref(0);
const granted = ref('');
const token = ref('');
const message = ref('');
const endpoint = location.origin + '/api/mcp';

const hint = computed(() => levels.find(item => item.id === level.value)!.hint);
const grantedLabel = computed(() => levels.find(item => item.id === granted.value)?.label ?? 'Leer y crear notas');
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
  void access('status');
}, { immediate: true });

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
    <p>Conecta una IA para que trabaje en tu KNote. Verás sus cambios al momento.</p>
    <Select id="mcp-client" v-model="client" label="Cliente" :options="options" :disabled="busy" size="sm" />
    <template v-if="token">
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
    <div>
      <Button v-if="!token" size="sm" :color="expires ? 'neutral' : undefined" :variant="expires ? 'soft' : undefined" :disabled="busy" @click="access('issue')">{{ expires ? 'Crear clave nueva' : 'Autorizar ' + client }}</Button>
      <Button v-if="expires" size="sm" color="destructive" variant="soft" :disabled="busy" @click="access('revoke')">Revocar acceso</Button>
    </div>
    <p v-if="!token">{{ expires ? 'Una clave nueva sustituye a la anterior.' : 'La clave dura 30 días y puedes revocarla cuando quieras. Cualquiera que la tenga podrá usarla.' }}</p>
    <code>{{ endpoint }}</code>
    <p role="status">{{ message }}</p>
  </section>
</template>

<style scoped>
.mcp { display: grid; gap: .65rem; padding-top: 1rem; border-top: 1px solid var(--balsa-role-border); font-size: .88rem; }
.mcp p, .mcp code { color: var(--balsa-role-secondary); font-size: .8rem; overflow-wrap: anywhere; }
.mcp > div:not([role]) { display: flex; flex-wrap: wrap; gap: .5rem; }
.mcp :deep(label[for="mcp-client"]) { align-self: center; }
</style>
