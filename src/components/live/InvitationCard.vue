<script setup lang="ts">
import { Check, X } from '@lucide/vue';
import type { LucideIcon } from '@lucide/vue';
import { ref } from 'vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import PersonAvatar from './PersonAvatar.vue';
import type { LiveInvitation } from '@/domain/live/protocol';
import { personColor } from '@/domain/live/shared-pages';

const props = defineProps<{ invitation: LiveInvitation; icon: LucideIcon; typeLabel: string; waiting: number; answer: (invitation: LiveInvitation, accept: boolean) => Promise<void> }>();
const emit = defineEmits<{ later: [] }>();
const busy = ref<'accept' | 'decline' | null>(null);
async function reply(accept: boolean): Promise<void> {
  if (busy.value) return;
  busy.value = accept ? 'accept' : 'decline';
  try { await props.answer(props.invitation, accept); }
  finally { busy.value = null; }
}
</script>

<template>
  <section class="knote-invitation" role="region" aria-label="Invitación para editar una página" aria-live="polite">
    <PersonAvatar :person="invitation.from" :color="personColor(invitation.from.id)" size="md" />
    <div class="knote-invitation-copy">
      <p><strong>{{ invitation.from.name }}</strong> te invita a editar</p>
      <span class="knote-invitation-page"><Icon :icon="icon" size="sm" /><span>{{ invitation.title || 'Sin título' }}</span><small>{{ typeLabel }}</small></span>
    </div>
    <Button class="knote-invitation-later" variant="soft" color="neutral" size="sm" :prefix-icon="X" aria-label="Decidir más tarde" title="Decidir más tarde" @click="emit('later')" />
    <div class="knote-invitation-actions">
      <small v-if="waiting > 1">1 de {{ waiting }}</small>
      <Button variant="soft" color="neutral" size="sm" :loading="busy === 'decline'" :disabled="Boolean(busy)" @click="reply(false)">Rechazar</Button>
      <Button variant="solid" color="primary" size="sm" :prefix-icon="Check" :loading="busy === 'accept'" :disabled="Boolean(busy)" @click="reply(true)">Aceptar</Button>
    </div>
  </section>
</template>
