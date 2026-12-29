import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { agentBrand, agentName, agentWords, type AgentEvent } from '@/domain/live/agents';
import { compareEntries } from '@/lib/agent-motion';
import type { WorkspacePage } from '@/domain/workspace/types';
import { AGENT_LINGER, AGENT_SILENCE, useAgentActivity } from './useAgentActivity';

const event = (step: string, state: AgentEvent['state'], more: Partial<AgentEvent> = {}): AgentEvent => ({ type: 'agent', id: 'a', name: 'Claude', step, tool: 'add_entries', state, pages: ['p'], amount: 3, ...more });
const open = (options = {}) => effectScope().run(() => useAgentActivity(options))!;

describe('agent activity', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('works, prepares the next step, finishes and leaves', () => {
    const { agents, places, receive } = open();
    receive(event('1', 'start'));
    vi.advanceTimersByTime(10_000);
    expect(agents.value[0].phase).toBe('working');
    receive(event('1', 'done'));
    vi.advanceTimersByTime(AGENT_LINGER + 500);
    expect(agents.value[0]).toMatchObject({ phase: 'thinking', changes: 3, brand: 'claude' });
    expect([...places.value.keys()]).toEqual(['p']);
    vi.advanceTimersByTime(AGENT_SILENCE);
    expect(agents.value[0].phase).toBe('done');
    expect(places.value.size).toBe(0);
    vi.advanceTimersByTime(12_000);
    expect(agents.value).toEqual([]);
  });
  it('ignores what a reconnection repeats and starts again after finishing', () => {
    const { agents, receive } = open();
    receive(event('1', 'start')); receive(event('1', 'done')); receive(event('1', 'done', { ago: 3_000 })); receive(event('1', 'start'));
    expect(agents.value[0]).toMatchObject({ changes: 3 });
    expect(agents.value[0].steps).toHaveLength(1);
    vi.advanceTimersByTime(AGENT_SILENCE + 1_000);
    receive(event('2', 'start'));
    expect(agents.value[0].steps.map((step) => step.id)).toEqual(['2']);
  });
  it('knows whose change has just arrived, reads aside', () => {
    const { lastWriter, receive } = open();
    receive(event('1', 'done', { tool: 'read_page' }));
    expect(lastWriter('p')).toBeNull();
    receive(event('2', 'done'));
    expect(lastWriter('p')?.name).toBe('Claude');
    expect(lastWriter('other')).toBeNull();
  });
  it('puts names and logos to the applications and words to the steps', () => {
    expect([agentBrand('Claude Code'), agentBrand('ChatGPT'), agentBrand('VS Code'), agentBrand('Mi bot')]).toEqual(['claude', 'openai', 'copilot', 'other']);
    expect([agentName('Otro cliente', 'gemini-cli/1.0'), agentName('Otro cliente', null), agentName('Codex', 'x')]).toEqual(['Gemini', 'Una IA', 'Codex']);
    expect(agentWords(event('1', 'start'), 'Gastos')).toBe('Añadiendo 3 elementos en «Gastos»');
    expect(agentWords(event('1', 'done', { amount: 1 }), 'Gastos')).toBe('Añadió 1 elemento en «Gastos»');
    expect(agentWords(event('1', 'failed'), null)).toBe('Falló: añadiendo 3 elementos en una página');
  });
  it('tells new entries from the properties that changed', () => {
    const page = { entries: [{ id: 'a', title: 'Uno', status: 'Hecho', fields: { precio: '5' } }, { id: 'b', title: 'Dos', status: 'Hecho' }, { id: 'c', title: 'Tres', status: 'Hecho' }] } as unknown as WorkspacePage;
    const before = new Map<string, Record<string, string>>([['a', { title: 'Uno', status: 'Hecho/', precio: '4' }], ['b', { title: 'Dos', status: 'Hecho/' }]]);
    expect(compareEntries(before, page)).toEqual({ added: ['c'], changed: new Map([['a', ['precio']]]) });
  });
});
