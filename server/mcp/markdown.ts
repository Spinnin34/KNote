import { Marked, type Token, type Tokens } from 'marked';
import { componentHtml, componentMarkdown, readComponent } from '../../src/domain/components/block.js';
import { COMPONENT_IDS, componentProblems, componentShape, componentText, mapTexts, normalizeComponent, type ComponentData } from '../../src/domain/components/catalog.js';
import { LINK, LINK_COLOR, linkAddress, linkTag, markdownAddress, styleTag } from '../../src/domain/links.js';
import { normalizeTableStyle, readTableOptions, tableStyleMarkdown, type TableStyle } from '../../src/domain/components/table-style.js';

/** Documents are stored as the editor's own HTML. Agents read and write Markdown; this translates both ways without a browser. */
export const RICH_PREFIX = 'knote-rich-v1:';

const LANGUAGES = new Set(['plaintext', 'bash', 'c', 'cpp', 'csharp', 'css', 'diff', 'go', 'html', 'java', 'javascript', 'json', 'jsx', 'kotlin', 'lua',
  'markdown', 'php', 'python', 'r', 'ruby', 'rust', 'scss', 'shell', 'sql', 'swift', 'toml', 'typescript', 'xml', 'yaml']);
const LANGUAGE_ALIASES: Record<string, string> = {
  js: 'javascript', mjs: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', rb: 'ruby', rs: 'rust', sh: 'shell', zsh: 'shell',
  yml: 'yaml', md: 'markdown', cs: 'csharp', 'c++': 'cpp', 'c#': 'csharp', golang: 'go', kt: 'kotlin', text: 'plaintext', txt: 'plaintext', vue: 'html', svg: 'xml',
};
export const CALLOUT_ICONS = ['idea', 'info', 'pin', 'alert', 'urgent', 'check', 'note', 'lock', 'target', 'attachment', 'reminder', 'reading', 'compass',
  'settings', 'experiment', 'favorite', 'tag', 'chat', 'launch', 'link', 'archive'] as const;
const ALERT_ICONS: Record<string, string> = { NOTE: 'info', TIP: 'idea', IMPORTANT: 'pin', WARNING: 'alert', CAUTION: 'urgent' };
const CALLOUT_COLOR = '#d4d4d8';
const TABLE = { columns: 16, rows: 200, header: 300, cell: 2000 };

/** A problem with what was asked for, that whoever asked can fix. */
export class MarkdownError extends Error {}

export function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
export function decodeEntities(value: string): string {
  return value.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (whole, decimal?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = decimal ? Number(decimal) : Number.parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
  });
}
const color = (value: string | undefined) => (value && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : null);
const text = (value: string) => escapeHtml(decodeEntities(value));

// ---- Markdown to the editor's HTML

const pair = (name: string, mark: string) => ({
  name, level: 'inline' as const,
  start: (source: string) => { const at = source.indexOf(mark); return at < 0 ? undefined : at; },
  tokenizer(this: { lexer: { inlineTokens: (source: string) => Token[] } }, source: string) {
    if (!source.startsWith(mark)) return;
    const end = source.indexOf(mark, mark.length);
    const inner = end < 0 ? '' : source.slice(mark.length, end);
    if (!inner.trim() || inner.includes('\n\n')) return;
    return { type: name, raw: source.slice(0, end + mark.length), tokens: this.lexer.inlineTokens(inner) };
  },
});
const markdown = new Marked({ gfm: true, breaks: true, extensions: [pair('highlight', '=='), pair('underline', '++')] as never });

function safeImage(value: string): string | null {
  return /^(?:knote-asset:[\da-f-]{20,64}|https?:\/\/\S+)$/i.test(value) ? value : null;
}
function imageTag(source: string, alt: string): string {
  const asset = /^knote-asset:(.+)$/i.exec(source)?.[1];
  return `<img src="${escapeHtml(source)}"${asset ? ` data-asset-id="${escapeHtml(asset)}"` : ''} alt="${escapeHtml(alt)}" contenteditable="false">`;
}
function figure({ href, text: alt, title }: Tokens.Image): string {
  const source = safeImage(href);
  if (!source) throw new MarkdownError(`La imagen «${href.slice(0, 80)}» no es válida: usa una dirección https o knote-asset:<id>.`);
  const sized = /^(.*)\|(\d{1,3})$/.exec(alt);
  const width = Math.min(100, Math.max(1, Number(sized?.[2] ?? 100)));
  return `<figure class="knote-image-block" data-width="${width}" data-offset="0" style="--knote-image-width:${width}%;--knote-image-offset:0%">`
    + `${imageTag(source, sized?.[1] ?? alt)}<figcaption data-placeholder="Añade un pie de foto…">${text(title ?? '')}</figcaption></figure>`;
}

/** Links that could not be understood, while somebody asks for them. */
let unread: string[] | null = null;
export function unreadLinks<T>(write: () => T): { value: T; dropped: string[] } {
  const before = unread;
  const dropped: string[] = [];
  unread = dropped;
  try { return { value: write(), dropped }; } finally { unread = before; }
}
function addressOf(target: string): string | null {
  const address = linkAddress(target.trim().replace(/\s/g, '%20'));
  if (!address) unread?.push(target);
  return address;
}

