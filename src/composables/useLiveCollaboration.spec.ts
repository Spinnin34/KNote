import { mount } from '@vue/test-utils';
import { defineComponent, ref } from 'vue';
import { afterEach, expect, it, vi } from 'vitest';
import type { LiveEvent } from '@/domain/live/protocol';
import { useLiveCollaboration } from './useLiveCollaboration';

vi.mock('@/lib/live-api', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/live-api')>(),
  fetchLiveLibrary: async () => ({ me: { id: 'me', username: null, name: 'Ana', picture: null }, own: [], shared: [], invitations: [] }),
}));
vi.mock('@/composables/useLivePointer', () => ({ useLivePointer: () => ({ connect: vi.fn(), disconnect: vi.fn(), receive: vi.fn(), ready: () => false, send: () => false }) }));

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('brings the changes of another device together, and waits while nobody is looking', async () => {
  vi.useFakeTimers();
  let source!: { onmessage: (message: { data: string }) => void };
  vi.stubGlobal('EventSource', class { onmessage = () => undefined; constructor() { source = this as unknown as typeof source; } close(): void { /* Nothing to close. */ } });
  let visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility as DocumentVisibilityState);
  const onWorkspace = vi.fn();
  const holder: { live?: ReturnType<typeof useLiveCollaboration> } = {};
  const app = mount(defineComponent({ setup() {
    holder.live = useLiveCollaboration({
      pages: ref([]), selectedId: ref('home'), ownVersion: () => null, acceptOwnVersion: vi.fn(), settled: async () => undefined,
      released: vi.fn(), onInvitation: vi.fn(), onWorkspace, onLost: vi.fn(), onError: vi.fn(),
    });
    return () => null;
  } }));
  const receive = (event: LiveEvent) => source.onmessage({ data: JSON.stringify(event) });
  const saved = () => receive({ type: 'workspace', device: true });
  await holder.live!.start();
  receive({ type: 'ready' });

  for (let count = 0; count < 5; count += 1) saved();
  await vi.advanceTimersByTimeAsync(300);
  expect(onWorkspace).toHaveBeenCalledTimes(1);
  saved();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(onWorkspace).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(2_000);
  expect(onWorkspace).toHaveBeenCalledTimes(2);

  visibility = 'hidden';
  saved();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(onWorkspace).toHaveBeenCalledTimes(2);
  // An assistant working in the background is still followed at once.
  receive({ type: 'workspace' });
  expect(onWorkspace).toHaveBeenCalledTimes(3);
  visibility = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(300);
  expect(onWorkspace).toHaveBeenCalledTimes(4);
  app.unmount();
});
