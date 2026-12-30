/** What a connected AI is doing, as the user's own screens are told. It never carries content, only which tool and where. */
export interface AgentEvent {
  type: 'agent';
  /** The connection, not the person: two windows of the same application are one agent. */
  id: string; name: string; step: string; tool: string; state: 'start' | 'done' | 'failed';
  /** Ids as this account's screens know them. */
  pages: string[]; amount?: number;
  /** How long ago it happened, for a screen that opens in the middle of the work. */
  ago?: number;
}
export type AgentBrand = 'claude' | 'openai' | 'codex' | 'cursor' | 'copilot' | 'gemini' | 'windsurf' | 'mistral' | 'perplexity' | 'grok' | 'other';

const BRANDS: readonly [RegExp, AgentBrand, string][] = [
  [/codex/i, 'codex', 'Codex'], [/claude|anthropic/i, 'claude', 'Claude'], [/chatgpt|openai|gpt/i, 'openai', 'ChatGPT'], [/cursor/i, 'cursor', 'Cursor'], [/copilot|vs ?code|visual studio/i, 'copilot', 'VS Code'],
  [/gemini|google/i, 'gemini', 'Gemini'], [/windsurf|codeium/i, 'windsurf', 'Windsurf'], [/mistral|le chat/i, 'mistral', 'Mistral'], [/perplexity/i, 'perplexity', 'Perplexity'], [/grok|xai/i, 'grok', 'Grok'],
];
export const agentBrand = (name: string): AgentBrand => BRANDS.find(([test]) => test.test(name))?.[1] ?? 'other';
/** The name the user connected it with; a key for «Otro cliente» says nothing, so what the program calls itself is used. */
export function agentName(connected: string, program: string | null): string {
  const name = connected.replace(/\p{C}+/gu, ' ').trim().slice(0, 60);
  if (name && name !== 'Otro cliente') return name;
  return BRANDS.find(([test]) => test.test(program ?? ''))?.[2] ?? 'Una IA';
}

type Words = [doing: string, done: string];
const count = (amount: number | undefined, one: string, many: string) => amount === undefined ? many : amount === 1 ? `1 ${one}` : `${amount} ${many}`;
/** Tools that change something, and what is said while they run and afterwards. The place is added by whoever shows it. */
const WORDS: Record<string, (amount?: number) => Words> = {
  read_guide: () => ['Consultando la guía', 'Consultó la guía'], get_workspace: () => ['Mirando tu espacio', 'Miró tu espacio'], get_profile: () => ['Consultando la cuenta', 'Consultó la cuenta'],
  list_pages: () => ['Mirando tus páginas', 'Miró tus páginas'], search: () => ['Buscando en tus páginas', 'Buscó en tus páginas'], fetch: () => ['Leyendo', 'Leyó'], read_page: () => ['Leyendo', 'Leyó'],
  read_entry: () => ['Leyendo una tarea de', 'Leyó una tarea de'], query_tasks: () => ['Revisando tus tareas', 'Revisó tus tareas'], query_database: () => ['Calculando en', 'Consultó'],
  read_image: () => ['Mirando una imagen', 'Miró una imagen'], view_whiteboard: () => ['Mirando', 'Miró'], get_history: () => ['Consultando el historial', 'Consultó el historial'], get_sharing: () => ['Mirando con quién se comparte', 'Miró con quién se comparte'],
  create_pages: (amount) => [`Creando ${count(amount, 'página', 'páginas')}`, `Creó ${count(amount, 'página', 'páginas')}`], update_pages: (amount) => [`Organizando ${count(amount, 'página', 'páginas')}`, `Organizó ${count(amount, 'página', 'páginas')}`],
  read_components: () => ['Leyendo los componentes de', 'Leyó los componentes de'], update_components: () => ['Cambiando componentes de', 'Cambió componentes de'], grade_exam: () => ['Corrigiendo el examen de', 'Corrigió el examen de'],
  edit_content: () => ['Escribiendo en', 'Editó'], duplicate_page: () => ['Duplicando', 'Duplicó'], delete_pages: (amount) => [`Eliminando ${count(amount, 'página', 'páginas')}`, `Eliminó ${count(amount, 'página', 'páginas')}`],
  compare_versions: () => ['Comparando versiones', 'Comparó versiones'], save_checkpoint: () => ['Guardando un punto al que volver', 'Guardó un punto al que volver'], go_back: () => ['Volviendo a un punto anterior', 'Volvió a un punto anterior'],
  restore_version: () => ['Deshaciendo un cambio', 'Deshizo un cambio'], add_entries: (amount) => [`Añadiendo ${count(amount, 'elemento', 'elementos')} en`, `Añadió ${count(amount, 'elemento', 'elementos')} en`],
  update_entries: (amount) => [`Actualizando ${count(amount, 'elemento', 'elementos')} de`, `Actualizó ${count(amount, 'elemento', 'elementos')} de`], move_entries: (amount) => [`Moviendo ${count(amount, 'elemento', 'elementos')} de`, `Movió ${count(amount, 'elemento', 'elementos')} de`],
  delete_entries: (amount) => [`Eliminando ${count(amount, 'elemento', 'elementos')} de`, `Eliminó ${count(amount, 'elemento', 'elementos')} de`], update_database: () => ['Configurando', 'Configuró'],
  update_today: () => ['Organizando tu día', 'Organizó tu día'], update_preferences: () => ['Cambiando la apariencia', 'Cambió la apariencia'], draw_whiteboard: () => ['Dibujando en', 'Dibujó en'], upload_image: () => ['Subiendo una imagen a', 'Subió una imagen a'],
  publish_page: () => ['Publicando', 'Publicó'], unpublish_page: () => ['Quitando el enlace de', 'Quitó el enlace de'], invite_to_page: () => ['Invitando a alguien a', 'Invitó a alguien a'], remove_from_page: () => ['Quitando un acceso a', 'Quitó un acceso a'],
  answer_invitation: () => ['Respondiendo a una invitación', 'Respondió a una invitación'],
};
/** These end where the name of the page goes. */
const PLACED = new Set(['fetch', 'read_page', 'read_entry', 'query_database', 'edit_content', 'read_components', 'update_components', 'grade_exam', 'duplicate_page', 'add_entries', 'update_entries', 'move_entries', 'delete_entries', 'update_database', 'draw_whiteboard', 'view_whiteboard', 'upload_image', 'publish_page', 'unpublish_page', 'invite_to_page', 'remove_from_page']);
const READS = /^(read_|view_|get_|list_|query_|compare_|search$|fetch$)/;
export const agentReads = (tool: string): boolean => READS.test(tool);
export const agentKnows = (tool: string): boolean => tool in WORDS;

export function agentWords(step: Pick<AgentEvent, 'tool' | 'state' | 'amount'>, page: string | null): string {
  const [doing, done] = WORDS[step.tool]?.(step.amount) ?? ['Trabajando', 'Terminó un paso'];
  const text = step.state === 'done' ? done : doing;
  const place = PLACED.has(step.tool) ? ` ${page ? `«${page}»` : 'una página'}` : '';
  return step.state === 'failed' ? `Falló: ${text.charAt(0).toLocaleLowerCase('es')}${text.slice(1)}${place}` : text + place;
}
