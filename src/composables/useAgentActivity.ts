import { computed, onBeforeUnmount, ref } from 'vue';
import { agentBrand, agentKnows, agentReads, type AgentBrand, type AgentEvent } from '@/domain/live/agents';

export interface AgentStep { id: string; tool: string; state: AgentEvent['state']; pages: string[]; amount?: number; at: number }
export type AgentPhase = 'working' | 'thinking' | 'done';
export interface Agent { id: string; name: string; brand: AgentBrand; phase: AgentPhase; steps: AgentStep[]; changes: number; failures: number; startedAt: number; lastAt: number }

/** Calls last an instant: they stay on screen long enough to be read. */
export const AGENT_LINGER = 1_800;
/** An assistant writes its next call in silence. After this long without one, it is taken to have finished. */
export const AGENT_SILENCE = 40_000;
const STUCK = 120_000;
const FAREWELL = 9_000;
const STEP_LIMIT = 60;

/** Follows the connected assistants through what the server says of each of their calls. */
export function useAgentActivity(options: { onWrite?: (step: AgentStep, agent: Agent) => void } = {}) {
  const agents = ref<Agent[]>([]);
  /** While the list of steps is open nothing disappears from under the reader. */
  const held = ref(false);
  let timer: number | undefined;

  function phaseOf(agent: Agent, now: number): AgentPhase {
    const quiet = now - agent.lastAt;
    if (agent.steps.some((step) => step.state === 'start')) return quiet > STUCK ? 'done' : 'working';
    return quiet < AGENT_LINGER ? 'working' : quiet < AGENT_SILENCE ? 'thinking' : 'done';
  }
  function tick(): void {
    const now = Date.now();
    for (const agent of agents.value) { const phase = phaseOf(agent, now); if (agent.phase !== phase) agent.phase = phase; }
    if (!held.value) {
      const kept = agents.value.filter((agent) => agent.phase !== 'done' || now - agent.lastAt < (agent.steps.some((step) => step.state === 'start') ? STUCK : AGENT_SILENCE) + FAREWELL);
      if (kept.length !== agents.value.length) agents.value = kept;
    }
    if (!agents.value.length) { window.clearInterval(timer); timer = undefined; }
  }

  function receive(event: AgentEvent): void {
    if (!agentKnows(event.tool)) return;
    const at = Date.now() - (event.ago ?? 0);
    let agent = agents.value.find((item) => item.id === event.id);
    if (!agent) {
      agents.value.push({ id: event.id, name: event.name, brand: agentBrand(event.name), phase: 'working', steps: [], changes: 0, failures: 0, startedAt: at, lastAt: at });
      agent = agents.value.at(-1)!;
    } else if (agent.phase === 'done' && event.state === 'start') Object.assign(agent, { steps: [], changes: 0, failures: 0, startedAt: at });
    agent.name = event.name;
    let step = agent.steps.find((item) => item.id === event.step);
    const settled = step !== undefined && step.state !== 'start';
    // A reconnection repeats what was already heard.
    if (settled || (step && event.state === 'start')) return;
    if (!step) {
      agent.steps.push({ id: event.step, tool: event.tool, state: event.state, pages: event.pages, amount: event.amount, at });
      step = agent.steps.at(-1)!;
      if (agent.steps.length > STEP_LIMIT) agent.steps.splice(0, agent.steps.length - STEP_LIMIT);
    } else Object.assign(step, { state: event.state, pages: event.pages.length ? event.pages : step.pages, amount: event.amount ?? step.amount });
    agent.lastAt = Math.max(agent.lastAt, at);
    if (event.state === 'done' && !agentReads(event.tool)) agent.changes += Math.max(1, step.amount ?? 1);
    if (event.state === 'failed') agent.failures += 1;
    agent.phase = phaseOf(agent, Date.now());
    if (!agentReads(event.tool) && event.state !== 'failed') options.onWrite?.(step, agent);
    timer ??= window.setInterval(tick, 400);
  }
  function dismiss(id: string): void { agents.value = agents.value.filter((agent) => agent.id !== id); }
  function clear(): void { agents.value = []; held.value = false; }

  /** Who is at each page: where each one's latest step took place. */
  const places = computed(() => {
    const result = new Map<string, Agent[]>();
    for (const agent of agents.value) {
      if (agent.phase === 'done') continue;
      for (const page of [...agent.steps].reverse().find((step) => step.pages.length)?.pages.slice(0, 12) ?? []) result.set(page, [...result.get(page) ?? [], agent]);
    }
    return result;
  });
  /** Whose hand a change that has just arrived is. */
  const lastWriter = (page: string): Agent | null => [...agents.value].sort((left, right) => right.lastAt - left.lastAt)
    .find((agent) => Date.now() - agent.lastAt < 15_000 && agent.steps.some((step) => !agentReads(step.tool) && step.pages.includes(page))) ?? null;

  onBeforeUnmount(() => window.clearInterval(timer));
  return { agents, held, places, receive, dismiss, clear, lastWriter };
}
