import { blanksOf, componentShape, type ComponentData, type FieldShape, type QuestionKind } from './catalog.js';

export type ResultState = 'right' | 'partial' | 'wrong' | 'pending';
export interface QuestionResult { points?: number; state?: ResultState; feedback?: string }
export interface QuestionData extends ComponentData {
  kind?: QuestionKind; text?: string; image?: string; options?: { text?: string; correct?: boolean; chosen?: boolean }[]; correct?: boolean; accept?: string[]; tolerance?: number; unit?: string;
  pairs?: { left?: string; right?: string }[]; sequence?: string[]; model?: string; points?: number; hint?: string; explanation?: string; answer?: string; answers?: string[]; result?: QuestionResult;
}
export interface ExamData extends ComponentData {
  title?: string; subject?: string; text?: string; minutes?: number; scale?: number; color?: string; state?: 'open' | 'pending' | 'graded'; score?: number; total?: number; feedback?: string; started?: string;
}
export const isQuestion = (data: ComponentData): data is QuestionData => data.type === 'question';
export const isExam = (data: ComponentData): data is ExamData => data.type === 'exam';
export const worthOf = (question: QuestionData): number => question.points ?? 1;
const round = (value: number) => Math.round(value * 100) / 100;

/** Accents, capitals, punctuation and extra spaces do not make an answer wrong. */
export function sameAnswer(left: string, right: string): boolean {
  const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}+\-*/=<>%.,]+/gu, ' ').replace(/[.,]+(?=\s|$)/g, '').trim();
  return Boolean(fold(left)) && fold(left) === fold(right);
}
export function readNumber(value: string): number | null {
  const found = /-?\d[\d.,\s]*/.exec(value.replace('−', '-'))?.[0].replace(/\s/g, '');
  if (!found) return null;
  // The last sign separates the decimals; the others, the thousands.
  const decimal = Math.max(found.lastIndexOf(','), found.lastIndexOf('.'));
  const signs = found.replace(/[^.,]/g, '');
  const thousands = signs.length > 1 && new Set(signs).size === 1;
  const plain = decimal < 0 || thousands ? found.replace(/[.,]/g, '') : found.slice(0, decimal).replace(/[.,]/g, '') + '.' + found.slice(decimal + 1);
  const number = Number(plain);
  return Number.isFinite(number) ? number : null;
}

export function isAnswered(question: QuestionData): boolean {
  switch (question.kind ?? 'single') {
    case 'single': case 'multiple': return Boolean(question.options?.some((option) => option.chosen));
    case 'blanks': case 'match': case 'order': return Boolean(question.answers?.some((answer) => answer.trim()));
    default: return Boolean(question.answer?.trim());
  }
}

/** Corrects what has only one reading. Free text stays pending until somebody reads it. */
export function gradeQuestion(question: QuestionData): QuestionResult {
  const worth = worthOf(question);
  const give = (share: number): QuestionResult => {
    const points = round(Math.min(1, Math.max(0, share)) * worth);
    return { points, state: share >= 1 ? 'right' : share > 0 ? 'partial' : 'wrong' };
  };
  if (!isAnswered(question)) return give(0);
  const share = (hits: boolean[]) => give(hits.length ? hits.filter(Boolean).length / hits.length : 0);
  switch (question.kind ?? 'single') {
    case 'single': return give(question.options!.find((option) => option.chosen)?.correct ? 1 : 0);
    case 'multiple': {
      const right = question.options!.filter((option) => option.correct).length;
      const hits = question.options!.filter((option) => option.chosen && option.correct).length;
      const misses = question.options!.filter((option) => option.chosen && !option.correct).length;
      return give(right ? (hits - misses) / right : 0);
    }
    case 'boolean': return give((question.answer === 'true') === Boolean(question.correct) ? 1 : 0);
    case 'number': {
      const answer = readNumber(question.answer!);
      return give(answer !== null && question.accept?.some((value) => {
        const wanted = readNumber(value);
        return wanted !== null && Math.abs(wanted - answer) <= (question.tolerance ?? 0) + 1e-9;
      }) ? 1 : 0);
    }
    case 'short': return question.accept?.length ? give(question.accept.some((value) => sameAnswer(value, question.answer!)) ? 1 : 0) : { state: 'pending' };
    case 'blanks': return share(blanksOf(question.text ?? '').gaps.map((gap, index) => gap.some((value) => sameAnswer(value, question.answers?.[index] ?? ''))));
    case 'match': return share((question.pairs ?? []).map((pair, index) => pair.right === question.answers?.[index]));
    case 'order': return share((question.sequence ?? []).map((item, index) => item === question.answers?.[index]));
    default: return { state: 'pending' };
  }
}

