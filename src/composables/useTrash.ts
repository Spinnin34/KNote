import { computed, ref, type Ref } from 'vue';
import type { ToastItem } from '@/components/ui/ToastViewport.vue';
import { normalizePages } from '@/domain/workspace/normalizers';
import { describeDeleted, groupTrash, type TrashGroup, type TrashItem } from '@/domain/workspace/trash';
import type { WorkspacePage } from '@/domain/workspace/types';
import { CloudRequestError, fetchCloudTrash, fetchCloudTrashPage, purgeCloudTrash } from '@/lib/cloud-workspace-api';
import { addTrashPages, listTrashPages, removeTrashPages } from '@/lib/trash-store';

interface TrashOptions {
  pages: Ref<WorkspacePage[]>;
  /** The pages of an account go to the trash of the server; the others, to the one of this device. */
  cloudActive: Ref<boolean>;
  /** Sends what is still waiting, so that what was just deleted is in the list too. */
  flush: () => Promise<unknown>;
  /** Puts pages back in the space. */
  restore: (pages: WorkspacePage[]) => void;
  /** Called after deleting for good on this device: images may be unused now. */
  freed: () => void;
  notify: (title: string, description: string, color?: ToastItem['color']) => void;
}

const everyPage = (group: TrashGroup) => [group.item, ...group.inside];
const message = (error: unknown, fallback: string) => error instanceof CloudRequestError ? error.message : fallback;

export function useTrash({ pages, cloudActive, flush, restore, freed, notify }: TrashOptions) {
  const items = ref<TrashItem[]>([]);
  const loading = ref(false);
  const failure = ref('');
  /** Id of what is being restored or deleted for good; 'all' while emptying. */
  const busy = ref<string | null>(null);
  let turn = 0;

  // Undoing a deletion, or another device, may have brought a page back.
  const groups = computed(() => {
    const present = new Set(pages.value.map((page) => page.id));
    return groupTrash(items.value.filter((item) => !present.has(item.id)));
  });

  async function keep(removed: readonly WorkspacePage[]): Promise<void> {
    if (cloudActive.value || !removed.length) return;
    try { await addTrashPages(removed); }
    catch { notify('No se pudo guardar en la papelera', 'Usa «Deshacer» ahora si todavía necesitas lo que has borrado.', 'warning'); }
  }

  async function load(): Promise<void> {
    const current = ++turn;
    const cloud = cloudActive.value;
    loading.value = true;
    failure.value = '';
    items.value = [];
    try {
      if (cloud) await flush();
      const found = cloud ? await fetchCloudTrash() : (await listTrashPages()).map(({ page, deletedAt }) => describeDeleted(page, deletedAt));
      if (current === turn) items.value = found;
    } catch (error) {
      if (current === turn) failure.value = message(error, 'No se pudo abrir la papelera.');
    } finally { if (current === turn) loading.value = false; }
  }

  async function read(wanted: readonly TrashItem[]): Promise<WorkspacePage[]> {
    if (!cloudActive.value) {
      const stored = new Map((await listTrashPages()).map(({ page }) => [page.id, page]));
      return wanted.flatMap((item) => stored.get(item.id) ?? []);
    }
    const found: WorkspacePage[] = [];
    for (const item of wanted) found.push(await fetchCloudTrashPage(item.id));
    return found;
  }

  /** The copy stays in the trash, hidden, until its time is over: nothing is lost if saving the page fails. */
  async function bringBack(group: TrashGroup): Promise<boolean> {
    if (busy.value) return false;
    busy.value = group.item.id;
    const cloud = cloudActive.value;
    try {
      const wanted = everyPage(group);
      const found = normalizePages(await read(wanted));
      if (cloud !== cloudActive.value) return false;
      if (found.length < wanted.length) throw new Error('missing');
      const reachable = new Set([...pages.value, ...found].map((page) => page.id));
      for (const page of found) if (page.parentId && !reachable.has(page.parentId)) page.parentId = null;
      restore(found);
      return true;
    } catch (error) {
      notify('No se pudo restaurar', message(error, 'Alguna de sus páginas ya no está en la papelera.'), 'warning');
      void load();
      return false;
    } finally { busy.value = null; }
  }

  async function purge(chosen: readonly TrashGroup[]): Promise<void> {
    if (busy.value || !chosen.length) return;
    busy.value = chosen.length === 1 ? chosen[0].item.id : 'all';
    const ids = chosen.flatMap(everyPage).map((item) => item.id);
    try {
      if (cloudActive.value) await purgeCloudTrash(ids);
      else { await removeTrashPages(ids); freed(); }
      items.value = items.value.filter((item) => !ids.includes(item.id));
    } catch (error) {
      notify('No se pudo eliminar', message(error, 'Vuelve a intentarlo.'), 'warning');
    } finally { busy.value = null; }
  }

  return { groups, loading, failure, busy, keep, load, bringBack, purge };
}
