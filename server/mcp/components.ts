import { COMPONENT_GROUPS, COMPONENTS, componentProblems, componentShape, normalizeComponent, type ComponentData, type ComponentShape, type FieldShape } from '../../src/domain/components/catalog.js';
import { mapComponents } from '../../src/domain/components/block.js';
import { clearExam, clearQuestion, examAfter, examGroups, examMark, gradeQuestion, isAnswered, isQuestion, worthOf, type ExamData, type QuestionData, type QuestionResult } from '../../src/domain/components/exam.js';
import { ToolError } from './errors.js';

/** The components of a document, numbered from 1 in the order they are read, also those inside toggles and columns. */
export interface Numbered { number: number; data: ComponentData }
export function numberedComponents(content: string): Numbered[] {
  const found: Numbered[] = [];
  mapComponents(content, (data, index) => { found.push({ number: index + 1, data }); return data; });
  return found;
}
const save = (content: string, next: ReadonlyMap<number, ComponentData>): string => mapComponents(content, (data, index) => next.get(index + 1) ?? data);

interface Group { exam: { number: number; data: ExamData } | null; questions: { number: number; data: QuestionData }[] }
/** Questions with no exam above them form a group of their own. */
function groupsOf(found: readonly Numbered[]): Group[] {
  const groups = examGroups(found) as { exam: Numbered; questions: Numbered[] }[];
  const inside = new Set(groups.flatMap((group) => group.questions.map((item) => item.number)));
  const loose = found.filter((item) => isQuestion(item.data) && !inside.has(item.number));
  return [...(loose.length ? [{ exam: null, questions: loose }] : []), ...groups] as Group[];
}

export function describeComponents(content: string, type?: string) {
  const found = numberedComponents(content);
  return {
    components: found.filter((item) => !type || item.data.type === type).map(({ number, data }) => {
      const { type: kind, ...fields } = data;
      // What the closed questions would get, to talk about the answers without correcting the exam yet.
      const check = isQuestion(data) && isAnswered(data) && !data.result ? gradeQuestion(data) : undefined;
      return { number, type: kind, ...fields, ...(check ? { check } : {}) };
    }),
    exams: groupsOf(found).map(({ exam, questions }) => ({
      exam: exam?.number ?? null, ...(exam?.data.title ? { title: exam.data.title } : {}), state: exam?.data.state ?? 'open', questions: questions.map((item) => item.number),
      answered: questions.filter((item) => isAnswered(item.data)).length, ...(exam?.data.total ? { score: exam.data.score, total: exam.data.total, mark: examMark(exam.data) } : {}),
      ...(exam?.data.feedback ? { feedback: exam.data.feedback } : {}),
    })),
  };
}

export interface ItemStep { op: 'add' | 'set' | 'remove' | 'move'; at?: number; to?: number; item?: Record<string, unknown> }
export interface ComponentChange { number?: number; type?: string; set?: Record<string, unknown>; list?: string; items?: ItemStep[] }
const merge = (target: Record<string, unknown>, change: Record<string, unknown>) => { for (const [key, value] of Object.entries(change)) { if (value === null) delete target[key]; else target[key] = value; } };

function listOf(shape: ComponentShape, data: ComponentData, name?: string): FieldShape {
  const lists = shape.fields.filter((field) => ['list', 'lines', 'tree'].includes(field.type) && !field.state);
  const found = name ? lists.find((field) => field.key === name) : lists.find((field) => !field.when || field.when.is.includes(String(data[field.when.key] ?? 'single')));
  if (!found) throw new ToolError(name ? `«${name}» no es una lista de ${shape.id}. Tiene: ${lists.map((field) => field.key).join(', ') || 'ninguna'}.` : `El componente ${shape.id} no tiene elementos: cambia sus campos con «set».`);
  return found;
}

