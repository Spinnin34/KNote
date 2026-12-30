/** Draws the pages of a PDF, one after another, as they are ready. Stops when it is no longer wanted. */
export async function drawPages(data: Uint8Array, { width, most, signal, page: show }: { width: number; most: number; signal: AbortSignal; page: (canvas: HTMLCanvasElement, number: number, total: number) => void }): Promise<void> {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist');
  if (!GlobalWorkerOptions.workerSrc) GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const task = getDocument({ data: data.slice() });
  try {
    const pdf = await task.promise;
    for (let number = 1; number <= Math.min(pdf.numPages, most) && !signal.aborted; number += 1) {
      const page = await pdf.getPage(number), natural = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width * Math.min(2, window.devicePixelRatio || 1) / natural.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport, intent: 'print', background: 'white' }).promise;
      if (!signal.aborted) show(canvas, number, pdf.numPages);
    }
  } finally { await task.destroy(); }
}
