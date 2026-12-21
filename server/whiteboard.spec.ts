import { describe, expect, it } from 'vitest';
import { normalizePages } from '../src/domain/workspace/normalizers';
import { safePage } from './cloud-http';

describe('whiteboard pages', () => {
  it('keeps diagrams intact through workspace loading and cloud validation', () => {
    const content = JSON.stringify({ elements: [
      { type: 'text', text: '¿Listo?' }, { type: 'arrow' }, { type: 'freedraw', points: [[0, 0], [1, 3]] },
    ] });
    const [page] = normalizePages([{ id: 'canvas-1', title: 'Flujo', type: 'whiteboard', content }]);
    expect(page).toMatchObject({ type: 'whiteboard', content });
    expect(safePage(page)).toBe(true);
    expect(safePage({ ...page, content: 'a'.repeat(2_000_001) })).toBe(false);
  });
});
