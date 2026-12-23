import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, expect, it, vi } from 'vitest';
import type { LiveMember } from '@/domain/live/protocol';
import type { WorkspacePage } from '@/domain/workspace/types';
import { inviteToPage, removeFromPage } from '@/lib/live-api';
import PageAccess from './PageAccess.vue';

vi.mock('@/lib/live-api', () => ({ inviteToPage: vi.fn(), removeFromPage: vi.fn() }));
beforeEach(() => { vi.mocked(inviteToPage).mockReset(); vi.mocked(removeFromPage).mockReset(); });

const page = { id: 'plan', title: 'Plan', type: 'doc' } as WorkspacePage;
const member = (id: string, more: Partial<LiveMember> = {}): LiveMember => ({ id, username: id, name: id, picture: null, role: 'editor', status: 'accepted', inherited: false, ...more });
const open = (more = {}) => mount(PageAccess, {
  props: { page, members: [member('ana', { role: 'owner' }), member('bea')], me: member('ana'), present: new Set<string>(), guest: false, canInvite: true, ...more },
});

it('invites several people at once and keeps only the names that failed', async () => {
  vi.mocked(inviteToPage).mockImplementation(async (_page, name) => {
    if (name === 'nadie') throw new Error('No encontramos a @nadie.');
    return member(name);
  });
  const access = open();
  await access.get('input').setValue('@carlos, nadie carlos');
  await access.get('form').trigger('submit');
  await flushPromises();
  expect(vi.mocked(inviteToPage).mock.calls.map(([, name]) => name)).toEqual(['carlos', 'nadie']);
  expect(access.get('input').element.value).toBe('@nadie');
  expect(access.text()).toContain('No encontramos a @nadie.');
  expect(access.emitted('changed')).toHaveLength(1);
});

it('asks before taking access away', async () => {
  vi.mocked(removeFromPage).mockResolvedValue();
  const access = open();
  await access.get('[aria-label="Quitar el acceso a bea"]').trigger('click');
  expect(removeFromPage).not.toHaveBeenCalled();
  expect(access.text()).toContain('¿Quitar el acceso a bea?');
  await access.findAll('.knote-access-confirm button')[1].trigger('click');
  await flushPromises();
  expect(removeFromPage).toHaveBeenCalledWith('plan', 'bea');
});

it('only lets a guest leave, after asking', async () => {
  const access = open({ guest: true, me: member('bea') });
  expect(access.find('form').exists()).toBe(false);
  const actions = access.findAll('.knote-access-action');
  expect(actions).toHaveLength(1);
  await actions[0].trigger('click');
  expect(access.emitted('leave')).toBeUndefined();
  await access.findAll('.knote-access-confirm button')[1].trigger('click');
  expect(access.emitted('leave')).toHaveLength(1);
});

it('suggests people from other pages who are not on this one', async () => {
  vi.mocked(inviteToPage).mockResolvedValue(member('elena'));
  const access = open({ contacts: [member('bea'), member('elena')] });
  const suggestions = access.findAll('.knote-access-suggestions button');
  expect(suggestions.map((button) => button.text())).toEqual(['Eelena']);
  await suggestions[0].trigger('click');
  expect(inviteToPage).toHaveBeenCalledWith('plan', 'elena');
});
