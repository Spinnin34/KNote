import { BOARD_STATUSES, TASK_PRIORITIES } from '../../src/domain/workspace/constants.js';
import { PASTEL_TONES, STRONG_TONES } from '../../src/domain/database/properties.js';
import { KIT_BASES, KIT_PIECES } from '../../src/domain/database/kit.js';
import { FILTER_OPERATORS, SUMMARY_KINDS } from '../../src/domain/database/views.js';
import { PAGE_ICON_IDS } from '../../src/domain/workspace/page-icon-ids.js';
import { PIECES } from '../../src/domain/components/catalog.js';
import { TABLE_LOOKS } from '../../src/domain/components/table-style.js';
import { HEADS } from './board.js';
import { CHECKPOINTS } from './checkpoints.js';
import { componentReference } from './components.js';
import { FIGURE_NAMES } from './figures.js';
import { CALLOUT_ICONS } from './markdown.js';
import { HISTORY_PER_PAGE, type Access } from './store.js';

/**
 * The manual agents read before doing something they are not sure about.
 * Every block marked «json tool_name» is a real call: guide.spec.ts runs them all, so an example that stops working fails the tests.
 */
export interface GuideTopic { title: string; about: string; access: Access; text: string }

const topics = {
  start: {
    title: 'How KNote works', about: 'Page types and which one to choose, ids, revisions, permissions and the usual way of working. Read it first.', access: 'read',
    text: `
## What a workspace is

A tree of pages. Only folders contain other pages. Apart from the tree there is a short "Today" list on the home page, and pages that other people share with the user.

| type | What it is | Filled with |
| --- | --- | --- |
| folder | Groups pages | other pages |
| doc | Rich document: notes, minutes, plans, wikis | \`content\` in Markdown |
| tasks | Simple checklist | \`entries\` |
| board | Kanban with its own columns, limits and totals | \`entries\` |
| database | Anything with the same data per item: prices, stock, clients, expenses, collections. Seen as table, board, gallery, list, calendar, chart or dashboard | \`fields\` and \`entries\` |
| calendar | A table that opens as a calendar, with its entries on their day and a second tab as a table | \`entries\` with \`due\` |
| whiteboard | Free drawing and diagrams | \`shapes\` |
| code | One Python script the user can run | \`content\` with the source |

How to choose: text to read → doc. Things to do → tasks, or board if they go through stages. Many items with the same data → database. Results, benchmarks or figures to compare → database with charts. Things that happen on a day → calendar. Relations between things → whiteboard. A few checkboxes inside a text → a doc with \`- [ ]\`.

## The usual way of working

1. Find out what exists: get_workspace for the whole tree, search for words anywhere (fetch returns a result complete, with its address to cite it), list_pages to filter, query_tasks for tasks of any page.
2. Read before changing: read_page gives the content and its \`revision\`. If \`next\` is not null there is more: call again with that number as \`offset\`.
3. Change only what is needed. Prefer editing an existing page to creating a similar one.
4. Tell the user what changed and where. Edits return \`undoWith\`, which restore_version accepts.

Do related things in one call: create_pages takes 50 pages with their contents, and most tools accept lists.

## Ids and revisions

- Ids are opaque: take them from an answer, never build them. Pages shared by others start with "shared-".
- \`revision\` counts the changes of a page. Passing it makes the edit fail if someone changed the page meanwhile, instead of overwriting them. Block numbers only mean something for the revision they were read with.

## What this connection may do

get_workspace says it in \`access\`: "read" looks, "edit" also creates, changes and deletes, "full" also publishes and invites. "create" is an old key that only creates pages at the root. If a tool is missing, the user can connect the application again choosing more, or issue another key in Mi espacio → Tu cuenta → Conexiones MCP. get_profile says whose account it is.

Nobody can reach the desktop vault, guest notes that were never synchronised, or run Python through this connection.`,
  },
  documents: {
    title: 'Writing and editing documents', about: 'All the Markdown KNote understands, and how to edit by blocks without touching the rest.', access: 'read',
    text: `
## Markdown

Usual: \`#\` to \`####\` headings, **bold**, *italic*, ~~strike~~, \`code\`, [links](https://example.com), lists (also nested), \`- [ ]\` and \`- [x]\` tasks, > quotes, --- lines, tables, and code blocks with their language. The title is a field of the page: do not repeat it as a first heading.

Only in KNote:

| Write | To get |
| --- | --- |
| ==text== | highlight; <mark color="#ffec99">text</mark> picks the colour |
| ++text++ | underline |
| <span style="font-size:18pt;color:#e03131">text</span> | size and colour of the text |
| [text](https://example.com){#338ced} | a link with a colour of its own. Without it, red |

An image at half the width, with a caption: \`![description|50](https://… "caption")\`.

### Links

- They go to a web, \`mailto:\`, \`tel:\` or a page of KNote, \`[text](#page-id)\`, which opens in the same place. \`example.com\` and an e-mail are completed by themselves. Relative addresses such as \`/docs/a.md\` lead nowhere here: write them whole.
- They are red. Leave them so unless the colour means something or the user asks; then put it right after the link, as above, also in tables and in the texts of components. Inside a coloured \`<span>\` they take its colour.
- To link pages that you create in the same call, give each one a \`key\` and use \`#key\`, also in the \`url\` of a component. The order does not matter.
- To correct only the address of a link, use replace_text with the old address in \`find\` and the new one in \`replacement\`.
- The answer brings \`notes\` when a link could not be understood or its page does not exist. Fix it before finishing.

\`\`\`json create_pages
{ "pages": [
  { "title": "Proyecto", "key": "inicio", "content": "Empieza por el [plan](#plan) o mira la [web](https://example.com){#338ced}." },
  { "title": "Plan", "key": "plan", "content": "Volver al [proyecto](#inicio)." }
] }
\`\`\`

Blocks open with ::: and always close with a line that is only \`:::\`, except the last two:

\`\`\`markdown
:::callout idea #ffec99
A notice. Icon and colour are optional; "plain" leaves the icon out.
:::

:::toggle Title of a section that opens and closes
Any block inside. Write "+ Title" to leave it open.
:::

:::columns 2
:::column
Left
:::column
Right
:::

:::definition Term
What it means.
:::

:::table Name of the table
| A | B |
| --- | --- |
| 1 | 2 |
:::

$$
E = mc^2
$$

:::toc
:::page-break
\`\`\`

- Callout icons: ${CALLOUT_ICONS.join(', ')}. Colours are always #rrggbb.
- \`> [!NOTE]\`, TIP, IMPORTANT, WARNING and CAUTION also become callouts.
- Callouts, quotes and definitions hold lines of text, not other blocks. Toggles and columns (2 to 5) hold anything.
- Steps, cards, figures, small charts, timetables, exams and other components are also blocks of this kind: read the components topic.
- Tables take a look: see «Tables with style» below.
- A table inside a document takes up to 16 columns and 200 rows. For more, or to sort and filter, create a database page.

## Tables with style

After the name of the table goes a JSON object, in the same line. Every option can be left out:

| Option | Value |
| --- | --- |
| style | ${Object.keys(TABLE_LOOKS).join(', ')} (grid if left out) |
| color | #rrggbb: the header and the lines take that colour |
| rows, columns | colour of whole rows or columns by number, from 1 and without counting the header: \`{"2":"#ffc9a3"}\` |
| cells | colour of single cells, as "row,column": \`{"1,3":"#b2f2bb"}\` |
| firstColumn, totals, compact | true: first column as headings, last row as totals, tighter rows |
| widths, width | relative width of each column, \`[2,1,1]\`; percentage of the page |

Align columns with \`:---:\` and \`---:\` (numbers to the right). Cells take **bold**, \`code\`, highlights and [links](https://example.com), also to pages, \`[text](#page-id)\`, and with a colour of their own, \`[text](https://example.com){#338ced}\`.

\`\`\`json edit_content
{ "id": "DOC_ID", "steps": [{ "op": "append", "markdown": ":::table Planes {\\"style\\":\\"zebra\\",\\"color\\":\\"#338ced\\",\\"totals\\":true,\\"cells\\":{\\"2,2\\":\\"#b2f2bb\\"}}\\n| Plan | Precio |\\n| --- | ---: |\\n| [Básico](https://example.com) | 5 € |\\n| Pro | 12 € |\\n| Total | 17 € |\\n:::" }] }
\`\`\`

Use one colour for the table and paint only the cells that mean something. To change the look later, read the block and replace it with other options.

## Creating

\`\`\`json create_pages
{ "pages": [{ "type": "doc", "title": "Reunión del lunes", "icon": "people", "content": "**Asisten:** Ana y Leo\\n\\n:::callout check #b2f2bb\\nSe aprueba el presupuesto.\\n:::\\n\\n## Pendiente\\n\\n- [ ] Enviar el acta" }] }
\`\`\`

## Editing by blocks

read_page numbers the top-level blocks: a paragraph, a whole list, a table or a callout is one block each. Steps run in order and the numbers are always those of read_page, also after inserting or deleting in the same call.

| op | Needs | Does |
| --- | --- | --- |
| append, prepend | markdown | adds at the end or the beginning |
| insert_after | after, markdown | adds below block \`after\` |
| replace | from, to?, markdown | swaps those blocks for new ones |
| delete | from, to? | removes them |
| move | from, to?, after | takes them below \`after\` (0 = beginning) |
| replace_text | find, replacement, all? | changes words and keeps their formatting |
| set | markdown | rewrites everything: only when asked to |

insert_after, replace, delete and move also need \`revision\`.

\`\`\`json edit_content
{ "id": "DOC_ID", "revision": 1, "steps": [
  { "op": "replace", "from": 2, "markdown": "Un párrafo **nuevo**." },
  { "op": "insert_after", "after": 3, "markdown": "## Siguiente\\n\\n- [ ] Revisar" },
  { "op": "delete", "from": 1 }
] }
\`\`\`

To fix a word, or to add at the end, you need neither numbers nor revision:

\`\`\`json edit_content
{ "id": "DOC_ID", "steps": [{ "op": "replace_text", "find": "Tercero", "replacement": "Último", "all": true }, { "op": "append", "markdown": "Añadido al final." }] }
\`\`\`

- replace_text looks for visible text, without Markdown marks, inside a single block.
- A component is one block. To change part of it without writing it again, use update_components.
- To tick a checkbox, replace the block of its list with the same list and \`[x]\`.
- Replacing a block loses formatting you do not write again. Copy it from read_page and change only what you need.`,
  },
  components: {
    title: 'Components of documents', about: 'The kit: steps, timelines, cards, comparisons, tabs, figures, small charts, timetables, buttons, flashcards, fields to fill in and your own designs. How to write them, change them and read what the user put in them.', access: 'read',
    text: `
A component is a block of a document that is drawn from data. The user edits it with a form, and you with JSON:

\`\`\`markdown
:::steps Cómo instalarlo
{
  "style": "checks",
  "items": [
    { "title": "Descarga", "text": "Desde la [web](https://example.com)." },
    { "title": "Ábrelo" }
  ]
}
:::
\`\`\`

- What follows the name is its \`title\`. A component that is only a list can carry just the list: \`:::stats\`, \`[ … ]\`, \`:::\`.
- The JSON must be strict: double quotes, no comments, \`\\n\` for line breaks. Any mistake is refused with what is wrong and where.
- Texts take Markdown (bold, lists, and links with their colour, \`[text](https://example.com){#338ced}\`), titles are one line. \`url\` takes https, mailto:, tel: or #page-id. \`icon\` takes the names listed in the organising topic. \`image\` takes https or knote-asset:<id>.
- They work inside toggles, columns and the descriptions of tasks, and come out in PDF and in published pages.

## Which one

| To say | Use |
| --- | --- |
| how to do something | steps |
| when things happened | timeline |
| several ideas of the same weight | cards |
| for and against, before and after | compare |
| the same thing in several versions | tabs |
| plans, rates or packages | pricing |
| pictures | gallery, or beforeafter for two of the same thing |
| who is who | people |
| what leads to what | flow; with branches or loops, a whiteboard |
| an idea and what comes out of it, a summary to study | mindmap |
| SWOT, urgent and important | matrix |
| figures that matter | stats, progress, or chart if they are compared |
| when each part of a project is done | gantt |
| how many go on from stage to stage | funnel |
| "how much would it be if…" | calculator |
| something to count or to do every day | counter, habits |
| a week of classes or shifts | schedule |
| something to learn by heart | flashcards; glossary to look terms up |
| time to concentrate | timer |
| where the information comes from | sources |
| something the user has to fill in | field |
| a test | exam and question: read the exams topic |
| something none of them does | custom |

A good document mixes them with text: open with a banner or a callout, one component per section, and never two of the same kind in a row. Leave \`color\` out unless it means something: KNote is black, white and red, and colour stands out only when there is little of it.

## All of them

An asterisk marks what is required.

${componentReference((shape) => !['exam', 'question', 'custom'].includes(shape.id))}

\`\`\`json create_pages
{ "pages": [{ "type": "doc", "title": "Informe de marzo", "content": ":::banner\\n{ \\"label\\": \\"Marzo\\", \\"title\\": \\"Un buen mes\\", \\"text\\": \\"Lo que ha cambiado y lo que viene.\\" }\\n:::\\n\\n:::stats\\n[{ \\"title\\": \\"Ventas\\", \\"value\\": \\"1.240 €\\", \\"change\\": \\"+12 %\\", \\"trend\\": \\"up\\" }, { \\"title\\": \\"Bajas\\", \\"value\\": \\"14\\", \\"change\\": \\"+2\\", \\"trend\\": \\"down\\" }]\\n:::\\n\\n## Próximos pasos\\n\\n:::timeline\\n[{ \\"date\\": \\"Abril\\", \\"title\\": \\"Nueva web\\" }, { \\"date\\": \\"Mayo\\", \\"title\\": \\"Campaña\\", \\"text\\": \\"Con **dos** socios.\\" }]\\n:::" }] }
\`\`\`

## Your own design

custom puts pieces inside pieces. Each one has \`piece\` and what it needs:

${Object.entries(PIECES).map(([piece, about]) => `- \`${piece}\`: ${about}`).join('\n')}

