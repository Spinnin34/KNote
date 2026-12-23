<script setup lang="ts">
import { LogOut, UserPlus, X } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import PersonAvatar from './PersonAvatar.vue';
import type { LiveMember, LivePerson } from '@/domain/live/protocol';
import { personColor } from '@/domain/live/shared-pages';
import type { WorkspacePage } from '@/domain/workspace/types';
import { inviteToPage, removeFromPage } from '@/lib/live-api';

const props = defineProps<{ page: WorkspacePage; members: LiveMember[]; me: LivePerson | null; present: ReadonlySet<string>; guest: boolean; canInvite: boolean }>();
const emit = defineEmits<{ changed: []; leave: []; notify: [title: string, description: string, color?: 'success' | 'info' | 'warning'] }>();

const username = ref('');
const error = ref('');
const inviting = ref(false);
const removing = ref('');
const confirming = ref('');
const everyone = computed(() => props.members.map((person) => person.id));
const people = computed<LiveMember[]>(() => props.members.length || !props.me ? props.members
  : [{ ...props.me, role: 'owner', status: 'accepted' } as LiveMember]);
watch(() => props.page.id, () => { username.value = ''; error.value = ''; confirming.value = ''; });
watch(username, () => { error.value = ''; });

async function invite(): Promise<void> {
  const name = username.value.trim().replace(/^@/, '');
  if (!name || inviting.value) return;
  const page = props.page;
  inviting.value = true;
  error.value = '';
  try {
    const person = await inviteToPage(page.id, name);
    username.value = '';
    emit('notify', 'Invitación enviada', `${person.name} podrá editar «${page.title || 'Sin título'}» en cuanto acepte.`);
    emit('changed');
  } catch (cause) { error.value = cause instanceof Error ? cause.message : 'No se pudo enviar la invitación.'; }
  finally { inviting.value = false; }
}
async function remove(person: LiveMember): Promise<void> {
  if (confirming.value !== person.id) { confirming.value = person.id; return; }
  removing.value = person.id;
  error.value = '';
  try {
    await removeFromPage(props.page.id, person.id);
    confirming.value = '';
    emit('changed');
  } catch (cause) { error.value = cause instanceof Error ? cause.message : 'No se pudo quitar el acceso.'; }
  finally { removing.value = ''; }
}
function describe(person: LiveMember): string {
  if (person.role === 'owner') return 'Propietario';
  if (person.status === 'pending') return 'Invitación pendiente';
  if (person.inherited) return 'Acceso por la carpeta';
  return props.present.has(person.id) ? 'Editando ahora' : 'Puede editar';
}
</script>

<template>
  <section class="knote-access" aria-labelledby="page-access-title">
    <header>
      <h3 id="page-access-title">Editar juntos</h3>
      <p>{{ guest ? 'Los cambios de cada persona aparecen al momento.' : page.type === 'folder'
        ? 'Quien aceptes aquí podrá editar la carpeta y todas las páginas que contiene.' : 'Invita por nombre de usuario. Los cambios de cada persona aparecen al momento.' }}</p>
    </header>
    <form v-if="!guest" class="knote-access-invite" @submit.prevent="invite">
      <Input id="page-access-username" v-model="username" label="Nombre de usuario" placeholder="@usuario" size="md" variant="surface"
        maxlength="80" autocomplete="off" autocapitalize="none" spellcheck="false" :disabled="!canInvite || inviting" />
      <Button type="submit" variant="solid" color="primary" size="md" :prefix-icon="UserPlus" :loading="inviting" :disabled="!canInvite || !username.trim() || inviting">Invitar</Button>
    </form>
    <p v-if="error" class="knote-cloud-inline-error" role="alert">{{ error }}</p>
    <TransitionGroup tag="ul" name="knote-access" class="knote-access-list">
      <li v-for="person in people" :key="person.id" :data-pending="person.status === 'pending' || undefined">
        <PersonAvatar :person="person" size="md" :color="personColor(person.id, everyone)" :here="person.id === me?.id || present.has(person.id)" />
        <div><strong>{{ person.name }}<span v-if="person.id === me?.id"> (tú)</span></strong><small>@{{ person.username }}</small></div>
        <span class="knote-access-role">{{ describe(person) }}</span>
        <Button v-if="guest && person.id === me?.id && !person.inherited" variant="soft" color="neutral" size="sm" :prefix-icon="LogOut" @click="emit('leave')">Salir</Button>
        <Button v-else-if="!guest && person.role !== 'owner' && !person.inherited" variant="soft" :color="confirming === person.id ? 'destructive' : 'neutral'" size="sm"
          :prefix-icon="confirming === person.id ? undefined : X" :loading="removing === person.id"
          :aria-label="(person.status === 'pending' ? 'Cancelar la invitación de ' : 'Quitar el acceso a ') + person.name" @click="remove(person)" @blur="confirming = ''">{{ confirming === person.id ? (person.status === 'pending' ? 'Cancelar' : 'Quitar') : '' }}</Button>
      </li>
    </TransitionGroup>
  </section>
</template>
