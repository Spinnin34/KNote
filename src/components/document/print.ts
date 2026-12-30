import { lineHtml, tableBlockHtml, textHtml } from '@/components/block-editor/content';
import { escapeAttribute } from '@/domain/components/block';
import { blanksOf, calculate, componentText, type ComponentData, type Piece } from '@/domain/components/catalog';
import { examMark, shuffled, worthOf, type ExamData, type QuestionData } from '@/domain/components/exam';

type Item = Record<string, string | number | boolean | string[] | undefined>;
const line = (value: unknown) => lineHtml(String(value ?? ''));
const escaped = (value: unknown) => escapeAttribute(String(value ?? ''));
const paragraph = (html: string) => html ? `<p>${html}</p>` : '';
const strong = (value: unknown) => value ? `<strong>${line(value)}</strong>` : '';
const image = (source: unknown) => typeof source === 'string' && source ? `<img alt="" ${source.startsWith('knote-asset:') ? `data-asset-id="${source.slice(12).replace(/[^\w-]/g, '')}" src=""` : `src="${escaped(source)}"`}>` : '';
const list = (items: readonly string[], tag = 'ul') => items.length ? `<${tag}>${items.map((item) => `<li>${item}</li>`).join('')}</${tag}>` : '';
const RULE = '_'.repeat(60);
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

function questionHtml(question: QuestionData, number?: number): string {
  const { kind = 'single', result } = question;
  const graded = result && result.state !== 'pending';
  const head = (text: string) => paragraph(`<strong>${number ? `${number}. ` : ''}${text}</strong> <em>(${graded ? `${result.points} / ` : ''}${worthOf(question)} ${worthOf(question) === 1 ? 'punto' : 'puntos'})</em>`);
  const answers = question.answers ?? [];
  let body: string;
  if (kind === 'blanks') {
    const { parts, gaps } = blanksOf(question.text ?? '');
    body = head(parts.map((part, index) => line(part) + (index < gaps.length ? answers[index] ? `<u>${line(answers[index])}</u>` : '____________' : '')).join(''));
  } else body = head(line(question.text));
  body += image(question.image);
  if (kind === 'single' || kind === 'multiple') body += (question.options ?? []).map((option) => paragraph(`${option.chosen ? '[x]' : '[ ]'} ${line(option.text)}${graded && option.correct ? ' <strong>(correcta)</strong>' : ''}`)).join('');
  else if (kind === 'boolean') body += paragraph(`${question.answer === 'true' ? '[x]' : '[ ]'} Verdadero&nbsp;&nbsp;&nbsp;&nbsp;${question.answer === 'false' ? '[x]' : '[ ]'} Falso`);
  else if (kind === 'match') {
    const partners = shuffled([...new Set((question.pairs ?? []).map((pair) => pair.right ?? ''))]);
    body += tableBlockHtml({ caption: '', headers: ['', ''], headerless: true, rows: (question.pairs ?? []).map((pair, index) => [`${index + 1}. ${pair.left} → ${answers[index] || '______'}`, partners[index] ? `${LETTERS[index]}) ${partners[index]}` : '']) });
  } else if (kind === 'order') body += (answers.length ? answers : shuffled(question.sequence ?? [])).map((item, index) => paragraph(`${answers.length ? `${index + 1}.` : '____'} ${line(item)}`)).join('');
  else if (kind === 'long') body += question.answer ? textHtml(question.answer) : paragraph(RULE).repeat(5);
  else if (kind !== 'blanks') body += paragraph(`${question.answer ? line(question.answer) : RULE.slice(0, 32)} ${line(question.unit)}`);
  if (result?.feedback) body += textHtml(result.feedback);
  if (graded && question.explanation) body += textHtml(question.explanation);
  return body;
}
function piecesHtml(pieces: readonly Piece[]): string {
  return pieces.map((piece) => piece.children ? piecesHtml(piece.children) : piece.piece === 'image' ? image(piece.image) : piece.piece === 'divider' ? '<hr>' : piece.piece === 'text' ? textHtml(piece.text ?? '')
    : piece.piece === 'bar' ? paragraph(`${line(piece.text)} ${piece.value ?? 0} / ${piece.max ?? 100}`) : piece.text ? paragraph(['title', 'value'].includes(piece.piece) ? strong(piece.text) : line(piece.text)) : '').join('');
}