They take \`text\`, \`icon\`, \`color\`, \`image\`, \`url\`, \`value\`, \`max\`, \`columns\` (grid), \`grow\` (share of the free width inside a row), \`size\` small, medium or large, \`align\` start, center, end or between, and \`children\` for row, column, grid and box. Up to 200 pieces and 6 levels.

\`\`\`json edit_content
{ "id": "DOC_ID", "steps": [{ "op": "append", "markdown": ":::custom\\n{ \\"content\\": [{ \\"piece\\": \\"box\\", \\"children\\": [{ \\"piece\\": \\"row\\", \\"align\\": \\"between\\", \\"children\\": [{ \\"piece\\": \\"column\\", \\"children\\": [{ \\"piece\\": \\"label\\", \\"text\\": \\"Plan Pro\\" }, { \\"piece\\": \\"value\\", \\"text\\": \\"12 €\\" }] }, { \\"piece\\": \\"badge\\", \\"text\\": \\"Recomendado\\", \\"color\\": \\"#46c481\\" }] }, { \\"piece\\": \\"bar\\", \\"value\\": 60 }, { \\"piece\\": \\"button\\", \\"text\\": \\"Ver más\\", \\"url\\": \\"https://example.com\\" }] }] }\\n:::" }] }
\`\`\`

Design it as the rest of the app: one box, a title, little text, and one thing that stands out. Prefer a ready component when there is one.

## Changing them

read_components gives them numbered, with their data and the \`revision\`. update_components changes only what you name:

\`\`\`json update_components
{ "id": "EXAM_ID", "revision": 1, "changes": [
  { "number": 1, "set": { "minutes": 45, "text": "Sin apuntes." } },
  { "number": 2, "items": [{ "op": "add", "item": { "text": "1799" } }, { "op": "set", "at": 2, "item": { "text": "1814" } }] }
] }
\`\`\`

\`set\` changes fields (null removes one). \`items\` works on its list one by one: add, set, remove, move. \`type\` instead of \`number\` changes every component of a kind, for example their colour. To add, move or delete whole components, use edit_content with their block.

## Reading what the user put

Steps with checks, ratings, flashcards, fields and questions keep what the user does with them. read_components returns it, for example \`{ "type": "field", "title": "Cómo ha ido el día", "value": "Bien" }\`: that makes a document a form, a survey or a journal you can read later.

\`\`\`json read_components
{ "id": "EXAM_ID", "type": "question" }
\`\`\``,
  },
  exams: {
    title: 'Exams, tests and study', about: 'Writing an exam the user answers in the document, correcting it with grade_exam, and preparing study material.', access: 'read',
    text: `
An exam is a document with one \`:::exam\` block and a \`:::question\` block for each question below it, up to the next exam. The user answers there, hands it in and sees the mark. Texts and headings can go between questions.

${componentReference((shape) => ['exam', 'question'].includes(shape.id))}

## Kinds of question

| kind | You write | Corrected |
| --- | --- | --- |
| single, multiple | \`options\` with \`"correct": true\` on the right ones | by itself; in multiple, wrong choices take away |
| boolean | \`correct\`: true or false | by itself |
| short | \`accept\`: every spelling that is right. Accents, capitals and signs do not matter | by itself; without \`accept\`, you read it |
| number | \`accept\` and, if it may vary, \`tolerance\` and \`unit\` | by itself |
| blanks | gaps in the text: \`El [[ADN|ácido desoxirribonucleico]] está en el [[núcleo]]\` | by itself, gap by gap |
| match | \`pairs\`; they are shown mixed | by itself, pair by pair |
| order | \`sequence\` in the right order; it is shown mixed | by itself, by position |
| long | \`model\`: what a good answer says | you read it |

## Writing a good one

1. If the user studies from a page of theirs, read it first and ask only about what is there. If they gave no level or length, 10 questions of mixed kinds are fine: do not ask, say what you assumed.
2. Go from easy to hard, give more \`points\` to what takes longer, and write wrong options that someone could believe. Never "todas las anteriores".
3. Every question carries \`explanation\` (or \`model\` in the long ones): it is what teaches when it is corrected. \`hint\` only helps, it does not give the answer.
4. Do not write the solutions in the text of the document or in the chat.

\`\`\`json create_pages
{ "pages": [{ "type": "doc", "title": "Examen: la célula", "icon": "award", "content": ":::exam La célula\\n{ \\"subject\\": \\"Biología\\", \\"text\\": \\"Lee bien cada pregunta.\\", \\"minutes\\": 20 }\\n:::\\n\\n:::question\\n{ \\"text\\": \\"¿Dónde está el ADN?\\", \\"options\\": [{ \\"text\\": \\"Núcleo\\", \\"correct\\": true }, { \\"text\\": \\"Membrana\\" }], \\"explanation\\": \\"En las eucariotas está en el núcleo.\\" }\\n:::\\n\\n:::question\\n{ \\"kind\\": \\"blanks\\", \\"text\\": \\"La [[mitocondria]] produce la energía.\\", \\"points\\": 2 }\\n:::\\n\\n:::question\\n{ \\"kind\\": \\"long\\", \\"text\\": \\"Explica la mitosis.\\", \\"points\\": 3, \\"model\\": \\"Las cuatro fases y que salen dos células iguales.\\" }\\n:::" }] }
\`\`\`

## Correcting

When the user says "corrige el examen": find the page, and call grade_exam. It corrects the closed questions and returns the open ones in \`toRead\`, with the answer and the model.

\`\`\`json grade_exam
{ "id": "EXAM_ID" }
\`\`\`

Read those answers and call it again with their marks. Judge the ideas, not the wording; partial points are fine; the feedback says what was good and what was missing, in one or two sentences.

\`\`\`json grade_exam
{ "id": "EXAM_ID", "revision": 1, "marks": [{ "number": 3, "points": 1.5, "feedback": "Bien la crisis; faltan las ideas ilustradas." }], "feedback": "Repasa las causas." }
\`\`\`

- Then tell the user the mark, what failed and what to review. Offering flashcards or another exam about what failed is a good next step.
- \`marks\` also overrides an automatic correction that was too strict. \`reset: true\` clears it to repeat it.
- To look at the answers without correcting, use read_components: each answered question carries \`check\`.
- An exam with nothing answered is not corrected.
- A published exam does not show its solutions.

## Studying

flashcards for vocabulary and definitions, blanks for texts, tabs to compare, and single questions without an \`:::exam\` above to check each section of a lesson: those are corrected one by one.`,
  },
  tasks: {
    title: 'Tasks, boards and tables', about: 'Entries and their properties, custom fields, subtasks, views, filters and the Today list.', access: 'read',
    text: `
tasks, board and database pages hold the same thing: entries. Everything here works on the three of them, except \`view\`, which is only for board and database. A calendar is a view of a board or a table, not a page of its own: \`"type": "calendar"\` in create_pages makes a table that opens as one, and any other gets it with addViews.

## An entry

- \`title\`: the only one required.
- \`status\`: ${BOARD_STATUSES.join(', ')}, or any status of the page by its name. \`done: true\` is the same as Hecho. Every status of the page means one of those three. \`column\` is another way to say it.
- \`priority\`: ${TASK_PRIORITIES.join(', ')}, unless the page has its own. To add or change statuses and priorities read the tables topic. \`due\`: YYYY-MM-DD, without a time (write the time in the title or a field).
- \`tags\`: up to 12. New ones are created by using them.
- \`fields\`: values of the custom properties by name. They must exist in the page. The tables topic lists the types and how to write each one.
- \`content\`: a description with the same Markdown as documents. \`subtasks\`: entries inside, up to 100.

\`\`\`json create_pages
{ "pages": [{ "type": "database", "title": "Gastos", "icon": "wallet",
  "fields": [{ "name": "Importe", "type": "number" }, { "name": "Pagado", "type": "checkbox" }],
  "entries": [{ "title": "Hotel", "due": "2027-03-01", "tags": ["Viaje"], "fields": { "Importe": 320.5, "Pagado": true } }] }] }
\`\`\`

## Changing them

\`\`\`json add_entries
{ "pageId": "BOARD_ID", "entries": [{ "title": "Preparar la demo", "priority": "Alta", "due": "2027-01-15", "subtasks": [{ "title": "Guion" }, { "title": "Datos de prueba" }] }] }
\`\`\`

update_entries changes only what you pass; null clears priority, due or a field. \`tags\` and \`content\` replace what was there.

\`\`\`json update_entries
{ "pageId": "BOARD_ID", "updates": [{ "id": "ENTRY_ID", "status": "En curso", "due": null }] }
\`\`\`

To change many alike, say which ones with \`where\` and what they get with \`set\`, instead of looking up ids:

\`\`\`json update_entries
{ "pageId": "BOARD_ID", "where": { "filters": [{ "property": "status", "operator": "is", "value": ["Por hacer", "En curso"] }, { "property": "due", "operator": "past" }] }, "set": { "priority": "Urgente" } }
\`\`\`

To bring in a list again without repeating rows, \`matchBy\` names the property that tells them apart: those that exist are updated and the rest are added.

\`\`\`json add_entries
{ "pageId": "BOARD_ID", "matchBy": "title", "entries": [{ "title": "A", "status": "Hecho" }, { "title": "Nueva" }] }
\`\`\`

- Subtasks have their own id and are updated in the same way.
- For a long description, use edit_content with \`entryId\` and the numbers of read_entry.
- move_entries reorders, nests (\`parentEntryId\`, null = back to the top) or takes entries to another page (\`toPageId\`). Between pages, only the fields with the same name and type on both keep their value.
- delete_entries removes entries with their subtasks. It can be undone.

## Tags

\`\`\`json update_database
{ "pageId": "BOARD_ID", "addTags": ["Diseño"], "tagColors": { "Diseño": "#9887ef" } }
\`\`\`

renameTags and deleteTags change them in every entry. For properties, columns and views, read the tables topic.

## Finding tasks

\`\`\`json query_tasks
{ "open": true, "dueTo": "2027-01-31", "priority": ["Alta", "Urgente"], "sort": "priority" }
\`\`\`

For overdue tasks, pass \`open\` and yesterday as \`dueTo\`. get_workspace gives today's date as \`serverDate\`.

## Today

A separate list on the home page, for the day. It is not linked to the entries of any page: completing one does not complete the other.

\`\`\`json update_today
{ "add": [{ "title": "Llamar al hotel", "group": "Viaje" }] }
\`\`\``,
  },
  tables: {
    title: 'Tables and boards in depth', about: 'Prices, choices, formulas, board columns, statuses, priorities, saved views, tabs, totals and the kit of pieces. Read it before creating or changing a board or table.', access: 'read',
    text: `
A board and a database are the same thing opened differently: both have properties, columns and views. Pick the shape from what the user wants to do with it, and leave it ready to use.

## Put it together from pieces

\`kit\` in create_pages builds the usual part in one go: properties, formulas, statuses, views and charts that go well together. It knows nothing about the subject, so name things after what the user has. Start from a base, from single pieces, or from both.

Bases: ${KIT_BASES.map((item) => `\`${item.id}\` (${item.pieces.join(', ')})`).join('; ')}.

