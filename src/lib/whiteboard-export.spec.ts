import { describe, expect, it } from 'vitest';
import { parseWhiteboardScene, whiteboardFileName } from './whiteboard-export';

describe('whiteboard export helpers', () => {
  it('reads scenes and drops deleted elements', () => {
    const scene = parseWhiteboardScene(JSON.stringify({
      elements: [{ id: 'a' }, { id: 'b', isDeleted: true }], appState: { viewBackgroundColor: '#fff' },
    }));
    expect(scene?.elements).toEqual([{ id: 'a' }]);
    expect(scene?.appState).toEqual({ viewBackgroundColor: '#fff' });
    expect(parseWhiteboardScene('')).toEqual({ elements: [] });
    expect(parseWhiteboardScene('{"elements":1}')).toBeNull();
    expect(parseWhiteboardScene('no json')).toBeNull();
  });

  it('builds safe file names', () => {
    expect(whiteboardFileName('Mapa: v1/v2', 'png')).toBe('Mapa v1 v2.png');
    expect(whiteboardFileName('   ', 'png')).toBe('Pizarra.png');
  });
});