/** Changes the fields named and nothing else, and refuses to leave a component that does not work. */
export function changeComponents(content: string, changes: readonly ComponentChange[]): { content: string; changed: number[] } {
  const found = numberedComponents(content);
  if (!found.length) throw new ToolError('Este documento no tiene componentes. Añádelos con edit_content: read_guide, tema components, dice cómo.');
  const next = new Map<number, ComponentData>();
  for (const change of changes) {
    if ((change.number === undefined) === (change.type === undefined)) throw new ToolError('Cada cambio lleva «number», el de read_components, o «type» para cambiar todos los de esa clase.');
    if (!change.set && !change.items) throw new ToolError('Cada cambio necesita «set», «items» o los dos.');
    const targets = found.filter((item) => (change.number === undefined ? item.data.type === change.type : item.number === change.number));
    if (!targets.length) throw new ToolError(change.number === undefined ? `No hay ningún componente ${change.type}.` : `No existe el componente ${change.number}. Hay ${found.length}.`);
    for (const { number, data: original } of targets) {
      const data = JSON.parse(JSON.stringify(next.get(number) ?? original)) as ComponentData;
      const shape = componentShape(data.type)!;
      if (change.set) { if ('type' in change.set && change.set.type !== data.type) throw new ToolError('La clase de un componente no se cambia: sustituye su bloque con edit_content.'); merge(data, change.set); }
      if (change.items) {
        const field = listOf(shape, data, change.list);
        const list = [...(data[field.key] as unknown[] | undefined ?? [])];
        const place = (at: number | undefined, op: string) => { if (!at || at > list.length) throw new ToolError(`${op} necesita «at», entre 1 y ${list.length}, en «${field.key}» del componente ${number}.`); return at - 1; };
        const written = (item: Record<string, unknown> | undefined, op: string) => {
          if (!item) throw new ToolError(`${op} necesita «item».`);
          if (field.type !== 'lines') return item;
          if (typeof item.text !== 'string') throw new ToolError(`Los elementos de «${field.key}» son textos: escríbelos como { "text": "…" }.`);
          return item.text;
        };
        for (const step of change.items) {
          if (step.op === 'add') list.splice(step.at ? Math.min(step.at - 1, list.length) : list.length, 0, written(step.item, 'add'));
          else if (step.op === 'remove') list.splice(place(step.at, 'remove'), 1);
          else if (step.op === 'move') { const from = place(step.at, 'move'); const to = place(step.to, 'move'); list.splice(to, 0, ...list.splice(from, 1)); }
          else {
            const at = place(step.at, 'set');
            const item = written(step.item, 'set');
            if (typeof item === 'string') list[at] = item;
            else { const copy = { ...(list[at] as Record<string, unknown>) }; merge(copy, item); list[at] = copy; }
          }
        }
        data[field.key] = list;
      }
      // Another solution makes the correction it had worthless.
      const solves = isQuestion(data) && [...Object.keys(change.set ?? {}), ...(change.items ? ['items'] : [])].some((key) => !shape.fields.find((field) => field.key === key)?.state && !['points', 'hint', 'explanation', 'image'].includes(key));
      if (solves && !change.set?.result) delete data.result;
      const problems = componentProblems(data);
      if (problems.length) throw new ToolError(`El componente ${number} (${data.type}) no quedaría bien. ${problems.slice(0, 6).join('. ')}.`);
      next.set(number, normalizeComponent(data)!);
    }
  }
  return { content: save(content, next), changed: [...next.keys()].sort((left, right) => left - right) };
}

