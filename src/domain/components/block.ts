import { componentShape, normalizeComponent, type ComponentData } from './catalog.js';
import { withoutSolutions } from './exam.js';

const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const entities: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#039;': "'", '&amp;': '&' };
export const escapeAttribute = (value: string): string => value.replace(/[&<>"']/g, (character) => escapes[character]);
export const unescapeAttribute = (value: string): string => value.replace(/&(?:lt|gt|quot|amp|#0?39);/g, (entity) => entities[entity]);

/** How a component is kept inside a document. */
export function componentHtml(data: ComponentData): string {
  const { type, ...fields } = data;
  return `<div class="knote-component" contenteditable="false" data-knote-component="${type}" data-knote-data="${escapeAttribute(JSON.stringify(fields))}"><br></div>`;
}
export function readComponent(type: string | undefined, json: string | undefined): ComponentData | null {
  if (!componentShape(type)) return null;
  try { return normalizeComponent({ ...JSON.parse(json || '{}') as object, type }); } catch { return normalizeComponent({ type }); }
}

const stored = /<div class="knote-component"[^>]*? data-knote-component="([\w-]+)" data-knote-data="([^"]*)"[^>]*><br><\/div>/g;
/** Changes the components of a document without touching anything else. */
export function mapComponents(content: string, change: (data: ComponentData, index: number) => ComponentData): string {
  let index = 0;
  return content.replace(stored, (whole, type: string, json: string) => {
    const data = readComponent(type, unescapeAttribute(json));
    if (!data) return whole;
    const next = change(data, index++);
    return next === data ? whole : componentHtml(next);
  });
}
export function componentsOf(content: string): ComponentData[] {
  const found: ComponentData[] = [];
  mapComponents(content, (data) => { found.push(data); return data; });
  return found;
}
/** A published exam must not carry its answers inside. */
export function hideSolutions(content: string): string {
  return content.includes('data-knote-component="question"') ? mapComponents(content, withoutSolutions) : content;
}

/** How agents write one: the fields as JSON, one line for each. */
export function componentMarkdown(data: ComponentData): string {
  const { type, ...fields } = data;
  const rows = Object.entries(fields).map(([key, value]) => (Array.isArray(value) && value.some((item) => typeof item === 'object')
    ? `  ${JSON.stringify(key)}: [\n${value.map((item) => `    ${JSON.stringify(item)}`).join(',\n')}\n  ]` : `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`));
  return `:::${type}\n{\n${rows.join(',\n')}\n}\n:::`;
}
