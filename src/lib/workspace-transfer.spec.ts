import { describe, expect, it } from 'vitest';
import type { WorkspacePage } from '@/domain/workspace/types';
import { collectTransferImages, createEncryptedTransfer, readEncryptedTransfer, TransferTooLargeError } from '@/lib/workspace-transfer';
import type { WorkspaceSnapshot } from '@/lib/desktop-vault';

const snapshot: WorkspaceSnapshot = {
  pages: [],
  todayTasks: [],
  preferences: { glass: 'balanced', width: 'standard', density: 'comfortable' },
  databaseViewStates: {},
};

const page = (title: string, more: Partial<WorkspacePage>): WorkspacePage => ({
  id: title, title, type: 'doc', parentId: null, content: '', favorite: false, createdAt: 1, updatedAt: 1, entries: [], ...more,
});
const image = (digit: number) => `00000000-0000-0000-0000-00000000000${digit}`;

describe('encrypted workspace transfers', () => {
  it('gathers every image the pages use once, and names the pages of those it cannot include', async () => {
    const asked: string[] = [];
    const png = new Blob(['a'], { type: 'image/png' });
    const images = await collectTransferImages([
      page('Viaje', { banner: 'knote-asset:' + image(1), content: `<img data-asset-id="${image(2)}">` }),
      page('Plano', { banner: 'knote-asset:' + image(1), content: `{"dataURL":"knote-asset:${image(3)}"}` }),
      page('', { banner: 'knote-asset:' + image(4) }),
    ], async (id) => {
      asked.push(id);
      if (id === image(2)) throw new Error('offline');
      return id === image(4) ? new Blob(['x'], { type: 'text/html' }) : png;
    });
    expect(asked.sort()).toEqual([1, 2, 3, 4].map(image));
    expect(images.assets.map(({ id }) => id)).toEqual([image(1), image(3)]);
    expect(images).toMatchObject({ missing: [image(2), image(4)], missingFrom: ['Viaje', 'Sin título'] });
  });

  it('tells apart a copy that does not fit', async () => {
    const huge = { size: 200 * 1024 * 1024, type: 'image/png' } as Blob;
    await expect(createEncryptedTransfer(snapshot, [{ id: image(1), blob: huge }], 'correct horse battery staple')).rejects.toBeInstanceOf(TransferTooLargeError);
  });

  it('round trips a workspace and its image attachments', async () => {
    const image = new Blob(['image bytes'], { type: 'image/png' });
    const transfer = await createEncryptedTransfer(snapshot, [
      { id: '00000000-0000-0000-0000-000000000001', blob: image },
    ], 'correct horse battery staple');
    const file = new File([transfer], 'workspace.kntx', { type: transfer.type });

    const restored = await readEncryptedTransfer(file, 'correct horse battery staple');

    expect(restored.snapshot).toEqual(snapshot);
    expect(restored.assets).toHaveLength(1);
    expect(restored.assets[0]?.blob.type).toBe('image/png');
    expect(await restored.assets[0]?.blob.text()).toBe('image bytes');
  });

  it('rejects a transfer opened with the wrong password', async () => {
    const transfer = await createEncryptedTransfer(snapshot, [], 'correct horse battery staple');
    const file = new File([transfer], 'workspace.kntx', { type: transfer.type });

    await expect(readEncryptedTransfer(file, 'incorrect password'))
      .rejects.toThrow('La contraseña no es correcta o el archivo está dañado.');
  });
});
