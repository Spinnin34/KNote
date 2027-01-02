import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { forgetClosedAccounts, listCloudLocalStates, readCloudLocalState, writeCloudLocalState, type CloudLocalState } from '@/lib/cloud-cache';

describe('account-scoped offline cloud cache', () => {
  it('keeps pending account snapshots isolated and durable in IndexedDB', async () => {
    const suffix = crypto.randomUUID();
    const first: CloudLocalState = {
      owner: `account-a-${suffix}`,
      snapshot: { pages: [{ id: 'page_a' }], todayTasks: [], preferences: {}, databaseViewStates: {} },
      baseSnapshot: { pages: [], todayTasks: [], preferences: {}, databaseViewStates: {} },
      revisions: { page_a: 0 }, stateRevision: 0, pending: true, lastGuestSnapshot: null, updatedAt: 1,
    };
    const second: CloudLocalState = {
      ...first,
      owner: `account-b-${suffix}`,
      snapshot: { ...first.snapshot, pages: [{ id: 'page_b' }] },
    };

    await writeCloudLocalState(first);
    await writeCloudLocalState(second);

    expect(await readCloudLocalState(first.owner)).toMatchObject({ owner: first.owner, pending: true, snapshot: { pages: [{ id: 'page_a' }] } });
    expect(await readCloudLocalState(second.owner)).toMatchObject({ owner: second.owner, pending: true, snapshot: { pages: [{ id: 'page_b' }] } });
    expect((await listCloudLocalStates()).map((state) => state.owner)).toEqual(expect.arrayContaining([first.owner, second.owner]));
  });

  it('forgets the accounts that are closed, except what the server does not have', async () => {
    const state = (owner: string, more: Partial<CloudLocalState> = {}): CloudLocalState => ({
      owner, snapshot: { pages: [], todayTasks: [], preferences: {}, databaseViewStates: {} }, baseSnapshot: null,
      revisions: {}, stateRevision: 0, pending: false, lastGuestSnapshot: null, updatedAt: 1, ...more,
    });
    await forgetClosedAccounts(null);
    const before = (await listCloudLocalStates()).map(({ owner }) => owner);
    for (const item of [state('open'), state('closed'), state('unsent', { pending: true }), state('image', { localImages: ['one'] })]) await writeCloudLocalState(item);
    expect(await forgetClosedAccounts('open')).toBe(true);
    expect((await listCloudLocalStates()).map(({ owner }) => owner).filter((owner) => !before.includes(owner)).sort()).toEqual(['image', 'open', 'unsent']);
    expect(await forgetClosedAccounts('open')).toBe(false);
  });
});