/** The exam once its questions are corrected. */
export function examAfter(exam: ExamData, questions: readonly QuestionData[], feedback = exam.feedback): ExamData {
  const next: ExamData = {
    ...exam, state: questions.some((question) => !question.result || question.result.state === 'pending') ? 'pending' : 'graded',
    score: round(questions.reduce((sum, question) => sum + (question.result?.points ?? 0), 0)), total: round(questions.reduce((sum, question) => sum + worthOf(question), 0)),
  };
  if (feedback) next.feedback = feedback;
  return next;
}
export function examMark(exam: ExamData): number | null {
  return exam.total ? round((exam.score ?? 0) / exam.total * (exam.scale ?? 10)) : null;
}
export function clearQuestion(question: QuestionData): QuestionData {
  const { answer, answers, result, ...rest } = question;
  void answer; void answers; void result;
  return { ...rest, ...(question.options ? { options: question.options.map(({ chosen, ...option }) => { void chosen; return option; }) } : {}) } as QuestionData;
}
export function clearExam(exam: ExamData): ExamData {
  const { state, score, total, feedback, started, ...rest } = exam;
  void state; void score; void total; void feedback; void started;
  return rest as ExamData;
}

/** Which questions belong to each exam: those below it, up to the next one. */
export function examGroups<T extends { data: ComponentData }>(components: readonly T[]): { exam: T; questions: T[] }[] {
  const groups: { exam: T; questions: T[] }[] = [];
  for (const component of components) {
    if (isExam(component.data)) groups.push({ exam: component, questions: [] });
    else if (isQuestion(component.data)) groups.at(-1)?.questions.push(component);
  }
  return groups;
}

/** The same mixed order every time and on every screen, and never the solution. */
export function shuffled(items: readonly string[]): string[] {
  const seed = (value: string) => { let hash = 2_166_136_261; for (const character of value) hash = Math.imul(hash ^ character.codePointAt(0)!, 16_777_619); return hash >>> 0; };
  const mixed = items.map((item, index) => ({ item, key: seed(`${index}·${item}`) })).sort((left, right) => left.key - right.key).map(({ item }) => item);
  if (mixed.length > 1 && mixed.every((item, index) => item === items[index])) mixed.push(mixed.shift()!);
  return mixed;
}

/** A question for whoever has to answer it without being told the solution. */
export function withoutSolutions(data: ComponentData): ComponentData {
  if (!isQuestion(data) || (data.result && data.result.state !== 'pending')) return data;
  const strip = (fields: readonly FieldShape[], record: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(record).flatMap(([key, value]) => {
    const field = fields.find((item) => item.key === key);
    if (field?.secret) return [];
    return [[key, field?.type === 'list' ? (value as Record<string, unknown>[]).map((item) => strip(field.fields!, item)) : value]];
  }));
  const open = strip(componentShape('question')!.fields, data) as QuestionData;
  // In these, the statement itself is the solution.
  if (open.kind === 'blanks') open.text = open.text?.replace(/\[\[[^[\]]+\]\]/g, '[[…]]');
  if (open.sequence) open.sequence = shuffled(open.sequence);
  if (open.pairs) { const rights = shuffled(open.pairs.map((pair) => pair.right ?? '')); open.pairs = open.pairs.map((pair, index) => ({ left: pair.left, right: rights[index] })); }
  return { ...open, type: 'question' };
}