/** The same content on paper: ordinary headings, lists and tables that any export understands. */
export function componentPrintHtml(data: ComponentData, number?: number): string {
  const items = (Array.isArray(data.items) ? data.items : []) as Item[];
  const title = data.title ? paragraph(strong(data.title)) : '';
  const both = (item: Item) => `${strong(item.title)}${item.text ? textHtml(String(item.text)) : ''}`;
  switch (data.type) {
    case 'question': return questionHtml(data as QuestionData, number);
    case 'exam': {
      const mark = examMark(data as ExamData);
      return `<h2>${line(data.title)}</h2>${paragraph([data.subject, data.minutes && `${data.minutes} minutos`, mark !== null && `Nota: ${mark} de ${data.scale ?? 10}`].filter(Boolean).map(line).join(' · '))}${textHtml(String(data.text ?? ''))}${mark === null ? paragraph(`Nombre: ${RULE.slice(0, 34)}  Fecha: ${RULE.slice(0, 14)}`) : textHtml(String(data.feedback ?? ''))}`;
    }
    case 'steps': return title + list(items.map((item) => (data.style === 'checks' ? item.done ? '[x] ' : '[ ] ' : '') + both(item)), 'ol');
    case 'timeline': return title + list(items.map((item) => `${item.date ? `<em>${line(item.date)}</em> · ` : ''}${both(item)}`));
    case 'compare': return title + tableBlockHtml({ caption: '', headers: items.map((item) => String(item.title ?? '')), rows: Array.from({ length: Math.max(1, ...items.map((item) => (item.points as string[] | undefined)?.length ?? 0)) }, (_, row) => items.map((item) => (item.points as string[] | undefined)?.[row] ?? '')) });
    case 'banner': return `<h2>${line(data.title)}</h2>${paragraph(line(data.label))}${textHtml(String(data.text ?? ''))}${image(data.image)}`;
    case 'quote': return `<blockquote>${textHtml(String(data.text ?? ''))}${paragraph([data.author, data.role].filter(Boolean).map(line).join(' · '))}</blockquote>`;
    case 'bookmark': case 'video': return paragraph(`<a href="${escaped(data.url)}">${line(data.title || data.url)}</a>`) + textHtml(String(data.text ?? ''));
    case 'schedule': {
      const days = [...new Set(items.map((item) => String(item.day ?? '')))];
      const times = [...new Set(items.map((item) => String(item.time ?? '')))].sort((left, right) => left.localeCompare(right, 'es', { numeric: true }));
      return title + tableBlockHtml({ caption: '', headers: ['', ...days], rows: times.map((time) => [time, ...days.map((day) => items.filter((item) => item.day === day && item.time === time).map((item) => [item.title, item.text].filter(Boolean).join(' · ')).join('\n'))]) });
    }
    case 'chart': case 'stats': case 'progress': case 'funnel': case 'rating': {
      const value = (item: Item) => data.type === 'chart' || data.type === 'funnel' ? `${item.value} ${data.unit ?? ''}` : data.type === 'rating' ? `${item.value ?? 0} de 5` : data.type === 'progress' ? `${item.value ?? 0}${item.max ? ` / ${item.max}` : item.unit ? '' : ' %'} ${item.unit ?? ''}` : `${item.value ?? ''} ${item.change ?? ''}`;
      return tableBlockHtml({ caption: String(data.title ?? ''), headers: ['', ''], headerless: true, rows: items.map((item) => [String(item.title ?? ''), value(item).trim()]) });
    }
    case 'pricing': return title + items.map((item) => `${paragraph(`${strong(item.title)} · ${line([item.price, item.period].filter(Boolean).join(' '))}`)}${item.text ? textHtml(String(item.text)) : ''}${list(((item.points as string[] | undefined) ?? []).map(line))}`).join('');
    case 'gallery': return title + items.map((item) => image(item.image) + paragraph(line(item.title))).join('');
    case 'beforeafter': return title + paragraph(line(data.beforeLabel ?? 'Antes')) + image(data.before) + paragraph(line(data.afterLabel ?? 'Después')) + image(data.after);
    case 'people': return title + list(items.map((item) => `${strong(item.title)}${item.role ? ` · ${line(item.role)}` : ''}${item.text ? textHtml(String(item.text)) : ''}`));
    case 'flow': return title + list(items.map(both), 'ol');
    case 'mindmap': return title + `<pre>${escaped(data.text)}</pre>`;
    case 'matrix': return title + tableBlockHtml({ caption: '', headers: ['', ''], headerless: true, rows: Array.from({ length: Math.ceil(items.length / 2) }, (_, row) => [0, 1].map((column) => { const item = items[row * 2 + column]; return item ? [item.title, ...((item.points as string[] | undefined) ?? []).map((point) => `· ${point}`)].join('\n') : ''; })) });
    case 'gantt': return tableBlockHtml({ caption: String(data.title ?? ''), headers: ['Tarea', 'Empieza', 'Termina'], rows: items.map((item) => [String(item.title ?? ''), String(item.start ?? ''), String(item.end ?? item.start ?? '')]) });
    case 'habits': { const days = (data.days as string[] | undefined) ?? ['L', 'M', 'X', 'J', 'V', 'S', 'D']; return title + tableBlockHtml({ caption: '', headers: ['', ...days.slice(0, 15)], rows: items.map((item) => [String(item.title ?? ''), ...days.slice(0, 15).map((_, at) => (item.done as string[] | undefined)?.includes(String(at + 1)) ? 'x' : '')]), columnWidths: [30, ...days.slice(0, 15).map(() => 70 / Math.min(15, days.length))] }); }
    case 'calculator': return title + tableBlockHtml({ caption: '', headers: ['', ''], headerless: true, rows: [...items.map((item) => [String(item.title ?? ''), `${item.value ?? 0} ${item.unit ?? ''}`.trim()]), ...calculate(data).map((result) => [result.title, result.text])] });
    case 'counter': return paragraph(`${strong(data.title)}: ${line(`${data.value ?? 0}${data.goal ? ` de ${data.goal}` : ''} ${data.unit ?? ''}`.trim())}`);
    case 'timer': return paragraph(`${strong(data.title)}: ${data.minutes ?? 25} min`);
    case 'shortcuts': return title + list(items.map((item) => `${line(item.title)}: <strong>${line(item.keys)}</strong>`));
    case 'sources': return title + list(items.map((item) => `${line([item.author, item.year && `(${item.year})`].filter(Boolean).join(' '))} ${item.url ? `<a href="${escaped(item.url)}">${line(item.title)}</a>` : strong(item.title)}${item.text ? textHtml(String(item.text)) : ''}`), 'ol');
    case 'flashcards': return title + tableBlockHtml({ caption: '', headers: ['Pregunta', 'Respuesta'], rows: items.map((item) => [String(item.front ?? ''), String(item.back ?? '')]) });
    case 'tree': return title + `<pre>${escaped(data.text)}</pre>`;
    case 'buttons': return list(items.map((item) => `<a href="${escaped(item.url)}">${line(item.title)}</a>`));
    case 'field': return paragraph(`<strong>${line(data.title)}:</strong> ${data.kind === 'check' ? data.value === 'true' ? '[x]' : '[ ]' : data.value ? line(data.value) : RULE.slice(0, 32)}`);
    case 'custom': return piecesHtml((data.content as Piece[] | undefined) ?? []);
    case 'cards': case 'tabs': case 'glossary': case 'faq': return title + items.map((item) => `${image(item.image)}${paragraph(strong(item.title))}${textHtml(String(item.text ?? ''))}`).join('');
    case 'swatches': return title + list(items.map((item) => `${strong(item.title)} ${line(item.color)}`));
    case 'badges': return paragraph(items.map((item) => `${line(item.title)}${item.value ? `: ${strong(item.value)}` : ''}`).join(' · '));
    case 'countdown': return paragraph(`${strong(data.title)}: ${line(data.date)}`);
    default: return componentText(data).split('\n').map((text) => paragraph(line(text))).join('');
  }
}