export interface Mark { number: number; points: number; feedback?: string }
/** Corrects an exam: closed questions by themselves, the ones to be read with the marks that are given. */
export function gradeExam(content: string, wanted: number | undefined, marks: readonly Mark[], feedback: string | undefined, reset: boolean) {
  const groups = groupsOf(numberedComponents(content));
  if (!groups.length) throw new ToolError('Este documento no tiene ningún examen ni preguntas.');
  const group = wanted === undefined ? (groups.length === 1 ? groups[0] : undefined) : groups.find((item) => item.exam?.number === wanted);
  if (!group) throw new ToolError(`Di cuál con «exam»: ${groups.map((item) => (item.exam ? `${item.exam.number} («${item.exam.data.title}»)` : 'hay también preguntas sueltas')).join(', ')}.`);
  const next = new Map<number, ComponentData>();
  if (reset) {
    if (group.exam) next.set(group.exam.number, clearExam(group.exam.data));
    for (const question of group.questions) next.set(question.number, clearQuestion(question.data));
    return { content: save(content, next), reply: { exam: group.exam?.number ?? null, state: 'open', questions: group.questions.length } };
  }
  if (!group.questions.length) throw new ToolError('Ese examen no tiene preguntas debajo.');
  if (!group.questions.some((question) => isAnswered(question.data))) throw new ToolError('El usuario todavía no ha contestado ninguna pregunta: no se corrige.');
  const given = new Map(marks.map((mark) => [mark.number, mark]));
  for (const number of given.keys()) if (!group.questions.some((question) => question.number === number)) throw new ToolError(`El componente ${number} no es una pregunta de este examen. Lo son: ${group.questions.map((question) => question.number).join(', ')}.`);
  const corrected = group.questions.map(({ number, data }): { number: number; data: QuestionData } => {
    const mark = given.get(number);
    const worth = worthOf(data);
    if (mark && mark.points > worth) throw new ToolError(`La pregunta ${number} vale ${worth} puntos: no puede llevar ${mark.points}.`);
    const before = data.result;
    let result: QuestionResult;
    if (mark) result = { points: mark.points, state: mark.points >= worth ? 'right' : mark.points > 0 ? 'partial' : 'wrong' };
    else result = before && before.state !== 'pending' ? before : gradeQuestion(data);
    const comment = mark?.feedback ?? before?.feedback;
    return { number, data: { ...data, result: { ...result, ...(comment ? { feedback: comment } : {}) } } };
  });
  for (const { number, data } of corrected) next.set(number, normalizeComponent(data)!);
  const exam = examAfter(group.exam?.data ?? { type: 'exam' }, corrected.map((item) => item.data), feedback ?? group.exam?.data.feedback);
  if (group.exam) next.set(group.exam.number, normalizeComponent(exam)!);
  const pending = corrected.filter((item) => item.data.result?.state === 'pending');
  return {
    content: save(content, next),
    reply: {
      exam: group.exam?.number ?? null, state: exam.state, score: exam.score, total: exam.total, mark: examMark(exam), outOf: exam.scale ?? 10,
      results: corrected.map(({ number, data }) => ({ number, state: data.result!.state, points: data.result!.points ?? null, of: worthOf(data) })),
      ...(pending.length ? { toRead: pending.map(({ number, data }) => ({ number, question: data.text, answer: data.answer ?? '', ...(data.model ? { model: data.model } : {}), of: worthOf(data) })), next: 'Read those answers and call grade_exam again with their points and feedback in «marks»' } : {}),
    },
  };
}

// ---- For the guide

const describeField = (field: FieldShape): string => {
  const kinds: Partial<Record<FieldShape['type'], string>> = { number: 'number', check: 'true/false', color: '#rrggbb', icon: 'icon', date: 'YYYY-MM-DD', lines: 'list of texts' };
  const inside = field.fields?.filter((item) => !item.state);
  const detail = inside ? `[{ ${inside.map(describeField).join('; ')} }]` : field.options ? field.options.map((option) => option.id + (option.id === field.fallback ? ' (default)' : '')).join(' \\| ') : kinds[field.type] ?? '';
  const notes = [field.min !== undefined && field.max !== undefined ? `${field.min} to ${field.max}` : '', field.when ? `only ${field.when.key} ${field.when.is.join(', ')}` : '', field.about ?? ''].filter(Boolean).join('; ');
  return `\`${field.key}\`${field.required ? '*' : ''}${detail && !(field.type === 'color' && field.key === 'color') && !(field.type === 'icon') ? ` ${detail}` : ''}${notes ? ` (${notes})` : ''}`;
};
/** Always up to date: it is written from the same description the editor and the checks use. */
export function componentReference(only: (shape: ComponentShape) => boolean = () => true): string {
  return Object.entries(COMPONENT_GROUPS).flatMap(([group]) => {
    const inside = COMPONENTS.filter((shape) => shape.group === group && only(shape));
    return inside.map((shape) => {
      const states = shape.fields.flatMap((field) => [...(field.state ? [field.key] : []), ...(field.fields ?? []).filter((item) => item.state && !field.state).map((item) => `${field.key}[].${item.key}`)]);
      return `**${shape.id}**: ${shape.about}. ${shape.fields.filter((field) => !field.state).map(describeField).join(', ')}.${states.length ? ` Filled in by using it: ${states.map((key) => `\`${key}\``).join(', ')}.` : ''}`;
    });
  }).join('\n\n');
}