Pieces: ${KIT_PIECES.map((item) => `\`${item.id}\` ${item.description.toLowerCase()}`).join('; ')}.

\`\`\`json create_pages
{ "pages": [{ "type": "database", "title": "Tienda", "icon": "package",
  "kit": { "base": "catalogo", "pieces": ["coste", "impuesto"], "item": "Producto", "names": { "categoria": ["Café", "Té"] } },
  "fields": [{ "name": "Origen", "type": "text" }],
  "entries": [{ "title": "Café de Colombia", "fields": { "Precio": 11.5, "Coste": 6, "IVA": 10, "Categoría": "Café", "Origen": "Huila" } }] }] }
\`\`\`

The answer names the properties and views it made. A page that exists takes pieces too, and keeps what it has:

\`\`\`json update_database
{ "pageId": "BOARD_ID", "kit": { "pieces": ["precio", "cantidad"] } }
\`\`\`

When the kit does not fit, leave it out and write \`fields\`, \`columns\` and \`views\` yourself: everything below works without it.

## Property types

| type | Value in \`fields\` | Settings |
| --- | --- | --- |
| text, email, phone, url | text | |
| number | 12.5 | decimals, unit ("ms", "kg") |
| currency | 19.99 | currency (EUR), decimals |
| percent, progress | 21 means 21 % (progress: 0 to 100) | decimals |
| rating | 0 to 5 | |
| checkbox | true or false | |
| select | "Café" | options: ["Café", { "name": "Té", "color": "#0aac23" }] |
| multiselect | ["Rojo", "Azul"] | options |
| date | "2027-03-01" | |
| image | https address, or knote-asset:<id> from upload_image, which also fills it with \`entryId\` and \`field\` | |
| formula | calculated, never written | formula, format (number, currency, percent), currency, decimals, unit |

- \`better: "higher"\` or \`"lower"\` on any figure says which end is good. Give it to everything that is compared: charts then put the best first and mark it.
- A choice that does not exist is created with a colour. Look at the existing options first to avoid near duplicates.
- status, priority, due, tags, title and content already exist: rename them with \`labels\` instead of creating copies.
- Colours are hex, always strong or pastel, never greyish: anything like #rrggbb works. Strong ones that go well together: ${STRONG_TONES.join(', ')}. Pastel: ${PASTEL_TONES.join(', ')}. Do not mix both kinds in the same list, and give each option a different one. In charts, strong ones are told apart better.

## Formulas

Properties in braces, by name: \`{Precio} * {Cantidad}\`. Operators: + - * / % ^ and & (joins text), comparisons = != < > <= >=. Values are separated by \`;\` and texts go in double quotes.

- si(condition; then; else), y(…), o(…), no(x), vacio(x)
- redondear(x; 2), abs(x), suma(…), media(…), min(…), max(…): over values of the same row, not over the column
- hoy(), dias(later; earlier), unir(…)

In a formula a percentage counts as a fraction: with IVA 21, \`{Precio} * (1 + {IVA})\` is right. A formula shown with format percent is multiplied by 100 in the same way: \`({Precio} - {Coste}) / {Precio}\`. If a value is missing the result is empty. Totals of a column are not formulas: use \`summaries\` or query_database.

## Everything in one call

\`\`\`json create_pages
{ "pages": [{ "type": "database", "title": "Pedidos", "icon": "package", "labels": { "title": "Pedido", "due": "Entrega" },
  "columns": [{ "name": "Nuevo", "color": "#9887ef" }, { "name": "Preparando", "color": "#e76624", "limit": 5 }, { "name": "Enviado", "color": "#338ced" }, { "name": "Entregado", "color": "#0aac23" }],
  "fields": [
    { "name": "Unidades", "type": "number" }, { "name": "Precio", "type": "currency", "currency": "EUR" },
    { "name": "Canal", "type": "select", "options": [{ "name": "Web", "color": "#338ced" }, { "name": "Tienda", "color": "#e76624" }] },
    { "name": "Total", "type": "formula", "formula": "{Unidades} * {Precio}", "format": "currency" } ],
  "entries": [
    { "title": "Pedido 101", "column": "Preparando", "due": "2027-02-03", "fields": { "Unidades": 3, "Precio": 19.9, "Canal": "Web" } },
    { "title": "Pedido 102", "column": "Entregado", "due": "2027-01-20", "fields": { "Unidades": 1, "Precio": 49, "Canal": "Tienda" } } ],
  "views": [
    { "name": "Pedidos", "type": "board", "groupBy": "column", "colorBy": "Canal", "measure": { "property": "Total", "kind": "sum" }, "properties": ["Total", "Canal", "due"] },
    { "name": "Detalle", "type": "table", "properties": ["column", "Canal", "Unidades", "Precio", "Total", "due"], "sorts": [{ "property": "due" }], "summaries": { "Total": "sum", "Unidades": "sum" } },
    { "name": "Ventas por canal", "type": "chart", "groupBy": "Canal", "measure": { "property": "Total", "kind": "sum" } },
    { "name": "Entregas", "type": "calendar", "dateBy": "due", "colorBy": "column" } ] }] }
\`\`\`

## Views

- **table**: many properties at once, totals with \`summaries\`, groups with \`groupBy\`.
- **board**: things that go through stages. Groups by column, or by any select, priority, tag or checkbox. \`measure\` adds up each column.
- **gallery**: things with a picture. \`cover\` is an image property; \`size\` small, medium or large.
- **list**: short and quick to read, with checkboxes. **calendar**: \`dateBy\` a date.
- **chart**: \`groupBy\` says each bar or point, \`measure\` its figure and \`chart\` how it is drawn. Read the charts topic.
- **dashboard**: several charts of the page together. \`charts\` names them, in order, and says how wide each one is.

\`properties\` is what is shown, in that order: two to four on cards, more in tables. The first view is the one that opens; \`activeView\` opens another. Every view shares the same rows, so do not copy rows to see them in another way.

Filters: ${FILTER_OPERATORS.join(', ')}. The date ones (today, this_week, this_month, next_7_days, past), empty and not_empty take no value. The value of a choice can be a list, and any of them counts: \`{ "property": "status", "operator": "is", "value": ["Por hacer", "En curso"] }\`. Text compares without accents. \`match: "any"\` is enough with one.

Totals: ${SUMMARY_KINDS.join(', ')}.

## Tabs

Each view is a tab, and you decide which there are and in what order.

- \`viewOrder\` puts them in order, by name. \`activeView\` is the one the user sees open.
- \`tab: false\` keeps a view without a tab; \`tab: true\` brings it back. Use it for charts that are seen in a dashboard.
- \`newName\` and \`icon\` change how the tab looks. deleteViews removes it, never the rows.
- The row of totals of a table only appears when the view has \`summaries\`. Add one only if it answers something, or if the user asks; \`"summaries": {}\` removes it.

\`\`\`json update_database
{ "pageId": "BOARD_ID", "updateViews": [{ "name": "Tablero", "newName": "Fases", "icon": "workflow" }], "viewOrder": ["Tabla", "Fases"], "activeView": "Fases" }
\`\`\`

## Statuses, priorities and options

\`choices\` changes any list of choices step by step: \`status\`, \`priority\`, or a select or multiselect by its name. What you do not mention stays, and entries keep their place.

\`\`\`json update_database
{ "pageId": "BOARD_ID", "choices": [
  { "property": "status", "add": [{ "name": "Bloqueado", "color": "#eb6263", "after": "En curso" }, "En revisión"], "update": [{ "name": "Por hacer", "newName": "Pendiente" }, { "name": "En curso", "limit": 3 }] },
  { "property": "priority", "add": [{ "name": "Crítica", "color": "#eb6263" }], "remove": [{ "name": "Baja", "moveTo": "Media" }] } ] }
\`\`\`

- \`set\` gives the whole list at once, to change the structure: what is left out disappears. Rename with \`formerName\`.
- \`remove\` with \`moveTo\` says where its entries go. \`order\` reorders.
- A status also has \`meaning\` (${BOARD_STATUSES.join(', ')}) and \`limit\`. There must be one for what is pending and one that means Hecho.
- Priorities go from least to most urgent.

## Changing one that exists

read_page gives fields, columns, priorities and views with the same words you write here. The answer of update_database has \`notes\` when something was saved but will not look as expected, such as a filter nothing meets or a chart without figures: put it right before telling the user it is done.

\`\`\`json update_database
{ "pageId": "BOARD_ID",
  "columns": [{ "name": "Ideas", "formerName": "Por hacer" }, { "name": "En curso", "limit": 3 }, { "name": "Revisión", "color": "#e24d8b", "status": "En curso" }, { "name": "Hecho" }],
  "addFields": [{ "name": "Esfuerzo", "type": "select", "options": ["Bajo", "Alto"] }, { "name": "Presupuesto", "type": "currency" }],
  "addViews": [{ "name": "Esta semana", "type": "table", "filters": [{ "property": "due", "operator": "this_week" }, { "property": "status", "operator": "is_not", "value": "Hecho" }], "sorts": [{ "property": "priority", "direction": "desc" }] }],
  "updateViews": [{ "name": "Tablero", "colorBy": "Esfuerzo" }], "activeView": "Tablero" }
\`\`\`

- \`columns\` and \`options\` are complete lists: what you leave out is removed. For a small change use \`choices\`.
- updateFields changes the name, type (values are converted), options, formula, format, unit or \`better\`. deleteFields deletes the values too.
- Views belong to the page: everyone who shares it sees the change. When the user asks for a new way of looking, add a view; when they ask to change one, change that one.
- To order: \`sorts\` in a view shows it sorted and keeps it so. \`arrange\` moves the rows once, and move_entries places some by hand.

\`\`\`json update_database
{ "pageId": "BOARD_ID", "arrange": [{ "property": "priority", "direction": "desc" }, { "property": "due" }] }
\`\`\`

## Asking

query_database calculates with the same rules as the screen. Never add up by hand.

\`\`\`json query_database
{ "pageId": "BOARD_ID", "filters": [{ "property": "status", "operator": "is_not", "value": "Hecho" }], "groupBy": "priority", "measures": [{ "property": "title", "kind": "count" }], "sorts": [{ "property": "due" }], "limit": 20 }
\`\`\`

\`view\` starts from a saved one, and \`limit: 0\` returns only totals. query_tasks looks in all the pages at once, but only at status, priority, tags and dates.

## Doing it well

1. Think which question the user will ask every day, and make that the first view.
2. Use a select, not text, for what repeats; currency for money; a formula for what can be calculated.
3. Two to four views with clear names in the language of the user. Colour by one property only.
4. After creating, check with query_database that totals and formulas give what you expect, and tell the user what each view is for.`,
  },
  charts: {
    title: 'Charts, comparisons and benchmarks', about: 'Rankings, benchmarks, trends, scatter plots, result tables and dashboards. Read it before drawing any figure.', access: 'read',
    text: `
A chart is a view of a table: the rows are the data. Put each thing that is compared in a row and each figure in a property, and the chart follows every change.

## Which one

| The question | \`style\` | How |
| --- | --- | --- |
| Who is the best? | bars | \`groupBy: "title"\`, one measure |
| How does everything do at everything? | matrix | \`groupBy: "title"\`, several measures. Each column is judged on its own scale |
| Is quality worth its cost? | scatter | \`x\` and \`y\`. A dashed line joins those nobody beats at both |
| How do versions compare in each test? | columns or bars | \`groupBy\` the test, \`splitBy\` the version |
| How far apart are they, when all are close? | dots | the scale does not start at zero |
| How does it change? | line, area, columns | \`groupBy\` a date, \`period\` |
| What is the total made of? | donut, or bars with \`stack: "percent"\` | only sums and counts, few parts |
| One figure to look at | number | one to four \`measures\`, with \`target\` if there is a goal |

## A benchmark

Units and \`better\` are what make it readable: with them the best comes first and is marked, and «menos es mejor» is written where it matters.

\`\`\`json create_pages
{ "pages": [{ "type": "database", "title": "Benchmark de modelos", "icon": "gauge", "labels": { "title": "Modelo" },
  "fields": [
    { "name": "Precisión", "type": "percent", "decimals": 1, "better": "higher" }, { "name": "Latencia", "type": "number", "unit": "ms", "better": "lower" },
    { "name": "Coste", "type": "currency", "currency": "USD", "better": "lower" }, { "name": "Tipo", "type": "select", "options": ["Abierto", "Cerrado"] } ],
  "entries": [
    { "title": "Modelo A", "fields": { "Precisión": 91.2, "Latencia": 420, "Coste": 3, "Tipo": "Cerrado" } },
    { "title": "Modelo B", "fields": { "Precisión": 88.5, "Latencia": 180, "Coste": 0.8, "Tipo": "Abierto" } },
    { "title": "Modelo C", "fields": { "Precisión": 84.1, "Latencia": 95, "Coste": 0.3, "Tipo": "Abierto" } } ],
  "views": [
    { "name": "Resumen", "type": "dashboard", "charts": [{ "chart": "Precisión", "size": "large" }, "Todo", "Calidad y coste"] },
    { "name": "Precisión", "type": "chart", "tab": false, "groupBy": "title", "measure": { "property": "Precisión", "kind": "average" }, "chart": { "style": "bars", "baseline": "Modelo A" } },
    { "name": "Todo", "type": "chart", "tab": false, "groupBy": "title", "chart": { "style": "matrix", "measures": [{ "property": "Precisión", "kind": "average" }, { "property": "Latencia", "kind": "average" }, { "property": "Coste", "kind": "average" }] } },
    { "name": "Calidad y coste", "type": "chart", "tab": false, "colorBy": "Tipo", "chart": { "style": "scatter", "x": "Coste", "y": "Precisión" } },
    { "name": "Datos", "type": "table", "properties": ["Tipo", "Precisión", "Latencia", "Coste"], "sorts": [{ "property": "Precisión", "direction": "desc" }] } ] }] }
\`\`\`

When each test has many runs, use one row per run, with a select for the test and another for the version: \`{ "groupBy": "Prueba", "measure": { "property": "Tiempo", "kind": "median" }, "chart": { "style": "columns", "splitBy": "Versión", "baseline": "v1" } }\`.

## Settings

- \`measures\`: up to 12. Different units, or sizes too far apart, are drawn in separate panels; \`panels\` decides it by hand. There are never two scales in one drawing.
- \`order\`: auto, best, high, low, name, or natural (as in the table). \`limit\` keeps the first ones.
- \`baseline\`: a group or series by name. The rest show how far they are from it.
- \`colorBy\` of the view: a select paints each bar, column or point with the colour of its option, and a legend appears. Good for «abierto o cerrado» in a ranking.
- \`target\`: a line. \`note\`: where the data comes from, or under which conditions it was measured.
- \`filters\` of the view apply to the chart. In a dashboard, the filters of the dashboard too.

## Doing it well

1. Use only figures the user gave you or that you have found, and say in \`note\` where they come from. Never make them up: leave the cell empty.
2. One question per chart, and its name says which: «Latencia por modelo», not «Gráfico 1».
3. Averages or medians for scores and times, sums for amounts.
4. Two to four charts in a dashboard, the most important first. The order is that of \`charts\`, and each one can say its width: \`"small"\` a third of the line, \`"medium"\` half, \`"wide"\` two thirds, \`"large"\` all of it. Those without a width share what is left, so nothing is left empty. A ranking of many or a long series needs \`"large"\`; a single figure, \`"small"\`.
5. Check it: query_database with \`view\` returns the figures a chart or dashboard shows, with the best marked ★.

\`\`\`json query_database
{ "pageId": "BOARD_ID", "groupBy": "priority", "measures": [{ "property": "title", "kind": "count" }], "limit": 0 }
\`\`\``,
  },
  whiteboards: {
    title: 'Whiteboards, diagrams and drawings', about: 'Flowcharts, mind maps, architecture diagrams, boards with images, and free drawing with figures, strokes and SVG paths.', access: 'read',
    text: `
## Let it do the layout

Give each shape an \`id\`, connect them with arrows by \`from\` and \`to\`, and leave out x and y: every shape goes after those that lead to it, and arrows go around what is in their way. Put everything connected in the same call, because what is already drawn does not move.

\`\`\`json create_pages
{ "pages": [{ "type": "whiteboard", "title": "Alta de usuario", "shapes": [
  { "id": "inicio", "type": "ellipse", "text": "Inicio", "color": "#b5ecb5" },
  { "id": "datos", "type": "rectangle", "text": "Pedir los datos", "color": "#a9d3ff" },
  { "id": "ok", "type": "diamond", "text": "¿Son válidos?", "color": "#ffe08a" },
  { "id": "fin", "type": "ellipse", "text": "Cuenta creada", "color": "#b5ecb5" },
  { "type": "arrow", "from": "inicio", "to": "datos" },
  { "type": "arrow", "from": "datos", "to": "ok" },
  { "type": "arrow", "from": "ok", "to": "fin", "text": "Sí" },
  { "type": "arrow", "from": "ok", "to": "datos", "text": "No", "dashed": true }
] }] }
\`\`\`

- Types: rectangle, ellipse, diamond, text (without a box), image, arrow and line, and the figures and strokes of «Drawing». There is also note, for when the user asks for sticky notes.
- \`color\` fills with a hex colour, or none. Use pastel tones, on which text reads well: ${PASTEL_TONES.join(', ')}. \`stroke\` is the outline. Use few colours, each with a meaning.
- Boxes grow to fit their text. Keep it to a few words, and put explanations in a document.
- Flowchart: ellipse for start and end, rectangle for steps, diamond for questions, text on the arrows that leave them.
- Mind map or left-to-right process: draw_whiteboard with \`direction: "right"\` on an empty whiteboard.
- Shapes without arrows are placed in rows of four.

## Not everything is a sticky note

A board full of sticky notes explains nothing. Choose by what each thing is:

| To say | Use |
| --- | --- |
| The title of the board or of an area | text with \`fontSize\` 32 or more |
| An idea, a step, a part of a system | rectangle, with a colour per kind |
| How things relate | arrows, with a few words on them |
| A remark about something | text with \`fontSize\` 16 next to it |
| What something looks like | image |
| A long explanation | a document, not the board |

Sticky notes are for when the user asks for them: a brainstorm, a retrospective. A board takes 3; for more, \`stickyNotes: true\`, only if they were asked for.

## Figures

These work like a rectangle: they hold \`text\`, arrows join them and the layout places them.

${FIGURE_NAMES.join(', ')}.

Use the one that means something: cylinder for a database, document for a file, cloud for the internet or an outside service, speech for what someone says, parallelogram for data that goes in or out, hexagon for a preparation, burst to call attention. check, lightning, moon and cross are for looking at: their text does not fit well inside, so put it beside them.

\`\`\`json create_pages
{ "pages": [{ "type": "whiteboard", "title": "Arquitectura", "shapes": [
  { "id": "web", "type": "cloud", "text": "Internet", "color": "#a9d3ff" },
  { "id": "api", "type": "hexagon", "text": "API", "color": "#d3c2ff" },
  { "id": "datos", "type": "cylinder", "text": "MongoDB", "color": "#b5ecb5" },
  { "type": "arrow", "from": "web", "to": "api", "text": "HTTPS" },
  { "type": "arrow", "from": "api", "to": "datos", "startHead": "arrow", "strokeWidth": 3 }
] }] }
\`\`\`

## Drawing

You can draw anything, not only diagrams: an animal, a logo, a map, a plan of a house, an icon.

| Type | What it is |
| --- | --- |
| path | Any outline, with the \`d\` of an SVG path (M L H V C S Q T A Z, capitals or not). The best one for illustrations |
| polygon | A closed figure through \`points\`; \`curved: true\` makes its outline soft |
| draw | A freehand stroke through \`points\`, like that of a pen: a signature, a scribble, hair |
| line | Straight or curved sections, without filling |

1. Choose a canvas in your head, such as 400 × 400 with its corner at 0,0, and give every piece absolute coordinates in it. Do not leave out x and y in ellipses and rectangles: they would go to the automatic layout. Paths, polygons and strokes already have their place in their points.
2. Draw from back to front: what comes later covers what came before. First the big masses with their fill, then the details.
3. Give all the pieces the same \`group\`, such as «gato». The user moves the drawing as one thing, and you too.
4. Work out symmetry with numbers: if the face is centred on x = 200, an eye at 160 has the other at 240.
5. Soft shapes need C or Q curves, not many short straight lines.

\`\`\`json draw_whiteboard
{ "id": "WHITEBOARD_ID", "add": [
  { "type": "path", "group": "gato", "d": "M110 150 L120 50 L180 105 Z", "color": "#ffb066", "strokeWidth": 3 },
  { "type": "path", "group": "gato", "d": "M290 150 L280 50 L220 105 Z", "color": "#ffb066", "strokeWidth": 3 },
  { "type": "ellipse", "group": "gato", "x": 90, "y": 90, "width": 220, "height": 190, "color": "#ffc98f", "strokeWidth": 3 },
  { "type": "ellipse", "group": "gato", "x": 145, "y": 155, "width": 26, "height": 36, "color": "#1e1e1e" },
  { "type": "ellipse", "group": "gato", "x": 229, "y": 155, "width": 26, "height": 36, "color": "#1e1e1e" },
  { "type": "path", "group": "gato", "d": "M188 205 L212 205 L200 219 Z", "color": "#ff8fa3" },
  { "type": "path", "group": "gato", "d": "M200 219 C198 238 176 240 170 228 M200 219 C202 238 224 240 230 228", "strokeWidth": 3 },
  { "type": "draw", "group": "gato", "points": [[130, 210], [95, 205], [60, 210]] },
  { "type": "draw", "group": "gato", "points": [[270, 210], [305, 205], [340, 210]] }
] }
\`\`\`

How it is painted: \`color\` fills, \`stroke\` is the ink (none for a fill without outline), \`strokeWidth\`, \`opacity\` from 0 to 100, \`dashed\` or \`dotted\`, \`fill\` (solid, hachure, cross-hatch, zigzag), \`sketchy\` for an uneven hand, \`angle\` in degrees and \`textColor\`. Arrows take \`startHead\` and \`endHead\`: ${Object.keys(HEADS).join(', ')}.

A path can be written in the small numbers of an icon, such as 24 × 24, and placed with \`x\`, \`y\` and \`width\`. A path with holes is not possible: put on top a figure with the colour of the background.

## Images

\`image\` is an https address, which KNote copies, or the \`knote-asset:<id>\` that upload_image returns. For a file of this computer, upload it first with \`placement: "none"\` and draw it afterwards. An image keeps its proportions: give only \`width\`, or nothing for a medium size. \`text\` is its caption, and arrows can join it to other shapes.

\`\`\`json draw_whiteboard
{ "id": "WHITEBOARD_ID", "add": [
  { "id": "titulo", "type": "text", "text": "Rediseño de la portada", "fontSize": 36, "x": 0, "y": -500 },
  { "id": "antes", "type": "image", "image": "IMAGE_ID", "text": "Antes", "width": 360, "x": 0, "y": -400 },
  { "id": "despues", "type": "image", "image": "IMAGE_ID", "text": "Después", "width": 360, "x": 560, "y": -400 },
  { "type": "arrow", "from": "antes", "to": "despues", "text": "Más aire" }
] }
\`\`\`

## Placing things yourself

x grows to the right and y down; they are the top left corner. A normal box is about 160 × 70. Leave at least 60 between shapes. An arrow can also go through \`points\`, with absolute coordinates.

## Changing a whiteboard

read_page returns its shapes with id, position and text, and images with their \`image\`, which read_image shows. Moving a shape takes its text and its arrows with it.

\`\`\`json draw_whiteboard
{ "id": "WHITEBOARD_ID", "update": [{ "id": "a", "text": "Nuevo texto", "color": "#ffc9a3" }], "add": [{ "id": "revision", "type": "rectangle", "text": "Revisar con Ana", "color": "#d3c2ff" }, { "type": "arrow", "from": "a", "to": "revision" }] }
\`\`\`

\`update\` and \`remove\` also take the name of a \`group\`, to move, resize, repaint or delete a drawing whole. \`layer\` puts something over (front) or under (back) everything else.

\`\`\`json draw_whiteboard
{ "id": "WHITEBOARD_ID", "add": [{ "type": "star", "group": "cielo", "x": 0, "y": 0, "width": 60, "height": 60, "color": "#ffe08a" }], "update": [{ "id": "a", "angle": 15, "opacity": 60, "layer": "back" }] }
\`\`\`

## Looking at it

view_whiteboard shows the board as a picture. After drawing, always look, correct with \`update\` and look again, until it is right. Two or three rounds are normal in an illustration.

\`\`\`json view_whiteboard
{ "id": "WHITEBOARD_ID", "only": ["a"], "size": 800 }
\`\`\`

- Without \`only\` or \`area\`, the whole board. In a big one, get close to each part: small texts are not readable from afar.
- \`covers\` says which part of the board the picture is, and \`pixelsPerUnit\` its scale. A thing at pixel 300 is at \`covers.x + 300 / pixelsPerUnit\`.
- Check that no text is cut or sticks out, that nothing covers what matters, that arrows arrive where they should, and that a drawing looks like what it is.
- Emojis and Chinese, Japanese or Korean letters leave a gap in the picture, but the user does see them.
- The user may see it in dark: KNote then inverts the colours of the shapes by itself.

New shapes go below what is there. To rearrange a whole diagram, draw it again with \`clear: true\`. Do not do that to a drawing made by the user unless they ask for it.`,
  },
  code: {
    title: 'Python pages', about: 'What a code page can run and how to edit it by lines.', access: 'read',
    text: `
A code page is one Python script. The user runs it in the browser with Ctrl/Cmd + Enter and sees the console below. You can write it but not run it: say that you have not tested it.

- The standard library is available. Packages from PyPI (numpy, pandas, requests…) are not.
- input() works: it asks the user in the console. Output is text through print(): there are no windows or charts.
- To show code inside an explanation, use a document with a \`\`\`python block instead.

\`\`\`json create_pages
{ "pages": [{ "type": "code", "title": "Propina", "content": "total = float(input(\\"Total: \\"))\\nprint(f\\"Propina: {total * 0.1:.2f} €\\")" }] }
\`\`\`

read_page numbers the lines, and edit_content uses those numbers. \`markdown\` holds plain source, without a fence and with its indentation.

\`\`\`json edit_content
{ "id": "CODE_ID", "revision": 1, "steps": [{ "op": "replace", "from": 2, "markdown": "for numero in range(3):\\n    print(numero)" }] }
\`\`\`

replace_text can span several lines here, if every step of the call is a replace_text.`,
  },
  images: {
    title: 'Images and covers', about: 'Uploading from the web or from this computer, and putting pictures in documents, tasks, tables, covers and whiteboards.', access: 'read',
    text: `
Pictures (PNG, JPEG, GIF or WebP, up to 12 MB) fit in documents, task descriptions, image properties, covers and whiteboards.

## Getting it into KNote

- **From the web:** upload_image with \`url\`, the address of the file itself. KNote keeps its own copy, so it does not break if the site changes.
- **A file of this computer:** upload_image without \`url\` or \`data\`. It answers with \`run\`, a command that sends the file: put its path in and run it. Nothing is stored until then. The address lasts 15 minutes and takes several files.
- **\`data\`** (base64) is only for tiny pictures. Do not write out the base64 of a photo: it is slow and gets damaged.

\`\`\`json upload_image
{ "pageId": "DOC_ID", "caption": "Plano de la planta baja", "width": 60 }
\`\`\`

## Choosing the place

| Where | How |
| --- | --- |
| End of a document | \`pageId\` |
| Between two blocks | also \`after\` with the block number, and \`revision\` |
| Description of a task or row | \`entryId\` |
| Image property of a row | \`entryId\` and \`field\` |
| Cover | \`placement: "cover"\`, or \`banner\` in create_pages and update_pages |
| Whiteboard | \`pageId\` for a free place; draw_whiteboard with type image to choose it |
| Not yet | \`placement: "none"\`, or no \`pageId\` if the page does not exist |

Every upload answers with \`image\` (\`knote-asset:<id>\`) and its size in pixels. That reference can be used again: \`![description|50](knote-asset:… "caption")\` in Markdown, as the value of an image property, as \`banner\` or as \`image\` on a whiteboard.

A web address also works directly in those places. Whiteboards and covers copy it. Documents and image properties only link to it, and linked pictures may disappear or not show in Safari and on iPhone: upload the ones that matter.

- **Looking at one:** images appear in pages as \`knote-asset:<id>\`. read_image shows them, up to 4 MB.
- **Removing a cover:** update_pages with \`banner: null\`.`,
  },
  organize: {
    title: 'Organising, deleting and undoing', about: 'Folders, order, icons and colours, copies, deleting and the history.', access: 'read',
    text: `
## Building a structure

In create_pages, give the folder a \`key\` and use it as \`parentKey\` of what goes inside. The folder must come first. For a folder that exists, use \`parentId\`.

\`\`\`json create_pages
{ "pages": [
  { "type": "folder", "title": "Viaje a Lisboa", "key": "viaje", "icon": "plane", "iconColor": "#e03131" },
  { "type": "doc", "title": "Itinerario", "parentKey": "viaje", "content": "## Día 1" },
  { "type": "tasks", "title": "Preparativos", "parentKey": "viaje", "entries": [{ "title": "Reservar el hotel" }] }
] }
\`\`\`

## Moving, renaming and starring

\`\`\`json update_pages
{ "changes": [{ "id": "DOC_ID", "title": "Notas", "parentId": "FOLDER_ID", "favorite": true }, { "id": "BOARD_ID", "after": "WHITEBOARD_ID" }] }
\`\`\`

- \`parentId: null\` takes a page to the root. \`before\` and \`after\` place it next to another one, in its folder. Use only one of the three per page.
- A page without an icon shows that of its folder: set the icon on the folder and leave the pages without one, unless they need their own.
- Icons: ${PAGE_ICON_IDS.join(', ')}.

update_preferences changes the look of the whole workspace: glass, page width and density.

duplicate_page copies a page or a whole folder. It is the way to use a page as a template.

## Deleting

delete_pages needs \`includeChildren: true\` for a folder that is not empty. Check with read_page what is inside and tell the user. Deleting also ends its public link and its invitations, and restoring the page does not bring them back. The user also finds the page in the trash of KNote (Papelera) for 30 days, unless they empty it.

## History, as in git

| In git | Here |
| --- | --- |
| git log | get_history |
| git diff | compare_versions |
| git commit | save_checkpoint |
| git revert | restore_version |
| git reset | go_back |

Before each change by an agent, the previous version is kept for 30 days (the last ${HISTORY_PER_PAGE} of each page), with the application that made it and the lines it added and removed. Changes the user makes by hand have no version of their own: \`editedByHandAfter\` says there were some.

\`\`\`json get_history
{ "id": "DOC_ID", "limit": 5 }
\`\`\`

- restore_version with a \`versionId\` (or the \`undoWith\` of an edit) puts the page back as it was before that change, and loses what was done after it. Undoing can be undone too.
- compare_versions with that \`versionId\` in \`from\` shows everything that changed from then until now, or until another version in \`to\`.
- get_history without \`id\` also lists the pages agents deleted and the checkpoints. Those the user deleted by hand are only in the trash of KNote (Papelera), where the user restores them. A folder deleted with its contents comes back page by page: restore the folder first.
- Today and the appearance have no history.

## Checkpoints

Before reorganising, rewriting, deleting or changing several pages, save how they are. It costs little: pages that have not changed are not stored again.

\`\`\`json save_checkpoint
{ "name": "Antes de ordenar las carpetas", "ids": ["FOLDER_ID", "DOC_ID"] }
\`\`\`

If it does not turn out well, or the user changes their mind:

\`\`\`json go_back
{ "since": "2026-01-01T00:00:00Z", "ids": ["DOC_ID"], "preview": true }
\`\`\`

- \`checkpoint\` is its id or its name. Without one, \`since\` undoes what agents did from a moment on: use the \`savedAt\` of the first change to undo, from get_history.
- \`preview: true\` only says what would change. compare_versions with a checkpoint in \`from\` lists the pages that have changed since, and with \`id\` shows the lines of one.
- Deleted pages come back, and pages return to their folder. The pages created since then are in \`createdSince\`: they are not deleted, ask the user what to do with them.
- Pages the user also changed by hand are in \`skipped\`. Tell the user what they would lose before repeating with \`overUserEdits: true\`.
- go_back saves first how everything was: \`undoWith\` is a checkpoint to undo it.
- The last ${CHECKPOINTS} checkpoints are kept, for 30 days. They hold the user's own pages, not those shared by others.`,
  },
  sharing: {
    title: 'Publishing and working with others', about: 'Public links, invitations and pages shared with the user.', access: 'full',
    text: `
Both expose private content. Do them only when the user asks, for the page the user names, and say who will be able to see it.

- **publish_page:** a link anyone can open without an account, read-only. It always shows the current page, so later changes are visible too. unpublish_page ends it.
- **invite_to_page:** another KNote user, by username, edits the page at the same time. Inviting to a folder gives access to everything inside, also to what is added later. The person must accept, and must have opened KNote at least once.
- **get_sharing:** the link and the people of a page. remove_from_page takes the \`id\` of a person from there.
- **Pages from others:** their ids start with "shared-". You can read and edit them. You cannot move, star, delete or publish them.
- **Invitations for the user:** get_workspace lists them with their id. answer_invitation accepts or declines.

\`\`\`json publish_page
{ "id": "DOC_ID" }
\`\`\``,
  },
  recipes: {
    title: 'Recipes', about: 'Complete ways of doing common requests: projects, minutes, weekly review, importing and cleaning up.', access: 'read',
    text: `
## A project from an idea

One create_pages call: a folder with an icon, a doc with the goal and the decisions, a board with the tasks, and a whiteboard if there is a process to explain.

\`\`\`json create_pages
{ "pages": [
  { "type": "folder", "title": "Lanzamiento", "key": "p", "icon": "rocket" },
  { "type": "doc", "title": "Resumen", "parentKey": "p", "content": ":::callout target #a5d8ff\\n**Objetivo:** publicar la beta en marzo.\\n:::\\n\\n## Decisiones\\n\\n- Primero la web" },
  { "type": "board", "title": "Tareas", "parentKey": "p", "entries": [{ "title": "Definir el alcance", "status": "En curso", "priority": "Alta" }, { "title": "Preparar la demo", "due": "2027-02-20" }] }
] }
\`\`\`

## Minutes with tasks

1. A doc with who attended, what was decided (callout) and what was discussed.
2. search or list_pages to find the board or list the user already has for that subject.
3. add_entries there, one per commitment, with \`due\` and the person as a tag. Say where you put them.

## Review of the week

1. query_tasks with \`open: true\`. Separate overdue, this week and without a date.
2. Propose a plan in the chat. Do not change dates before the user agrees.
3. update_entries per page, and update_today for what goes today.

## Bringing in notes from elsewhere

1. Turn each note into Markdown and keep its headings, lists and tables.
2. Tables with more than a few rows become a database: columns to \`fields\` with their real type (currency, percent, date, select…), rows to \`entries\`. status, priority, due and tags already exist, so do not create fields for them.
3. Create in calls of up to 50 pages. For more than 1000 rows, create the page and continue with add_entries.
4. Compare the counts with the original and tell the user what could not be kept.

## Summary of many pages

read_page each one completely (follow \`next\`) before writing. Put the result in a new doc with the names of the pages it comes from.

## Tidying up

1. get_workspace, and read_page on what looks repeated or empty.
2. Show the plan: which folders, what moves, what would be deleted.
3. When the user agrees: create_pages for the folders, then a single update_pages with all the moves. Delete last, and only what they approved.

## Filling in a template

duplicate_page, then replace_text steps on the copy for its placeholders.`,
  },
  problems: {
    title: 'When something fails', about: 'What the errors mean, how to recover, and the limits.', access: 'read',
    text: `
| Message | What to do |
| --- | --- |
| La página cambió desde que la leíste | Someone edited it. read_page again and redo the edit with the new numbers and revision. Do not drop \`revision\` to force it |
| Pasa también la «revision» | Block numbers need the revision of the read_page they come from |
| No existe la página / No tienes acceso | Wrong id, deleted, or no longer shared. Look for it with search or get_history |
| No aparece «…» dentro de un mismo bloque | \`find\` must be the exact visible text, without marks and within one block. Copy it from read_page, or use replace |
| El componente … no está bien | The message says which field, where and what it takes. Nothing was written: correct it and send it again |
| Estos enlaces se quedaron en texto | Their address is relative or incomplete: write it whole, or use \`#page-id\` |
| Hay enlaces a páginas que no existen | Look for the id with list_pages, or use \`#key\` if the page is created in the same call |
| Falta cerrar el bloque ::: | A line that is only \`:::\` is missing |
| No tiene la propiedad «…» | Create it first with update_database, or use the name in the message |
| No tiene la opción / la columna / la vista «…» | The message lists the ones that exist. Use one of those names, or create it with update_database |
| Fórmula de «…» | The message says which part is not understood. Properties go in braces and values are separated by ; |
| Puede ser 1200 o 1.2 | A number written as a text is ambiguous. Pass it as a JSON number, without quotes or thousands separators |
| Se calcula sola | A formula cannot be written: change the properties it uses |
| No se pudo descargar … | The address must be public, https and of the file itself, not of the page that shows it. Look for another, or upload the file |
| Demasiadas notas adhesivas | Draw it with shapes, titles, arrows and images. \`stickyNotes: true\` only if the user asked for notes |
| No es una carpeta | Only folders contain pages. Create one and move both inside |
| Está cambiando en este momento | Wait a moment and try once more |
| Acceso MCP no válido o caducado | The key expired (they last 30 days) or the user disconnected the application. They can issue another key in Mi espacio → Tu cuenta → Conexiones MCP, or connect the application again |
| A tool does not exist | The key has fewer permissions: see \`access\` in get_workspace |

A call that fails changes nothing in that page. In calls about several pages, the ones before the failure may be done: read before repeating, so as not to duplicate.

## Limits

- Title: 500 characters. Page: 2 MB. Markdown in one call: 500,000 characters.
- create_pages: 50 pages, with 1000 entries and 500 shapes each. add_entries: 1000. update_entries: 500.
- Images: 12 MB each, 30 different ones per call.
- Boards and tables: 30 columns, 50 views, 200 options per property. query_database: 500 rows per answer.
- read_page answers in parts of about 24,000 characters.
- Today: 500 tasks. Subtasks: 100 per entry. Tags: 12 per entry.`,
  },
} satisfies Record<string, GuideTopic>;

export type GuideId = keyof typeof topics;
export const GUIDE: Record<GuideId, GuideTopic> = topics;
export const GUIDE_IDS = Object.keys(topics) as [GuideId, ...GuideId[]];

export const guideText = (id: GuideId) => `# ${GUIDE[id].title}\n\n${GUIDE[id].text.trim()}`;
export const guideIndex = () => `# KNote guide\n\nCall read_guide with the topics you need:\n\n${GUIDE_IDS.map((id) => `- ${id}: ${GUIDE[id].about}`).join('\n')}`;
