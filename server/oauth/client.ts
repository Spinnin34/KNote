import { lookup } from 'node:dns/promises';
import { randomBytes } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import type { Collection } from 'mongodb';
import { isRecord } from '../cloud-http.js';
import { getDatabase } from '../mongodb.js';

/** An application that asks to be connected. What it says about itself is not verified: only where it receives the answer is certain. */
export interface OAuthClient { id: string; name: string; redirectUris: string[] }
interface ClientDocument { _id: string; name: string; redirectUris: string[]; createdAt: Date; expiresAt?: Date }

const UNUSED_DAYS = 30;
const DOCUMENT_BYTES = 64 * 1024;
export const clientsOf = async (): Promise<Collection<ClientDocument>> => (await getDatabase()).collection<ClientDocument>('oauth_clients');

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
// Desktop editors receive the answer through their own address. A scheme with a dot belongs to the domain it is named after.
const APP_SCHEMES = new Set(['cursor:', 'vscode:', 'vscode-insiders:', 'windsurf:', 'zed:', 'claude:', 'codex:']);

function parse(value: string): URL | null {
  try { return new URL(value); } catch { return null; }
}
export function safeRedirectUri(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 1_000 || /[\s\\\0]/.test(value)) return false;
  const url = parse(value);
  if (!url || url.hash || value.includes('#') || url.username || url.password) return false;
  if (url.protocol === 'https:') return true;
  if (url.protocol === 'http:') return LOOPBACK.has(url.hostname);
  return APP_SCHEMES.has(url.protocol) || /^[a-z][\w-]*(\.[\w-]+)+:$/.test(url.protocol);
}
/** Exactly one of those registered. Programs on this computer choose their port each time. */
export function allowsRedirect(client: OAuthClient, value: string): boolean {
  if (!safeRedirectUri(value)) return false;
  if (client.redirectUris.includes(value)) return true;
  const wanted = new URL(value);
  if (wanted.protocol !== 'http:') return false;
  return client.redirectUris.some((item) => {
    const url = new URL(item);
    return url.protocol === 'http:' && url.hostname === wanted.hostname && url.pathname === wanted.pathname && url.search === wanted.search;
  });
}
/** Where the user goes back to, in words they can recognise. */
export function redirectPlace(value: string): string {
  const url = new URL(value);
  if (url.protocol === 'https:') return url.host;
  return url.protocol === 'http:' ? 'una aplicación de este dispositivo' : `la aplicación ${url.protocol.slice(0, -1)}`;
}

function readMetadata(value: unknown): Pick<OAuthClient, 'name' | 'redirectUris'> | null {
  if (!isRecord(value) || !Array.isArray(value.redirect_uris)) return null;
  const redirectUris = value.redirect_uris as unknown[];
  if (!redirectUris.length || redirectUris.length > 20 || !redirectUris.every(safeRedirectUri)) return null;
  const name = typeof value.client_name === 'string' ? value.client_name.replace(/[\p{C}\p{Z}]+/gu, ' ').trim().slice(0, 80) : '';
  return { name: name || 'Aplicación sin nombre', redirectUris: redirectUris as string[] };
}

/** Dynamic registration (RFC 7591). Anyone may register, so what is never used disappears. */
export async function registerClient(value: unknown): Promise<OAuthClient | null> {
  const metadata = readMetadata(value);
  if (!metadata) return null;
  const id = 'knc_' + randomBytes(18).toString('base64url');
  await (await clientsOf()).insertOne({ _id: id, ...metadata, createdAt: new Date(), expiresAt: new Date(Date.now() + UNUSED_DAYS * 86_400_000) });
  return { id, ...metadata };
}
export async function keepClient(id: string): Promise<void> {
  if (!id.startsWith('https:')) await (await clientsOf()).updateOne({ _id: id }, { $unset: { expiresAt: '' } });
}

const internal = new BlockList();
for (const [address, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const) internal.addSubnet(address, prefix, 'ipv4');
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
const reserved6 = new BlockList();
for (const [address, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) reserved6.addSubnet(address, prefix, 'ipv6');
export function publicAddress(address: string): boolean {
  if (isIP(address) === 4) return !internal.check(address, 'ipv4');
  return isIP(address) === 6 && global6.check(address, 'ipv6') && !reserved6.check(address, 'ipv6');
}

/** Whether an address chosen by someone else can be opened from here: https, by name, and never towards the inner network. */
export async function leadsOutside(url: URL): Promise<boolean> {
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !url.hostname.includes('.') || isIP(url.hostname) || url.hostname.startsWith('[')) return false;
  const addresses = await lookup(url.hostname, { all: true });
  return addresses.length > 0 && addresses.every(({ address }) => publicAddress(address));
}

/** A client whose id is the address of a document about itself, as ChatGPT does. The address is chosen by whoever asks, so it must never reach the inner network. */
async function fetchClient(id: string): Promise<OAuthClient | null> {
  const url = parse(id);
  if (!url || url.href !== id || url.hash || url.pathname === '/' || !await leadsOutside(url)) return null;
  // Following a redirect would skip the check above.
  const response = await fetch(url, { redirect: 'error', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5_000) });
  if (response.status !== 200 || !response.body) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.length;
    if (size > DOCUMENT_BYTES) { await reader.cancel(); return null; }
    chunks.push(part.value);
  }
  const document = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  if (!isRecord(document) || document.client_id !== id) return null;
  const metadata = readMetadata(document);
  return metadata && { id, ...metadata };
}

export async function findClient(id: string): Promise<OAuthClient | null> {
  if (id.startsWith('https:')) return id.length > 500 ? null : await fetchClient(id).catch(() => null);
  if (!/^knc_[\w-]{24}$/.test(id)) return null;
  const client = await (await clientsOf()).findOne({ _id: id });
  return client && { id, name: client.name, redirectUris: client.redirectUris };
}
