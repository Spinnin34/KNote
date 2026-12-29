<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { Check, ChevronDown, ChevronUp, Eye, TriangleAlert, X } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Icon from '@/components/ui/Icon.vue';
import Spinner from '@/components/ui/Spinner.vue';
import type { Agent, AgentStep } from '@/composables/useAgentActivity';
import { agentReads, agentWords } from '@/domain/live/agents';
import AgentLogo from './AgentLogo.vue';
import { AGENT_COLORS } from './agent-logos';

const props = defineProps<{ agents: readonly Agent[]; titleOf: (id: string) => string | null; current: string }>();
const emit = defineEmits<{ go: [pageId: string]; dismiss: [agentId: string] }>();
/** The list is open: nothing should disappear meanwhile. */
const open = defineModel<boolean>('open', { default: false });
const follow = defineModel<boolean>('follow', { default: false });

const chosen = ref('');
const agent = computed(() => props.agents.find((item) => item.id === chosen.value) ?? [...props.agents].sort((left, right) => right.lastAt - left.lastAt)[0]);
const place = (step: AgentStep) => step.pages.map(props.titleOf).find((title) => title !== null) ?? null;
const words = (step: AgentStep) => agentWords(step, place(step));
const latest = computed(() => agent.value?.steps.at(-1));
const headline = computed(() => {
  const item = agent.value;
  if (!item || !latest.value) return '';
  if (item.phase === 'thinking') return 'Preparando el siguiente paso';
  if (item.phase === 'done') return item.changes ? `Ha terminado · ${item.changes} ${item.changes === 1 ? 'cambio' : 'cambios'}` : 'Ha terminado';
  return words(latest.value);
});
const target = computed(() => [...agent.value?.steps ?? []].reverse().find((step) => !agentReads(step.tool) && step.state !== 'failed' && step.pages.some((id) => props.titleOf(id) !== null))?.pages.find((id) => props.titleOf(id) !== null));
const status = computed(() => agent.value ? `${agent.value.name} ${agent.value.phase === 'done' ? 'ha terminado' : 'está trabajando en tu KNote'}` : '');

const list = ref<HTMLElement | null>(null);
watch([() => agent.value?.steps.length, open], async () => { await nextTick(); if (list.value) list.value.scrollTop = list.value.scrollHeight; });
watch(() => props.agents.length, (length) => { if (!length) open.value = false; });
</script>

<template>
  <Transition name="knote-agent-dock">
    <section v-if="agent" class="knote-agent-dock" :data-phase="agent.phase" :data-open="open || undefined" :style="{ '--agent': AGENT_COLORS[agent.brand] }" aria-label="Actividad de la IA" @keydown.esc.stop="open = false">
      <span class="sr-only" role="status">{{ status }}</span>
      <Transition name="knote-agent-fold"><div v-if="open" id="agent-steps" class="knote-agent-fold"><div class="knote-agent-panel">
        <div v-if="agents.length > 1" class="knote-agent-others" role="group" aria-label="IA conectadas">
          <button v-for="item in agents" :key="item.id" type="button" :aria-pressed="item.id === agent.id" @click="chosen = item.id"><AgentLogo :brand="item.brand" size="xs" :busy="item.phase === 'working'" />{{ item.name }}</button>
        </div>
        <ol ref="list" tabindex="0" aria-label="Pasos">
          <li v-for="step in agent.steps" :key="step.id" :data-state="step.state">
            <span class="knote-agent-step-mark"><Spinner v-if="step.state === 'start'" size="sm" label="En curso" /><Icon v-else :icon="step.state === 'failed' ? TriangleAlert : agentReads(step.tool) ? Eye : Check" size="xs" /></span>
            <button v-if="step.pages.some((id) => titleOf(id) !== null)" type="button" @click="emit('go', step.pages.find((id) => titleOf(id) !== null)!)">{{ words(step) }}</button>
            <span v-else>{{ words(step) }}</span>
            <time :datetime="new Date(step.at).toISOString()">{{ new Date(step.at).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) }}</time>
          </li>
        </ol>
        <footer><Checkbox id="agent-follow" v-model="follow" label="Seguir su trabajo de página en página" size="sm" /></footer>
      </div></div></Transition>
      <div class="knote-agent-bar">
        <span class="knote-agent-mark"><AgentLogo :brand="agent.brand" size="md" :busy="agent.phase === 'working'" /><i v-if="agent.phase === 'done'" aria-hidden="true"><Icon :icon="Check" size="xs" /></i></span>
        <button type="button" class="knote-agent-summary" :aria-expanded="open" aria-controls="agent-steps" :title="open ? 'Ocultar los pasos' : 'Ver los pasos'" @click="open = !open">
          <strong>{{ agent.name }}<em v-if="agents.length > 1">+{{ agents.length - 1 }}</em></strong>
          <span :key="headline" :data-live="agent.phase !== 'done' || undefined"><span>{{ headline }}</span></span>
        </button>
        <Button v-if="target && target !== current" variant="soft" color="neutral" size="sm" class="knote-agent-go" @click="emit('go', target)">Ver</Button>
        <Button variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="open ? ChevronDown : ChevronUp" :aria-label="open ? 'Ocultar los pasos' : 'Ver los pasos'" @click="open = !open" />
        <Button v-if="agent.phase === 'done'" variant="soft" color="neutral" size="sm" class="knote-quiet-button" :prefix-icon="X" aria-label="Cerrar" @click="emit('dismiss', agent.id)" />
      </div>
    </section>
  </Transition>
</template>
