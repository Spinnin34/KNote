<script setup lang="ts">
import { ref, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import Select from '@/components/ui/Select.vue';
import Checkbox from '@/components/ui/Checkbox.vue';

const options = ['Codex', 'Claude Code'].map(value => ({ value, label: value }));
const client = ref('Codex');
const write = ref(false);
const busy = ref(false);
const expires = ref(0);
const writable = ref(false);
const token = ref('');
const message = ref('');
const endpoint = location.origin + '/api/mcp';

async function access(action: 'status' | 'issue' | 'revoke') {
  busy.value = true;
  token.value = '';
  message.value = '';
  try {
    const response = await fetch('/api/mcp/access', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client: client.value, action, write: write.value }),
    });
    if (!response.ok) throw Error();
    const data = await response.json();
    expires.value = data.expires || 0;
    writable.value = Boolean(data.write);
    token.value = data.token || '';
    if (action === 'revoke') message.value = 'Acceso revocado.';
  } catch {
    message.value = 'No se pudo consultar el acceso. Comprueba tu conexión y tu sesión.';
  } finally { busy.value = false; }
}
watch(client, () => {
  expires.value = 0;
  write.value = false;
  void access('status');
}, { immediate: true });

async function copy() {
  try {
    await navigator.clipboard.writeText(token.value);
    token.value = '';
    message.value = 'Clave copiada. Guárdala en un gestor de secretos.';
  } catch { message.value = 'El navegador bloqueó el portapapeles. Permite copiar y vuelve a intentarlo.'; }
}
</script>

<template>
  <section class="mcp" aria-label="Acceso MCP">
    <strong>Conexiones MCP</strong>
    <Select id="mcp-client" v-model="client" label="Cliente" :options="options" :disabled="busy" detached size="sm" />
    <code>{{ endpoint }}</code>
    <p v-if="expires">{{ writable ? 'Lectura y creación' : 'Solo lectura' }} hasta el {{ new Date(expires).toLocaleDateString('es') }}.</p>
    <template v-else>
      <p>La clave permite leer todas tus páginas sincronizadas durante 30 días. Cualquiera que la tenga podrá usarlas.</p>
      <Checkbox id="mcp-write" v-model="write" label="Permitir también crear notas privadas" size="sm" />
    </template>
    <div>
      <Button v-if="!expires" size="sm" :disabled="busy" @click="access('issue')">Autorizar {{ client }}</Button>
      <Button v-if="token" size="sm" @click="copy">Copiar clave una vez</Button>
      <Button v-if="expires" size="sm" color="destructive" variant="soft" :disabled="busy" @click="access('revoke')">Revocar acceso</Button>
    </div>
    <p v-if="token">Copia la clave antes de cerrar o cambiar de cliente. Usa autenticación Bearer.</p>
    <p role="status">{{ message }}</p>
  </section>
</template>

<style scoped>
.mcp { display: grid; gap: .65rem; padding-top: 1rem; border-top: 1px solid var(--balsa-role-border); font-size: .88rem; }
.mcp p, .mcp code { color: var(--balsa-role-secondary); font-size: .8rem; overflow-wrap: anywhere; }
.mcp > div:last-of-type { display: flex; flex-wrap: wrap; gap: .5rem; }
</style>
