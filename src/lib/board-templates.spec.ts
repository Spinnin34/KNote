import { describe, expect, it } from 'vitest';
import { BOARD_TEMPLATES, boardTemplate } from './board-templates';

describe('board templates', () => {
  it.each(BOARD_TEMPLATES)('$label is centred and its arrows join boxes it contains', ({ id }) => {
    const elements = boardTemplate(id) as { type: string; id?: string; x: number; width?: number; start?: { id: string }; end?: { id: string } }[];
    const boxes = elements.filter((element) => !['arrow', 'text'].includes(element.type));
    const ids = new Set(boxes.flatMap((element) => element.id ?? []));
    expect(boxes.length).toBeGreaterThan(3);
    for (const { start, end } of elements.filter((element) => element.type === 'arrow')) {
      expect(ids.has(start!.id) && ids.has(end!.id)).toBe(true);
    }
    expect(Math.min(...boxes.map((element) => element.x))).toBeLessThan(0);
    expect(Math.max(...boxes.map((element) => element.x + element.width!))).toBeGreaterThan(0);
  });
});
