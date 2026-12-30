import { createApp, h, shallowReactive, type App } from 'vue';
import { readComponent } from '@/domain/components/block';
import type { ComponentData } from '@/domain/components/catalog';
import { clearExam, clearQuestion, examAfter, examGroups, gradeQuestion, isAnswered, isQuestion, worthOf, type ExamData, type QuestionData } from '@/domain/components/exam';
import ComponentBlock from './ComponentBlock.vue';
import type { ExamPlace, ExamSummary } from './tools';

interface Mounted { id: string; block: HTMLElement; app: App; state: { data: ComponentData; place?: ExamPlace; summary?: ExamSummary }; view: { edit?: () => void } }
interface Options { id: string; readonly?: boolean; token?: string; /** After the data of one or several blocks changed. */ changed?: (group: string) => void }

/** Gives life to the components of a document and lets each exam and its questions know about each other. */
export function componentHost(root: () => HTMLElement | null, options: Options) {
  const mounted = new Map<HTMLElement, Mounted>();
  let next = 0;

  const inOrder = (): Mounted[] => Array.from(root()?.querySelectorAll<HTMLElement>('.knote-component') ?? []).flatMap((block) => mounted.get(block) ?? []);
  const groups = () => examGroups(inOrder().map((item) => ({ item, get data() { return item.state.data; } })));
  function write(item: Mounted, data: ComponentData): void {
    const { type, ...fields } = data;
    void type;
    item.block.dataset.knoteData = JSON.stringify(fields);
    item.state.data = data;
  }
  function relate(): void {
    const places = new Map<Mounted, ExamPlace>();
    for (const { exam, questions } of groups()) {
      const all = questions.map(({ data }) => data as QuestionData);
      const summary: ExamSummary = { count: all.length, answered: all.filter(isAnswered).length, points: all.reduce((sum, question) => sum + worthOf(question), 0), results: all.map((question) => question.result?.state ?? 'pending') };
      if (JSON.stringify(exam.item.state.summary) !== JSON.stringify(summary)) exam.item.state.summary = summary;
      questions.forEach(({ item }, index) => places.set(item, { state: (exam.data as ExamData).state ?? 'open', number: index + 1 }));
    }
    for (const item of mounted.values()) if (JSON.stringify(item.state.place) !== JSON.stringify(places.get(item))) item.state.place = places.get(item);
  }
  function changed(item: Mounted, data: ComponentData, group = ''): void {
    write(item, data);
    // A question judged by hand changes the mark of its exam.
    const place = isQuestion(data) ? groups().find(({ questions }) => questions.some((question) => question.item === item)) : undefined;
    if (place && ((place.exam.data as ExamData).state ?? 'open') !== 'open') write(place.exam.item, examAfter(place.exam.data as ExamData, place.questions.map((question) => question.data as QuestionData)));
    relate();
    options.changed?.(group && `${item.id}-${group}`);
  }
  function whole(item: Mounted, question: (data: QuestionData) => QuestionData, exam: (data: ExamData, questions: QuestionData[]) => ExamData): void {
    const group = groups().find((candidate) => candidate.exam.item === item);
    if (!group) return;
    const questions = group.questions.map(({ item: target, data }) => { const result = question(data as QuestionData); write(target, result); return result; });
    write(item, exam(item.state.data as ExamData, questions));
    relate();
    options.changed?.('');
  }

  return {
    mount(): void {
      const container = root();
      for (const [block, item] of mounted) if (!container?.contains(block)) { item.app.unmount(); mounted.delete(block); }
      container?.querySelectorAll<HTMLElement>('.knote-component').forEach((block) => {
        if (mounted.has(block)) return;
        const data = readComponent(block.dataset.knoteComponent, block.dataset.knoteData);
        if (!data) return;
        block.replaceChildren();
        block.contentEditable = 'false';
        const id = `component-${options.id}-${++next}`;
        const state: Mounted['state'] = shallowReactive({ data, place: undefined, summary: undefined });
        const view: Mounted['view'] = {};
        const app = createApp({ render: () => h(ComponentBlock, {
          ref: (instance: unknown) => { view.edit = (instance as { edit?: () => void } | null)?.edit; },
          id, data: state.data, readonly: options.readonly, token: options.token, place: state.place, summary: state.summary,
          onChange: (value: ComponentData, group?: string) => changed(item, value, group),
          onGrade: () => whole(item, (question) => ({ ...question, result: question.result ?? gradeQuestion(question) }), examAfter),
          // What was already right stays right when only the mistakes are repeated.
          onRetry: (failed?: boolean) => whole(item, (question) => failed && question.result?.state === 'right' ? question : clearQuestion(question), clearExam),
        }) });
        const item: Mounted = { id, block, app, state, view };
        mounted.set(block, item);
        app.mount(block);
      });
      if (mounted.size) relate();
    },
    /** Shows an edit made elsewhere. */
    follow(block: HTMLElement): void {
      const item = mounted.get(block);
      const data = item && readComponent(block.dataset.knoteComponent, block.dataset.knoteData);
      if (item && data) { item.state.data = data; relate(); }
    },
    edit(block: HTMLElement): void { mounted.get(block)?.view.edit?.(); },
    unmount(): void { mounted.forEach(({ app }) => app.unmount()); mounted.clear(); },
  };
}
export type ComponentHost = ReturnType<typeof componentHost>;
