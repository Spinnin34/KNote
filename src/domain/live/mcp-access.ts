export type McpLevel = 'read' | 'edit' | 'full';
/** What a connected AI may do, in the words used to ask for it. */
export const mcpLevels: readonly { id: McpLevel; label: string; hint: string }[] = [
  { id: 'read', label: 'Leer', hint: 'Busca y lee todas tus páginas y las que comparten contigo. No cambia nada.' },
  { id: 'edit', label: 'Editar', hint: 'Además crea, edita, mueve y elimina páginas, tareas, tablas, pizarras e imágenes. Cada cambio en una página se puede deshacer durante 30 días.' },
  { id: 'full', label: 'Control total', hint: 'Además publica páginas con un enlace, invita a personas y gestiona quién tiene acceso.' },
];
