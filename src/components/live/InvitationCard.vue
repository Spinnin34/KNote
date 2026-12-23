<script setup lang="ts">
import { X } from '@lucide/vue';
import type { LucideIcon } from '@lucide/vue';
import { computed, ref } from 'vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import PersonAvatar from './PersonAvatar.vue';
import type { LiveInvitation } from '@/domain/live/protocol';
import { personColor } from '@/domain/live/shared-pages';

const props = defineProps<{ invitation: LiveInvitation; icon: LucideIcon; typeLabel: string; waiting: number; answer: (invitation: LiveInvitation, accept: boolean) => Promise<void> }>();
const emit = defineEmits<{ later: [] }>();
const busy = ref<'accept' | 'decline' | null>(null);
const title = computed(() => props.invitation.title || 'Sin título');
async function reply(accept: boolean): Promise<void> {
  if (busy.value) return;
  busy.value = accept ? 'accept' : 'decline';
  try { await props.answer(props.invitation, accept); }
  finally { busy.value = null; }
}
</script>

<template>
  <section class="knote-invitation" role="region" aria-label="Invitación para editar una página" aria-live="polite" :data-stack="waiting > 1 || undefined">
    <header>
      <PersonAvatar :person="invitation.from" :color="personColor(invitation.from.id)" />
      <div>
        <p><strong>{{ invitation.from.name }}</strong> te invita a editar</p>
        <small>@{{ invitation.from.username }}<template v-if="waiting > 1"> · quedan {{ waiting }} invitaciones</template></small>
      </div>
      <button type="button" class="knote-access-action" aria-label="Decidir más tarde" title="Decidir más tarde" @click="emit('later')"><Icon :icon="X" size="sm" /></button>
    </header>
    <div class="knote-invitation-page">
      <span><Icon :icon="icon" size="sm" /></span>
      <div><strong :title="title">{{ title }}</strong><small>{{ typeLabel }}</small></div>
    </div>
    <footer>
      <Button variant="soft" color="neutral" size="sm" :loading="busy === 'decline'" :disabled="Boolean(busy)" @click="reply(false)">Rechazar</Button>
      <Button variant="solid" color="primary" size="sm" :loading="busy === 'accept'" :disabled="Boolean(busy)" @click="reply(true)">Aceptar</Button>
    </footer>
  </section>
</template>