/** HTML that agents write for what Markdown does not have: colours, sizes, underlines and links. */
function openingTag(raw: string): { tag: string; html: string } | null {
  const match = /^<(u|mark|span|br|a)\b([^>]*)>$/i.exec(raw);
  if (!match) return null;
  const tag = match[1].toLowerCase();
  const attributes = decodeEntities(match[2]);
  if (tag === 'a') {
    const address = addressOf(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attributes)?.slice(1).find(Boolean) ?? '');
    return address ? { tag, html: linkTag(address, /(?:^|[\s;"'])color\s*[:=]\s*["']?(#[\da-f]{6})/i.exec(attributes)?.[1]) } : null;
  }
  const html = styleTag(tag, attributes);
  return html ? { tag, html } : null;
}

function inline(tokens: Token[] | undefined): string {
  let output = '';
  const open: string[] = [];
  const list = [...tokens ?? []];
  for (const [index, token] of list.entries()) {
    if (token.type === 'html') {
      const closing = /^<\/(\w+)>$/.exec(token.raw)?.[1]?.toLowerCase();
      const start = openingTag(token.raw);
      if (start) {
        output += start.html;
        if (start.tag !== 'br') open.push(start.tag);
      } else if (closing && open.at(-1) === closing) { output += `</${closing}>`; open.pop(); } else output += text(token.raw);
      continue;
    }
    if (token.type === 'link') {
      // The colour of a link goes right after it: [text](address){#338ced}
      const next = list[index + 1];
      const tint = next?.type === 'text' ? LINK_COLOR.exec(next.raw) : null;
      if (tint) list[index + 1] = { type: 'text', raw: next.raw.slice(tint[0].length), text: next.raw.slice(tint[0].length) } as Token;
      const address = addressOf(token.href);
      output += address ? `${linkTag(address, tint?.[1])}${inline(token.tokens)}</a>` : inline(token.tokens);
      continue;
    }
    output += inlineToken(token);
  }
  return output + open.reverse().map((tag) => `</${tag}>`).join('');
}
function inlineToken(token: Token): string {
  switch (token.type) {
    case 'strong': return `<strong>${inline(token.tokens)}</strong>`;
    case 'em': return `<em>${inline(token.tokens)}</em>`;
    case 'del': return `<del>${inline(token.tokens)}</del>`;
    case 'underline': return `<u>${inline(token.tokens)}</u>`;
    case 'highlight': return `<mark>${inline(token.tokens)}</mark>`;
    case 'codespan': return `<code>${escapeHtml(token.text)}</code>`;
    case 'br': return '<br>';
    case 'escape': return escapeHtml(token.text);
    case 'link': return inline([token]);
    case 'image': {
      const source = safeImage(token.href);
      return source ? imageTag(source, token.text) : text(token.text);
    }
    default: return 'tokens' in token && token.tokens ? inline(token.tokens) : text('text' in token ? String(token.text) : token.raw);
  }
}

/** Quotes, callouts and definitions hold lines of text, not blocks. */
function lines(source: string): string {
  const read = (tokens: Token[]): string[] => tokens.flatMap((token) => {
    if (token.type === 'space') return [];
    if (token.type === 'list') return (token as Tokens.List).items.flatMap((item, index) => {
      const [first = '', ...rest] = read(item.tokens);
      const mark = item.task ? (item.checked ? '☑ ' : '☐ ') : token.ordered ? `${Number(token.start || 1) + index}. ` : '• ';
      return [mark + first, ...rest];
    });
    if (token.type === 'code') return [`<code>${escapeHtml(token.text).replaceAll('\n', '</code><br><code>')}</code>`];
    if (token.type === 'heading') return [`<strong>${inline(token.tokens)}</strong>`];
    if (token.type === 'blockquote') return read(token.tokens ?? []);
    return [inline('tokens' in token && token.tokens ? token.tokens : [token])];
  });
  return read(markdown.lexer(source)).join('<br>') || '<br>';
}

function callout(kind: 'icon' | 'plain', icon: string, tint: string, body: string): string {
  const content = lines(body);
  return `<div class="knote-callout knote-callout-${kind}" data-knote-callout="${kind}" data-empty="${content === '<br>'}"${kind === 'icon' ? ` data-knote-icon="${icon}"` : ''}`
    + ` data-knote-color="${tint}" style="--knote-callout-color:${tint}">`
    + `${kind === 'icon' ? `<span class="knote-callout-icon" data-knote-icon="${icon}" contenteditable="false"></span>` : ''}<p>${content}</p></div>`;
}

function codeBlock(source: string, language = ''): string {
  const name = language.trim().split(/\s/)[0].toLowerCase();
  const known = LANGUAGE_ALIASES[name] ?? name;
  return `<pre data-language="${LANGUAGES.has(known) ? known : 'plaintext'}" data-empty="${!source.trim()}"><code>${escapeHtml(source)}${!source || source.endsWith('\n') ? '<br>' : ''}</code></pre>`;
}

function table(token: Tokens.Table, caption = '', style: Partial<TableStyle> = {}): string {
  if (token.header.length > TABLE.columns || token.rows.length > TABLE.rows) {
    throw new MarkdownError(`Una tabla dentro de un documento admite ${TABLE.columns} columnas y ${TABLE.rows} filas. Para más datos crea una página de tipo database.`);
  }
  const cell = (item: Tokens.TableCell, limit: number) => {
    const html = inline(item.tokens);
    const plain = decodeEntities(html.replace(/<br>/g, '\n').replace(/<[^>]*>/g, '')).slice(0, limit);
    return { plain, html: html === escapeHtml(plain).replaceAll('\n', '<br>') ? '' : html };
  };
  const headers = token.header.map((item) => cell(item, TABLE.header));
  const rows = token.rows.map((row) => row.map((item) => cell(item, TABLE.cell)));
  return tableBlock({
    caption: caption.slice(0, 200), headers: headers.map((item) => item.plain), rows: rows.map((row) => row.map((item) => item.plain)),
    ...(headers.some((item) => item.html) ? { headerHtml: headers.map((item) => item.html) } : {}),
    ...(rows.some((row) => row.some((item) => item.html)) ? { rowHtml: rows.map((row) => row.map((item) => item.html)) } : {}),
    ...normalizeTableStyle({ align: token.align.map((side) => side ?? 'left'), ...style }, headers.length, rows.length),
  });
}
interface TableData extends Partial<TableStyle> { caption: string; headers: string[]; rows: string[][]; headerless?: boolean; headerHtml?: string[]; rowHtml?: string[][]; [key: string]: unknown }
const tableBlock = (data: TableData) => `<div class="knote-table-block" contenteditable="false" data-knote-table="${escapeHtml(JSON.stringify(data))}"><br></div>`;

function tableStyle(source: string): Partial<TableStyle> {
  let options: unknown;
  try { options = JSON.parse(source); } catch { throw new MarkdownError('Las opciones de :::table son un objeto JSON en la misma línea, por ejemplo {"style":"zebra","color":"#338ced"}.'); }
  const { problems, style } = readTableOptions(options as Record<string, unknown>);
  if (problems.length) throw new MarkdownError(`Las opciones de la tabla no están bien. ${problems.join('. ')}.`);
  return style;
}

function list(token: Tokens.List): string {
  const items = token.items.map((item) => {
    const content: string[] = [];
    let written = false;
    for (const child of item.tokens) {
      if (child.type === 'space') continue;
      if (child.type === 'text' || child.type === 'paragraph') {
        content.push((written ? '<br>' : '') + inline('tokens' in child && child.tokens ? child.tokens : [child]));
        written = true;
      } else content.push(blockToken(child));
    }
    const body = content.join('') || '<br>';
    return item.task
      ? `<li data-task="${Boolean(item.checked)}"><input type="checkbox" aria-label="Tarea completada" contenteditable="false"${item.checked ? ' checked' : ''}>${body}</li>`
      : `<li>${body}</li>`;
  }).join('');
  const start = Number(token.start);
  return token.ordered ? `<ol${Number.isSafeInteger(start) && start !== 1 ? ` start="${start}"` : ''}>${items}</ol>` : `<ul>${items}</ul>`;
}

function blockToken(token: Token): string {
  switch (token.type) {
    case 'space': case 'def': return '';
    case 'heading': return `<h${Math.min(4, token.depth)}>${inline(token.tokens) || '<br>'}</h${Math.min(4, token.depth)}>`;
    case 'hr': return '<hr>';
    case 'code': return codeBlock(token.text, token.lang);
    case 'list': return list(token as Tokens.List);
    case 'table': return table(token as Tokens.Table);
    case 'blockquote': {
      const alert = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][^\S\n]*\n?/.exec(token.text);
      return alert ? callout('icon', ALERT_ICONS[alert[1]], CALLOUT_COLOR, token.text.slice(alert[0].length)) : `<blockquote>${lines(token.text)}</blockquote>`;
    }
    case 'paragraph': {
      const children = (token.tokens ?? []).filter((child: Token) => child.type !== 'br' && child.raw.trim());
      if (children.length && children.every((child: Token) => child.type === 'image')) return children.map((child: Token) => figure(child as Tokens.Image)).join('');
      return `<p>${inline(token.tokens) || '<br>'}</p>`;
    }
    case 'html': {
      const source = token.raw.trim();
      return source && !source.startsWith('<!--') ? `<p>${inline(markdown.Lexer.lexInline(source, markdown.defaults))}</p>` : '';
    }
    default: return `<p>${inline('tokens' in token && token.tokens ? token.tokens : [token])}</p>`;
  }
}

const directive = new RegExp(`^:::(callout|toggle|columns|definition|table|toc|page-break|${COMPONENT_IDS.join('|')})(?![\\w-])[^\\S\\n]*(.*)$`);
const single = new Set(['toc', 'page-break']);

function component(type: string, argument: string, source: string): string {
  const shape = componentShape(type)!;
  let fields: unknown;
  try { fields = JSON.parse(source.trim().replace(/^```(?:json)?\n([\s\S]*)\n```$/, '$1') || '{}'); }
  catch (error) { throw new MarkdownError(`Dentro de :::${type} va un objeto JSON válido, por ejemplo ${JSON.stringify(shape.sample)}. ${error instanceof Error ? error.message : ''}`.trim()); }
  if (Array.isArray(fields)) fields = { [shape.fields.find((field) => field.type === 'list' || field.type === 'tree')?.key ?? 'items']: fields };
  if (!fields || typeof fields !== 'object') throw new MarkdownError(`Dentro de :::${type} va un objeto JSON.`);
  const data: Record<string, unknown> = { ...(argument && shape.fields.some((field) => field.key === 'title') ? { title: argument } : {}), ...fields, type };
  const problems = componentProblems(data);
  if (problems.length) throw new MarkdownError(`El componente :::${type} no está bien. ${problems.slice(0, 6).join('. ')}.`);
  const component = normalizeComponent(data)!;
  if (unread) for (const target of writtenLinks(component)) addressOf(target);
  return componentHtml(component);
}
/** Where the links written in the texts of a component lead to, as they were typed. */
function writtenLinks(data: ComponentData): string[] {
  const found: string[] = [];
  mapTexts(data, (value) => { for (const match of value.replace(/`[^`]*`/g, '').matchAll(LINK)) found.push(match[2]); return value; });
  return found;
}

function renderDirective(name: string, argument: string, body: string[]): string {
  const source = body.join('\n');
  if (componentShape(name)) return component(name, argument, source);
  if (name === 'toc') return '<div class="knote-toc" contenteditable="false"></div>';
  if (name === 'page-break') return '<hr class="knote-page-break">';
  if (name === 'callout') {
    const words = argument.split(/\s+/);
    const icon = words.find((word) => (CALLOUT_ICONS as readonly string[]).includes(word));
    return callout(words.includes('plain') ? 'plain' : 'icon', icon ?? 'idea', color(words.find((word) => color(word))) ?? CALLOUT_COLOR, source);
  }
  if (name === 'toggle') {
    const [, open, title] = /^(\+?)\s*(.*)$/.exec(argument)!;
    return `<details${open ? ' open' : ''}><summary>${inline(markdown.Lexer.lexInline(title, markdown.defaults)) || '<br>'}</summary><div>${render(source) || '<p><br></p>'}</div></details>`;
  }
  if (name === 'definition') return `<dl><dt>${text(argument) || '<br>'}</dt><dd>${lines(source)}</dd></dl>`;
  if (name === 'table') {
    const token = markdown.lexer(source).find((item) => item.type === 'table');
    if (!token) throw new MarkdownError('El bloque :::table necesita una tabla Markdown dentro.');
    const [, caption, options] = /^(.*?)\s*(\{.*\})?$/.exec(argument)!;
    return table(token as Tokens.Table, caption, options ? tableStyle(options) : {});
  }
  const columns: string[][] = [[]];
  let depth = 0;
  let fence = '';
  for (const line of body) {
    fence = nextFence(line, fence);
    if (!fence && line.trim() === ':::column' && !depth) { columns.push([]); continue; }
    if (!fence) {
      const inner = directive.exec(line);
      if (inner && !single.has(inner[1])) depth += 1;
      else if (line.trim() === ':::') depth -= 1;
    }
    columns.at(-1)!.push(line);
  }
  if (!columns[0].join('').trim()) columns.shift();
  const count = Math.min(5, Math.max(2, Number.parseInt(argument, 10) || 0, columns.length));
  if (columns.length > 5) throw new MarkdownError('Un bloque de columnas admite de 2 a 5 columnas.');
  while (columns.length < count) columns.push([]);
  return `<div class="knote-preview-columns" data-columns="${count}" style="--knote-columns:${count}">`
    + columns.map((column) => `<div class="knote-preview-column">${render(column.join('\n')) || '<p><br></p>'}</div>`).join('') + '</div>';
}

function nextFence(line: string, fence: string): string {
  const mark = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!mark) return fence;
  if (!fence) return mark[1];
  return mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim() ? '' : fence;
}

function render(source: string): string {
  const output: string[] = [];
  let plain: string[] = [];
  let fence = '';
  const flush = () => {
    if (plain.join('').trim()) output.push(...markdown.lexer(plain.join('\n')).map(blockToken));
    plain = [];
  };
  const rows = source.split('\n');
  for (let index = 0; index < rows.length; index += 1) {
    const line = rows[index];
    const inside = Boolean(fence);
    fence = nextFence(line, fence);
    if (inside || fence) { plain.push(line); continue; }
    const start = directive.exec(line);
    if (start) {
      flush();
      const body: string[] = [];
      if (!single.has(start[1])) {
        let depth = 1;
        let inner = '';
        for (index += 1; index < rows.length; index += 1) {
          const next = rows[index];
          inner = nextFence(next, inner);
          if (!inner) {
            const nested = directive.exec(next);
            if (nested && !single.has(nested[1])) depth += 1;
            else if (next.trim() === ':::') depth -= 1;
            if (!depth) break;
          }
          body.push(next);
        }
        if (depth) throw new MarkdownError(`Falta cerrar el bloque :::${start[1]} con una línea «:::».`);
      }
      output.push(renderDirective(start[1], start[2].trim(), body));
    } else if (line.trim() === '$$') {
      const end = rows.findIndex((row, at) => at > index && row.trim() === '$$');
      if (end < 0) throw new MarkdownError('Falta cerrar la ecuación con una línea «$$».');
      flush();
      const equation = rows.slice(index + 1, end).join('\n');
      output.push(`<div class="knote-equation" data-empty="${!equation.trim()}">${escapeHtml(equation) || '<br>'}</div>`);
      index = end;
    } else plain.push(line);
  }
  flush();
  return output.join('');
}

export function markdownToHtml(source: string): string {
  return render(source.replace(/^knote-rich-v1:/, '').replace(/\r\n?/g, '\n').replaceAll('\0', ''));
}
export function markdownToContent(source: string): string {
  const html = markdownToHtml(source);
  return html ? RICH_PREFIX + html : '';
}

// ---- The editor's HTML to Markdown

interface Element { tag: string; attributes: Record<string, string>; children: Node[]; start: number; end: number }
interface Text { tag: ''; text: string; start: number; end: number }
type Node = Element | Text;
const voidTags = new Set(['br', 'hr', 'img', 'input']);
const isText = (node: Node): node is Text => node.tag === '';

export function parseHtml(html: string): Node[] {
  const root: Element = { tag: '#root', attributes: {}, children: [], start: 0, end: html.length };
  const open = [root];
  const pattern = /<!--[\s\S]*?-->|<(\/?)([a-z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+|</gi;
  for (const match of html.matchAll(pattern)) {
    const [raw, closing, name, source] = match;
    const start = match.index;
    const end = start + raw.length;
    if (raw.startsWith('<!--')) continue;
    if (!name) { open.at(-1)!.children.push({ tag: '', text: decodeEntities(raw), start, end }); continue; }
    const tag = name.toLowerCase();
    if (closing) {
      const at = open.map((element) => element.tag).lastIndexOf(tag);
      if (at > 0) for (const element of open.splice(at)) element.end = end;
      continue;
    }
    const attributes: Record<string, string> = {};
    for (const [, key, double, quoted, bare] of source.matchAll(/([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) attributes[key.toLowerCase()] = decodeEntities(double ?? quoted ?? bare ?? '');
    const element: Element = { tag, attributes, children: [], start, end };
    open.at(-1)!.children.push(element);
    if (!voidTags.has(tag)) open.push(element);
  }
  for (const element of open.slice(1)) element.end = html.length;
  return root.children;
}
const has = (element: Element, name: string) => (element.attributes.class ?? '').split(/\s+/).includes(name);
const elements = (nodes: Node[]) => nodes.filter((node): node is Element => !isText(node));

function plainText(nodes: Node[]): string {
  return nodes.map((node) => (isText(node) ? node.text : node.tag === 'br' ? '\n' : node.tag === 'svg' ? '' : plainText(node.children))).join('');
}

function escapeText(value: string): string {
  let result = value.replace(/[\\`*]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|<(?=[a-z/!])|\[(?=[^\]]*\]\()/giu, '\\$&');
  for (const mark of ['==', '++', '~~']) if (result.split(mark).length > 2) result = result.replaceAll(mark, [...mark].map((character) => '\\' + character).join(''));
  return result;
}
function wrap(mark: string, content: string): string {
  // Markdown does not accept spaces next to the marks.
  const [, before, inner, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(content)!;
  return inner ? before + mark + inner + mark + after : content;
}
/** Square brackets without their pair would end the text of a link too soon. */
const linkText = (value: string) => /^(?:[^[\]\\]|\\[\s\S]|\[(?:[^[\]\\]|\\[\s\S])*\])*$/.test(value) ? value : value.replace(/\\[\s\S]|[[\]]/g, (found) => found.length > 1 ? found : '\\' + found);
function inlineMarkdown(nodes: Node[]): string {
  return nodes.map((node, index) => {
    if (isText(node)) {
      const value = escapeText(node.text.replace(/\n/g, ' '));
      const before = nodes[index - 1];
      return before?.tag === 'a' && LINK_COLOR.test(value) ? '\\' + value : value;
    }
    const content = () => inlineMarkdown(node.children);
    switch (node.tag) {
      case 'br': return '\n';
      case 'strong': case 'b': return wrap('**', content());
      case 'em': case 'i': return wrap('*', content());
      case 'del': case 's': case 'strike': return wrap('~~', content());
      case 'u': return wrap('++', content());
      case 'mark': {
        const tint = color(node.attributes['data-knote-color']);
        return tint ? `<mark color="${tint}">${content()}</mark>` : wrap('==', content());
      }
      case 'code': {
        const source = plainText(node.children);
        const fence = source.includes('`') ? '``' : '`';
        return source ? `${fence}${source.startsWith('`') ? ' ' : ''}${source}${source.endsWith('`') ? ' ' : ''}${fence}` : '';
      }
      case 'a': {
        const label = content();
        const tint = color(node.attributes['data-knote-text-color']);
        return node.attributes.href && label.trim() ? `[${linkText(label)}](${markdownAddress(node.attributes.href)})${tint ? `{${tint}}` : ''}` : label;
      }
      case 'img': return `![${node.attributes.alt ?? ''}](${node.attributes.src ?? ''})`;
      case 'span': {
        if (has(node, 'knote-callout-icon')) return '';
        const tint = color(node.attributes['data-knote-text-color']);
        const size = /font-size:\s*([\d.]+)pt/.exec(node.attributes.style ?? '')?.[1];
        const styles = [size && `font-size:${size}pt`, tint && `color:${tint}`].filter(Boolean).join(';');
        return styles ? `<span style="${styles}">${content()}</span>` : content();
      }
      case 'input': case 'svg': return '';
      default: return content();
    }
  }).join('');
}
const trimBreak = (value: string) => value.replace(/\n$/, '');
/** Text that would read as the beginning of a list, a heading or a quote. */
const paragraphText = (nodes: Node[]) => trimBreak(inlineMarkdown(nodes)).split('\n')
  .map((line) => line.replace(/^(\s*)(#{1,6}(?=\s)|>|[-+](?=\s)|:::|\$\$|\|)/, '$1\\$2').replace(/^(\s*\d+)([.)])(?=\s)/, '$1\\$2').replace(/^(-{3,}|={3,})$/, '\\$1')).join('\n');

const blockTags = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'dl', 'blockquote', 'pre', 'hr', 'details', 'figure', 'table']);
function listMarkdown(element: Element): string {
  let number = Number(element.attributes.start ?? 1) || 1;
  return elements(element.children).map((item) => {
    const task = item.attributes['data-task'];
    const mark = element.tag === 'ol' ? `${number++}. ` : '- ';
    const own = item.children.filter((child) => isText(child) || !blockTags.has(child.tag) || child.tag === 'p');
    const nested = elements(item.children).filter((child) => blockTags.has(child.tag) && child.tag !== 'p');
    const first = (task === undefined ? '' : task === 'true' ? '[x] ' : '[ ] ') + paragraphText(own);
    const indent = ' '.repeat(mark.length);
    return [first, ...nested.map(blockMarkdown)].filter(Boolean).join('\n').split('\n').map((line, index) => (index ? (line ? indent + line : '') : mark + line)).join('\n');
  }).join('\n');
}

function readTable(element: Element): TableData | null {
  try {
    const data = JSON.parse(element.attributes['data-knote-table'] ?? '') as TableData;
    return Array.isArray(data?.headers) && Array.isArray(data.rows) ? data : null;
  } catch { return null; }
}
const isComponent = (element: Element) => has(element, 'knote-component');
const componentOf = (element: Element): ComponentData | null => readComponent(element.attributes['data-knote-component'], element.attributes['data-knote-data']);
function tableMarkdown(data: TableData): string {
  const cell = (plain: unknown, html?: string) => (html ? inlineMarkdown(parseHtml(html)) : escapeText(String(plain ?? ''))).replaceAll('|', '\\|').replaceAll('\n', '<br>');
  const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
  const body = [
    row(data.headerless ? data.headers.map(() => '') : data.headers.map((value, column) => cell(value, data.headerHtml?.[column]))),
    row(data.headers.map((_, column) => ({ center: ':---:', right: '---:', left: '---' })[data.align?.[column] ?? 'left'])),
    ...data.rows.map((values, index) => row(values.map((value, column) => cell(value, data.rowHtml?.[index]?.[column])))),
  ].join('\n');
  const heading = [data.caption && data.caption !== 'Tabla' ? data.caption.replaceAll('\n', ' ') : '', tableStyleMarkdown(data)].filter(Boolean).join(' ');
  return heading ? `:::table ${heading}\n${body}\n:::` : body;
}

function fencedCode(source: string, language = ''): string {
  const longest = Math.max(2, ...[...source.matchAll(/`+/g)].map(([run]) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${language === 'plaintext' ? '' : language}\n${source}\n${fence}`;
}

function blockMarkdown(node: Node): string {
  if (isText(node)) return paragraphText([node]);
  const { tag, children, attributes } = node;
  if (/^h[1-4]$/.test(tag)) return `${'#'.repeat(Number(tag[1]))} ${trimBreak(inlineMarkdown(children)).replaceAll('\n', ' ')}`.trimEnd();
  if (tag === 'ul' || tag === 'ol') return listMarkdown(node);
  if (tag === 'hr') return has(node, 'knote-page-break') ? ':::page-break' : '---';
  if (tag === 'pre') return fencedCode(trimBreak(plainText(children)), attributes['data-language']);
  if (tag === 'blockquote') {
    const blocks = elements(children).some((child) => blockTags.has(child.tag));
    return (blocks ? nodesMarkdown(children) : paragraphText(children)).split('\n').map((line) => `> ${line}`.trimEnd()).join('\n');
  }
  if (tag === 'details') {
    const summary = elements(children).find((child) => child.tag === 'summary');
    const body = children.filter((child) => child !== summary).flatMap((child) => (!isText(child) && child.tag === 'div' && !child.attributes.class ? child.children : [child]));
    return `:::toggle ${'open' in attributes ? '+ ' : ''}${trimBreak(inlineMarkdown(summary?.children ?? [])).replaceAll('\n', ' ')}\n${nodesMarkdown(body)}\n:::`;
  }
  if (tag === 'dl') {
    const items = elements(children);
    return items.flatMap((item, index) => (item.tag === 'dt' ? [`:::definition ${plainText(item.children).trim()}\n${items[index + 1]?.tag === 'dd' ? paragraphText(items[index + 1].children) : ''}\n:::`] : [])).join('\n\n');
  }
  if (tag === 'figure') {
    const image = elements(children).find((child) => child.tag === 'img');
    const caption = plainText(elements(children).find((child) => child.tag === 'figcaption')?.children ?? []).trim();
    const width = Number(attributes['data-width'] ?? 100);
    return `![${image?.attributes.alt ?? ''}${width < 100 ? `|${Math.round(width)}` : ''}](${image?.attributes.src ?? ''}${caption ? ` "${caption.replace(/["\\]/g, '\\$&').replaceAll('\n', ' ')}"` : ''})`;
  }
  if (tag === 'div') {
    if (isComponent(node)) { const data = componentOf(node); return data ? componentMarkdown(data) : ''; }
    if (has(node, 'knote-table-block')) { const data = readTable(node); return data ? tableMarkdown(data) : ''; }
    if (has(node, 'knote-toc')) return ':::toc';
    if (has(node, 'knote-equation')) return `$$\n${trimBreak(plainText(children))}\n$$`;
    if (has(node, 'knote-callout')) {
      const kind = attributes['data-knote-callout'] === 'plain' ? 'plain' : attributes['data-knote-icon'] ?? 'archive';
      const tint = color(attributes['data-knote-color']);
      const body = elements(children).filter((child) => child.tag === 'p').map((child) => paragraphText(child.children)).join('\n');
      return `:::callout ${kind}${tint && tint !== CALLOUT_COLOR ? ` ${tint}` : ''}\n${body}\n:::`;
    }
    if (has(node, 'knote-preview-columns')) {
      const columns = elements(children);
      return `:::columns ${columns.length}\n${columns.map((column) => `:::column\n${nodesMarkdown(column.children)}`).join('\n')}\n:::`;
    }
    if (elements(children).some((child) => blockTags.has(child.tag))) return nodesMarkdown(children);
  }
  return paragraphText(children);
}
const nodesMarkdown = (nodes: Node[]) => nodes.filter((node) => !isText(node) || node.text.trim()).map(blockMarkdown).filter(Boolean).join('\n\n');

// ---- Documents as a list of blocks

export interface Block { html: string; markdown: string }

/** Top-level blocks exactly as they are stored, so that editing one leaves the rest untouched. */
export function contentBlocks(content: string): Block[] {
  const html = content.startsWith(RICH_PREFIX) ? content.slice(RICH_PREFIX.length) : markdownToHtml(content);
  return parseHtml(html).filter((node) => !isText(node) || node.text.trim())
    .map((node) => ({ html: isText(node) ? `<p>${escapeHtml(node.text)}</p>` : html.slice(node.start, node.end), markdown: blockMarkdown(node) }));
}
export function blocksContent(blocks: readonly Pick<Block, 'html'>[]): string {
  return blocks.length ? RICH_PREFIX + blocks.map((block) => block.html).join('') : '';
}
export function contentMarkdown(content: string): string {
  return contentBlocks(content).map((block) => block.markdown).filter(Boolean).join('\n\n');
}

/** Replaces words where they are and keeps the formatting around them. */
export function replaceInHtml(html: string, find: string, replacement: string, all: boolean): { html: string; count: number } {
  const edits: { start: number; end: number; html: string }[] = [];
  let count = 0;
  const swap = (value: string) => {
    if (!value.includes(find) || (count && !all)) return value;
    if (all) { count += value.split(find).length - 1; return value.replaceAll(find, () => replacement); }
    count += 1;
    return value.replace(find, () => replacement);
  };

  const flow = (nodes: Node[], code: boolean): void => {
    const pieces: { text: string; start: number; end: number }[] = [];
    const settle = () => {
      const whole = pieces.map((piece) => piece.text).join('');
      const found: number[] = [];
      for (let at = whole.indexOf(find); at >= 0 && (all || !(count + found.length)); at = whole.indexOf(find, at + find.length)) found.push(at);
      count += found.length;
      let offset = 0;
      for (const piece of found.length ? pieces : []) {
        const [from, to] = [offset, offset + piece.text.length];
        offset = to;
        let next = '';
        let position = from;
        let touched = false;
        for (const at of found) {
          const end = at + find.length;
          if (end <= from || at >= to) continue;
          touched = true;
          next += whole.slice(position, Math.max(position, at));
          if (at >= from) next += replacement;
          position = Math.min(to, end);
        }
        if (touched) {
          const updated = escapeHtml(next + whole.slice(position, to));
          edits.push({ start: piece.start, end: piece.end, html: code ? updated : updated.replaceAll('\n', '<br>') });
        }
      }
      pieces.length = 0;
    };
    const walk = (items: Node[]) => {
      for (const node of items) {
        if (isText(node)) pieces.push(node);
        else if (node.tag === 'br') pieces.push({ text: '\n', start: node.start, end: node.end });
        else if (isComponent(node)) {
          settle();
          const data = componentOf(node);
          const before = count;
          const next = data && mapTexts(data, swap);
          if (next && count !== before) edits.push({ start: node.start, end: node.end, html: componentHtml(next) });
        } else if (has(node, 'knote-table-block')) {
          settle();
          const data = readTable(node);
          if (!data) continue;
          const before = count;
          const headers = data.headers.map(swap);
          const rows = data.rows.map((row) => row.map(swap));
          if (count === before) continue;
          // A cell with formatting keeps it only when its words did not change.
          const headerHtml = data.headerHtml?.map((value, column) => (headers[column] === data.headers[column] ? value : ''));
          const rowHtml = data.rowHtml?.map((row, index) => row.map((value, column) => (rows[index]?.[column] === data.rows[index]?.[column] ? value : '')));
          const json = JSON.stringify({ ...data, headers, rows, ...(headerHtml ? { headerHtml } : {}), ...(rowHtml ? { rowHtml } : {}) });
          const raw = html.slice(node.start, node.end);
          edits.push({ start: node.start, end: node.end, html: raw.replace(/data-knote-table="[^"]*"/, () => `data-knote-table="${escapeHtml(json)}"`) });
        } else if (node.tag === 'svg' || has(node, 'knote-toc')) settle();
        else if (blockTags.has(node.tag) || ['li', 'dt', 'dd', 'summary', 'figcaption'].includes(node.tag)) {
          settle();
          flow(node.children, code || node.tag === 'pre');
        } else walk(node.children);
      }
    };
    walk(nodes);
    settle();
  };
  flow(parseHtml(html), false);
  if (!count) {
    // An address is not seen in the page, but it is what someone who wants to correct a link looks for.
    const address = linkAddress(replacement);
    const next = address && html.replaceAll(`<a href="${escapeHtml(find)}"`, () => (count && !all ? `<a href="${escapeHtml(find)}"` : (count += 1, `<a href="${escapeHtml(address)}"`)));
    if (next && count) return { html: next, count };
  }
  let result = html;
  for (const edit of edits.sort((left, right) => right.start - left.start)) result = result.slice(0, edit.start) + edit.html + result.slice(edit.end);
  return { html: result, count };
}

export function contentText(content: string): string {
  const html = content.startsWith(RICH_PREFIX) ? content.slice(RICH_PREFIX.length) : null;
  if (html === null) return content;
  const read = (nodes: Node[]): string => nodes.map((node) => {
    if (isText(node)) return node.text;
    if (node.tag === 'br') return '\n';
    if (node.tag === 'svg') return '';
    if (isComponent(node)) { const data = componentOf(node); return data ? componentText(data) + '\n' : ''; }
    if (has(node, 'knote-table-block')) { const data = readTable(node); return data ? [data.caption, ...data.headers, ...data.rows.flat()].join(' ') + '\n' : ''; }
    return read(node.children) + (blockTags.has(node.tag) || ['li', 'dt', 'dd', 'summary', 'figcaption'].includes(node.tag) ? '\n' : '');
  }).join('');
  return read(parseHtml(html)).replace(/\n{2,}/g, '\n').trim();
}

/** Every address a document leads to, also from its tables and its components. */
export function contentLinks(content: string): string[] {
  if (!content.startsWith(RICH_PREFIX)) return contentLinks(RICH_PREFIX + markdownToHtml(content));
  const found: string[] = [];
  const addresses = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(addresses);
    else if (value && typeof value === 'object') Object.entries(value).forEach(([key, item]) => { if (key === 'url' && typeof item === 'string') found.push(item); else addresses(item); });
  };
  const walk = (nodes: Node[]): void => {
    for (const node of elements(nodes)) {
      if (has(node, 'knote-toc')) continue;
      if (node.tag === 'a' && node.attributes.href) found.push(node.attributes.href);
      if (isComponent(node)) {
        const data = componentOf(node);
        if (data) { addresses(data); found.push(...writtenLinks(data).flatMap((target) => linkAddress(target) ?? [])); }
      } else if (has(node, 'knote-table-block')) {
        const data = readTable(node);
        for (const html of [...data?.headerHtml ?? [], ...(data?.rowHtml ?? []).flat()]) if (html) walk(parseHtml(html));
      } else walk(node.children);
    }
  };
  walk(parseHtml(content.slice(RICH_PREFIX.length)));
  return found;
}
