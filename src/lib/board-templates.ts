import type { ExcalidrawElementSkeleton } from '@excalidraw/excalidraw/data/transform';

export type BoardTemplateId = 'ideas' | 'flow' | 'kanban' | 'notes';
export const BOARD_TEMPLATES: readonly { id: BoardTemplateId; label: string; hint: string }[] = [
  { id: 'ideas', label: 'Mapa de ideas', hint: 'Una idea y sus ramas' },
  { id: 'flow', label: 'Diagrama de flujo', hint: 'Pasos y decisiones' },
  { id: 'kanban', label: 'Tablero', hint: 'Tareas por columnas' },
  { id: 'notes', label: 'Lluvia de notas', hint: 'Notas para colocar' },
];
/** Paper colours, in the tones Excalidraw offers as backgrounds. */
export const NOTE_COLORS = ['#ffec99', '#a5d8ff', '#ffc9c9', '#b2f2bb'] as const;

const INK = '#1e1e1e';
const base = { roughness: 0, strokeColor: INK, strokeWidth: 2, fillStyle: 'solid' } as const;
const rounded = { roundness: { type: 3 } } as const;

interface Box { id?: string; x: number; y: number; width: number; height: number; text?: string; color?: string; size?: number }
/** Boxes are placed by their centre, so a template reads as distances from the middle of the screen. */
const box = (type: 'rectangle' | 'ellipse' | 'diamond', { id, x, y, width, height, text, color = 'transparent', size = 20 }: Box): ExcalidrawElementSkeleton => ({
  ...base, ...(type === 'ellipse' ? {} : rounded), type, id, x: x - width / 2, y: y - height / 2, width, height, backgroundColor: color,
  ...(text ? { label: { text, fontSize: size, strokeColor: INK } } : {}),
}) as ExcalidrawElementSkeleton;
const note = (x: number, y: number, color: string, text = 'Escribe aquí', width = 170, height = 150): ExcalidrawElementSkeleton => ({
  ...box('rectangle', { x, y, width, height, text, color, size: 18 }), strokeColor: 'transparent',
}) as ExcalidrawElementSkeleton;
/** The ends are where the line starts and finishes; the ids keep it attached when a box moves. */
const arrow = (from: string, to: string, x1: number, y1: number, x2: number, y2: number, text?: string): ExcalidrawElementSkeleton => ({
  ...base, type: 'arrow', x: x1, y: y1, width: x2 - x1, height: y2 - y1, points: [[0, 0], [x2 - x1, y2 - y1]],
  start: { id: from }, end: { id: to }, ...(text ? { label: { text, fontSize: 16 } } : {}),
}) as unknown as ExcalidrawElementSkeleton;

/** The elements of a template, around the origin. */
export function boardTemplate(id: BoardTemplateId): ExcalidrawElementSkeleton[] {
  if (id === 'ideas') {
    const branches = [[-330, -150], [330, -150], [-330, 150], [330, 150]] as const;
    return [
      box('ellipse', { id: 'main', x: 0, y: 0, width: 250, height: 120, text: 'Idea principal', color: '#ffc9c9', size: 24 }),
      ...branches.map(([x, y], index) => box('rectangle', { id: `branch-${index}`, x, y, width: 190, height: 80, text: `Rama ${index + 1}`, color: NOTE_COLORS[index] })),
      ...branches.map(([x, y], index) => arrow('main', `branch-${index}`, Math.sign(x) * 100, Math.sign(y) * 44, x - Math.sign(x) * 100, y - Math.sign(y) * 26)),
    ];
  }
  if (id === 'flow') {
    return [
      box('ellipse', { id: 'start', x: 0, y: -290, width: 170, height: 70, text: 'Inicio', color: '#b2f2bb' }),
      box('rectangle', { id: 'step', x: 0, y: -150, width: 210, height: 80, text: 'Primer paso', color: '#a5d8ff' }),
      box('diamond', { id: 'choice', x: 0, y: 20, width: 230, height: 150, text: '¿Funciona?', color: '#ffec99' }),
      box('rectangle', { id: 'retry', x: 300, y: 20, width: 190, height: 80, text: 'Ajustar', color: '#ffc9c9' }),
      box('ellipse', { id: 'end', x: 0, y: 210, width: 170, height: 70, text: 'Fin', color: '#b2f2bb' }),
      arrow('start', 'step', 0, -250, 0, -195), arrow('step', 'choice', 0, -105, 0, -60),
      arrow('choice', 'end', 0, 100, 0, 170, 'Sí'), arrow('choice', 'retry', 120, 20, 200, 20, 'No'),
      arrow('retry', 'step', 300, -25, 110, -150),
    ];
  }
  if (id === 'kanban') {
    return ['Por hacer', 'En curso', 'Hecho'].flatMap((title, column) => {
      const x = (column - 1) * 250;
      return [
        box('rectangle', { x, y: 0, width: 226, height: 440 }),
        { type: 'text', x: x - 92, y: -200, text: title, fontSize: 20, strokeColor: INK } as ExcalidrawElementSkeleton,
        ...Array.from({ length: 3 - column }, (_, row) => note(x, -100 + row * 112, NOTE_COLORS[column], 'Tarea', 194, 96)),
      ];
    });
  }
  return Array.from({ length: 6 }, (_, index) => note((index % 3 - 1) * 194, index < 3 ? -87 : 87, NOTE_COLORS[index % NOTE_COLORS.length]));
}
