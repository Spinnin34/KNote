<script setup lang="ts">
import { AtSign, Check, LogOut, Plus, UserMinus, X } from '@lucide/vue';
import { computed, nextTick, ref, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import PersonAvatar from './PersonAvatar.vue';
import type { LiveMember, LivePerson } from '@/domain/live/protocol';
import { personColor } from '@/domain/live/shared-pages';
import type { WorkspacePage } from '@/domain/workspace/types';
import { inviteToPage, removeFromPage } from '@/lib/live-api';

const props = defineProps<{
  page: WorkspacePage;
  members: LiveMember[];
  me: LivePerson | null;
  present: ReadonlySet<string>;
  guest: boolean;
  canInvite: boolean;
  /** People from other shared pages, to invite again without typing. */
  contacts?: LivePerson[];
}>();
const emit = defineEmits<{ changed: []; leave: [] }>();

const username = ref('');
const error = ref('');
const sent = ref('');
/** The usernames on their way, to show progress on the right control. */
const inviting = ref<string[]>([]);
const removing = ref('');
const confirming = ref('');
const list = ref<HTMLElement | null>(null);

const everyone = computed(() => props.members.map((person) => person.id));
const people = computed<LiveMember[]>(() => props.members.length || !props.me ? props.members
  : [{ ...props.me, role: 'owner', status: 'accepted' } as LiveMember]);
const rank = (person: LiveMember) => person.role === 'owner' ? 0 : isHere(person) ? 1 : 2;
const accepted = computed(() => people.value.filter((person) => person.status === 'accepted').sort((left, right) => rank(left) - rank(right)));
const pending = computed(() => people.value.filter((person) => person.status === 'pending'));
const groups = computed(() => [
  { id: 'accepted', label: 'Con acceso', people: accepted.value },
  { id: 'pending', label: 'Pendientes de aceptar', people: pending.value },
].filter((group) => group.people.length));
const suggestions = computed(() => (props.contacts ?? []).filter((person) => person.username && !everyone.value.includes(person.id)).slice(0, 4));
const names = computed(() => [...new Set(username.value.split(/[\s,;]+/).map((name) => name.replace(/^@+/, '')).filter(Boolean))]);
const help = computed(() => {
  if (!props.canInvite) return 'Podrás invitar en cuanto la página termine de guardarse.';
  return props.page.type === 'folder' ? 'Podrán editar la carpeta y todas las páginas que contiene.' : 'Podrán editar la página en cuanto acepten.';
});

watch(() => props.page.id, () => { username.value = ''; error.value = ''; sent.value = ''; confirming.value = ''; });
watch(username, (value) => { if (value) { error.value = ''; sent.value = ''; } });

const isMe = (person: LivePerson) => person.id === props.me?.id;
const isHere = (person: LivePerson) => isMe(person) || props.present.has(person.id);
const isLeaving = (person: LiveMember) => props.guest && isMe(person);
const canRemove = (person: LiveMember) => person.role !== 'owner' && !person.inherited && (!props.guest || isMe(person));

async function invite(wanted: string[]): Promise<void> {
  if (!wanted.length || inviting.value.length || !props.canInvite) return;
  const page = props.page.id;
  const typed = wanted === names.value;
  const reached: string[] = [];
  const failed: string[] = [];
  let problem = '';
  inviting.value = wanted;
  error.value = '';
  sent.value = '';
  for (const name of wanted) {
    try { reached.push((await inviteToPage(page, name)).name); }
    catch (cause) { failed.push(name); problem ||= cause instanceof Error ? cause.message : 'No se pudo enviar la invitación.'; }
  }
  inviting.value = [];
  if (reached.length) emit('changed');
  if (page !== props.page.id) return;
  // Only the names that did not work stay, ready to be corrected.
  if (typed) username.value = failed.map((name) => '@' + name).join(' ');
  await nextTick();
  error.value = problem;
  if (reached.length) sent.value = `Invitación enviada a ${new Intl.ListFormat('es').format(reached)}.`;
}
async function ask(person: LiveMember): Promise<void> {
  confirming.value = person.id;
  error.value = '';
  await nextTick();
  list.value?.querySelector<HTMLElement>('.knote-access-confirm [data-balsa="button"]')?.focus();
}
async function remove(person: LiveMember): Promise<void> {
  if (isLeaving(person)) { confirming.value = ''; emit('leave'); return; }
  removing.value = person.id;
  error.value = '';
  sent.value = '';
  try {
    await removeFromPage(props.page.id, person.id);
    confirming.value = '';
    emit('changed');
  } catch (cause) { error.value = cause instanceof Error ? cause.message : 'No se pudo quitar el acceso.'; }
  finally { removing.value = ''; }
}
function describe(person: LiveMember): string {
  if (person.role === 'owner') return isMe(person) ? 'Tu página' : 'Creó la página';
  return person.inherited ? 'Por la carpeta' : '';
}
function actionLabel(person: LiveMember): string {
  if (isLeaving(person)) return 'Salir de esta página';
  return (person.status === 'pending' ? 'Cancelar la invitación de ' : 'Quitar el acceso a ') + person.name;
}
function question(person: LiveMember): string {
  if (isLeaving(person)) return '¿Dejar de colaborar en esta página?';
  return person.status === 'pending' ? `¿Cancelar la invitación de ${person.name}?` : `¿Quitar el acceso a ${person.name}?`;
}
</script>

<template>
  <section class="knote-access" aria-label="Personas">
    <form v-if="!guest" class="knote-access-invite" @submit.prevent="invite(names)">
      <div class="knote-access-field" :data-error="Boolean(error) || undefined" :data-disabled="!canInvite || undefined">
        <Icon :icon="AtSign" size="sm" aria-hidden="true" />
        <Input id="page-access-username" v-model="username" label="Nombre de usuario" placeholder="Nombre de usuario" size="md" variant="surface"
          maxlength="400" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="send" aria-describedby="page-access-help" :disabled="!canInvite || Boolean(inviting.length)" />
        <Button type="submit" variant="solid" color="primary" size="sm" :loading="Boolean(inviting.length)" :disabled="!canInvite || !names.length || Boolean(inviting.length)">{{ names.length > 1 ? `Invitar a ${names.length}` : 'Invitar' }}</Button>
      </div>
      <p id="page-access-help" class="knote-access-help" :data-tone="error ? 'error' : sent ? 'sent' : undefined" aria-live="polite">
        <Icon v-if="sent && !error" :icon="Check" size="xs" />{{ error || sent || help }}
      </p>
      <div v-if="suggestions.length && canInvite" class="knote-access-suggestions" role="group" aria-label="Personas con las que ya compartes">
        <button v-for="person in suggestions" :key="person.id" type="button" :disabled="Boolean(inviting.length)" :aria-label="'Invitar a ' + person.name" :title="'@' + person.username" @click="invite([person.username!])">
          <PersonAvatar :person="person" :color="personColor(person.id)" /><span>{{ person.name }}</span><Icon :icon="Plus" size="xs" />
        </button>
      </div>
    </form>

    <div ref="list" class="knote-access-groups">
      <section v-for="group in groups" :key="group.id" :aria-label="group.label">
        <h4>{{ group.label }}<span>{{ group.people.length }}</span></h4>
        <TransitionGroup tag="ul" name="knote-access" class="knote-access-list">
          <li v-for="person in group.people" :key="person.id" :data-pending="person.status === 'pending' || undefined" :data-confirming="confirming === person.id || undefined">
            <PersonAvatar :person="person" :color="personColor(person.id, everyone)" :here="isHere(person)" />
            <div v-if="confirming === person.id" class="knote-access-confirm" role="group" :aria-label="question(person)" @keydown.esc.stop="confirming = ''">
              <p>{{ question(person) }}</p>
              <Button variant="soft" color="neutral" size="sm" :disabled="removing === person.id" @click="confirming = ''">No</Button>
              <Button variant="solid" color="destructive" size="sm" :loading="removing === person.id" :disabled="removing === person.id" @click="remove(person)">{{ isLeaving(person) ? 'Salir' : person.status === 'pending' ? 'Cancelarla' : 'Quitar' }}</Button>
            </div>
            <template v-else>
              <div class="knote-access-person">
                <strong><span>{{ person.name }}</span><em v-if="isMe(person)">Tú</em></strong>
                <small>@{{ person.username }}<template v-if="!isMe(person) && present.has(person.id)"> · <b>aquí ahora</b></template></small>
              </div>
              <span v-if="describe(person)" class="knote-access-role">{{ describe(person) }}</span>
              <button v-if="canRemove(person)" type="button" class="knote-access-action" :data-labelled="isLeaving(person) || undefined" :aria-label="actionLabel(person)" :title="actionLabel(person)" @click="ask(person)">
                <Icon :icon="isLeaving(person) ? LogOut : person.status === 'pending' ? X : UserMinus" size="sm" /><template v-if="isLeaving(person)">Salir</template>
              </button>
            </template>
          </li>
        </TransitionGroup>
      </section>
    </div>
  </section>
</template>
