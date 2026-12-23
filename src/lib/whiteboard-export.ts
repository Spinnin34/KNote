import type { WorkspacePage } from '@/domain/workspace/types';
import { resolveBoardFiles } from '@/lib/whiteboard-files';

export interface WhiteboardScene {
  elements: readonly Record<string, unknown>[];
  appState?: { viewBackgroundColor?: string };
  files?: Record<string, unknown>;
}

/** Reads a stored whiteboard, returning null when the content is not a scene. */
export function parseWhiteboardScene(content: string | null | undefined): WhiteboardScene | null {
  if (!content) return { elements: [] };
  try {
    const scene = JSON.parse(content) as Partial<WhiteboardScene> | null;
    if (!scene || !Array.isArray(scene.elements)) return null;
    return {
      elements: scene.elements.filter(element => element && typeof element === 'object' && !element.isDeleted),
      appState: typeof scene.appState === 'object' && scene.appState ? scene.appState : undefined,
      files: typeof scene.files === 'object' && scene.files ? scene.files : undefined,
    };
  } catch { return null; }
}

export function whiteboardFileName(title: string, extension: string): string {
  const base = title.trim().replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').slice(0, 80).trim();
  return `${base || 'Pizarra'}.${extension}`;
}

/** Renders the whole scene to a PNG on a light background and downloads it. */
export async function downloadWhiteboardPng(page: WorkspacePage): Promise<void> {
  const scene = parseWhiteboardScene(page.content);
  if (!scene) throw new Error('No se pudo leer la pizarra.');
  if (!scene.elements.length) throw new Error('La pizarra está vacía. Dibuja algo antes de exportarla.');
  Object.assign(window, { EXCALIDRAW_ASSET_PATH: '/whiteboard/' });
  const { exportToBlob } = await import('@excalidraw/excalidraw');
  type ExportOptions = Parameters<typeof exportToBlob>[0];
  const blob = await exportToBlob({
    elements: scene.elements as unknown as ExportOptions['elements'],
    files: Object.fromEntries((await resolveBoardFiles(scene.files)).map((file) => [file.id, file])) as unknown as ExportOptions['files'],
    appState: {
      exportBackground: true,
      exportWithDarkMode: false,
      viewBackgroundColor: scene.appState?.viewBackgroundColor ?? '#ffffff',
    },
    mimeType: 'image/png',
    exportPadding: 32,
    getDimensions: (width: number, height: number) => {
      const scale = Math.min(2, 4096 / Math.max(width, height));
      return { width: width * scale, height: height * scale, scale };
    },
  });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = whiteboardFileName(page.title, 'png');
    document.body.append(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
