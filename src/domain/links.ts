/** Links and coloured text, read in the same way by the editor, the components, the PDF and the agents. */

/** Where KNote lives. A link copied from the browser is a link to a page of one's own. */
export const HOME = 'https://knote.karmancos.space';
const PAGE_ID = /^(?:page-|shared-[\da-f]{24}-)[\w-]+$/i;
const EMAIL = /^[^\s@/:?#]+@[^\s@/:?#]+\.\p{L}{2,}$/u;
const DOMAIN = /^(?:[\p{L}\d](?:[\p{L}\d-]*[\p{L}\d])?\.)+\p{L}{2,}(?::\d+)?(?:[/?#]\S*)?$/u;
const LOCAL = /^(?:localhost|\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?(?:[/?#]\S*)?$/i;
/** «README.md» is a file somebody mentions, not a web in Moldova. */
const FILE = /^[^/?#:@]+\.(?:mdx?|txt|pdf|docx?|xlsx?|pptx?|csv|json|ya?ml|toml|html?|css|scss|[cm]?[jt]sx?|vue|py|rb|rs|go|java|kt|sh|sql|xml|svg|png|jpe?g|gif|webp|zip)$/i;

/**
 * What somebody wrote as an address, ready to use: «example.com», an e-mail or the id of a page also count.
 * Null when it leads nowhere or is not safe to open.
 */
export function readAddress(value: string): string | null {
  const typed = value.trim().replaceAll("'", '%27');
  if (!typed || typed.length > 2_000 || /[\s"<>]/.test(typed)) return null;
  if (typed.startsWith('#')) return typed.length > 1 ? typed : null;
  if (PAGE_ID.test(typed)) return '#' + typed;
  if (/^https?:/i.test(typed)) {
    try { return /^https?:\/\/[^/?#]/i.test(typed) && new URL(typed).hostname ? typed : null; } catch { return null; }
  }
  if (/^(?:mailto|tel):./i.test(typed)) return typed;
  if (EMAIL.test(typed)) return 'mailto:' + typed;
  if (LOCAL.test(typed)) return 'http://' + typed;
  return DOMAIN.test(typed) ? 'https://' + typed : null;
}
/** The address of a link inside a text, where names of files are more common than webs without https. */
export const linkAddress = (value: string): string | null => FILE.test(value.trim()) ? null : readAddress(value);

/** The page an address opens, when it is one of KNote. */
export function pageOf(address: string, origin = HOME): string | null {
  let id = address.startsWith('#') ? address.slice(1) : '';
  if (!id) {
    try {
      const url = new URL(address);
      if ((url.origin === origin || url.origin === HOME) && url.pathname === '/') id = url.hash.slice(1);
    } catch { return null; }
  }
  try { return decodeURIComponent(id) || null; } catch { return id || null; }
}
/** An address as it is shown when nobody gave it a text. */
export function shortAddress(address: string): string {
  const short = address.replace(/^(?:https?:\/\/(?:www\.)?|mailto:|tel:)/i, '').replace(/\/$/, '');
  try { return decodeURI(short); } catch { return short; }
}

/** `[text](address)`, with its own colour if `{#rrggbb}` follows. Addresses may have brackets inside, as those of Wikipedia. */
export const LINK = /\[((?:[^[\]]|\[[^[\]]*\])+)\]\(\s*<?((?:[^\s()<>]|\([^\s()<>]*\))+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)(?:\{(#[\da-f]{6})\})?/gi;
/** A colour right after a link. */
export const LINK_COLOR = /^\{(#[\da-f]{6})\}/i;
/** An address as Markdown can hold it: unpaired brackets would end the link too soon. */
export function markdownAddress(address: string): string {
  const paired = !/[()]/.test(address.replace(/\([^\s()]*\)/g, ''));
  return paired ? address : address.replaceAll('(', '%28').replaceAll(')', '%29');
}

const hex = (value: string | null | undefined): string | null => value && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : null;
const attribute = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll("'", '&#39;');

/** The opening tag of a link. Without a colour of its own it takes the red of KNote. */
export function linkTag(address: string, color?: string | null): string {
  const tint = hex(color);
  return `<a href="${attribute(address)}"${tint ? ` data-knote-text-color="${tint}" style="color:${tint}"` : ''}>`;
}

/** The few HTML tags that say something Markdown cannot: colour, size, underline and line breaks. */
export function styleTag(name: string, attributes: string): string | null {
  const tag = name.toLowerCase();
  if (tag === 'br' || tag === 'u') return `<${tag}>`;
  const tint = hex(/color\s*[:=]\s*["']?(#[\da-f]{6})/i.exec(attributes)?.[1]);
  if (tag === 'mark') return tint ? `<mark data-knote-color="${tint}" style="--knote-highlight-color:${tint}">` : '<mark>';
  if (tag !== 'span') return null;
  const size = Number(/(?:font-)?size\s*[:=]\s*["']?(\d+(?:\.\d+)?)/i.exec(attributes)?.[1]);
  const styles = [size >= 1 && size <= 180 && `font-size:${Math.round(size * 10) / 10}pt`, tint && `color:${tint}`].filter(Boolean);
  return styles.length ? `<span${tint ? ` data-knote-text-color="${tint}"` : ''} style="${styles.join(';')}">` : null;
}
