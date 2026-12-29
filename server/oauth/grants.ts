import { createHash, randomBytes } from 'node:crypto';
import { getDatabase } from '../mongodb.js';
import type { Access } from '../mcp/store.js';

/**
 * What a person allowed an application to do, and the tokens that prove it. Only hashes are stored.
 * Every token is for the MCP of this KNote: there is no other resource they could be used against.
 */
export type OAuthAccess = Exclude<Access, 'create'>;
export interface GrantDocument { _id: string; owner: string; clientId: string; name: string; place: string; access: OAuthAccess; createdAt: Date; usedAt: Date; expiresAt: Date }
interface CodeDocument { _id: string; grant: string; owner: string; clientId: string; name: string; place: string; redirectUri: string; challenge: string; access: OAuthAccess; used: boolean; expiresAt: Date }
interface TokenDocument { _id: string; kind: 'access' | 'refresh'; grant: string; expiresAt: Date; rotatedAt?: Date }

export const ACCESS_SECONDS = 60 * 60;
const CODE_SECONDS = 5 * 60;
const IDLE_DAYS = 90;
/** A client may repeat a refresh whose answer got lost, or do two at once. */
const REPEAT_SECONDS = 120;

const codes = async () => (await getDatabase()).collection<CodeDocument>('oauth_codes');
const grants = async () => (await getDatabase()).collection<GrantDocument>('oauth_grants');
const tokens = async () => (await getDatabase()).collection<TokenDocument>('oauth_tokens');

export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const secret = (prefix: string) => prefix + randomBytes(32).toString('base64url');
const later = (seconds: number) => new Date(Date.now() + seconds * 1000);
const alive = (document: { expiresAt: Date } | null) => document !== null && document.expiresAt.getTime() > Date.now();

export const SCOPES: Record<OAuthAccess, string> = { read: 'knote:read', edit: 'knote:read knote:edit', full: 'knote:read knote:edit knote:full' };
export function requestedAccess(scope: string): OAuthAccess {
  // The most powerful level is never proposed: whoever wants it chooses it.
  const asked = scope.split(' ');
  return !asked.some((item) => item.startsWith('knote:')) || asked.includes('knote:edit') || asked.includes('knote:full') ? 'edit' : 'read';
}

export async function createCode(details: Omit<CodeDocument, '_id' | 'grant' | 'used' | 'expiresAt'>): Promise<string> {
  const code = secret('kn_code_');
  await (await codes()).insertOne({ _id: digest(code), ...details, grant: randomBytes(18).toString('base64url'), used: false, expiresAt: later(CODE_SECONDS) });
  return code;
}

export interface TokenSet { access_token: string; token_type: 'Bearer'; expires_in: number; refresh_token: string; scope: string }
async function issue(grant: string, access: OAuthAccess): Promise<TokenSet> {
  const [accessToken, refreshToken] = [secret('kn_at_'), secret('kn_rt_')];
  const collection = await tokens();
  await collection.insertOne({ _id: digest(accessToken), kind: 'access', grant, expiresAt: later(ACCESS_SECONDS) });
  await collection.insertOne({ _id: digest(refreshToken), kind: 'refresh', grant, expiresAt: later(IDLE_DAYS * 86_400) });
  return { access_token: accessToken, token_type: 'Bearer', expires_in: ACCESS_SECONDS, refresh_token: refreshToken, scope: SCOPES[access] };
}
async function endGrant(id: string): Promise<void> {
  // The grant first: without it the tokens are already worthless.
  await (await grants()).deleteOne({ _id: id });
  await (await tokens()).deleteMany({ grant: id });
}

export async function redeemCode(input: { code: string; clientId: string; redirectUri: string; verifier: string }): Promise<TokenSet | null> {
  const collection = await codes();
  const code = await collection.findOne({ _id: digest(input.code) });
  if (!code || !alive(code) || code.clientId !== input.clientId || code.redirectUri !== input.redirectUri) return null;
  if (!/^[\w.~-]{43,128}$/.test(input.verifier) || createHash('sha256').update(input.verifier).digest('base64url') !== code.challenge) return null;
  const { modifiedCount } = await collection.updateOne({ _id: code._id, used: false }, { $set: { used: true } });
  if (!modifiedCount) {
    // Used twice: someone else may have it, so what came out of it ends too.
    await endGrant(code.grant);
    return null;
  }
  const now = new Date();
  const { owner, clientId, name, place, access } = code;
  await (await grants()).insertOne({ _id: code.grant, owner, clientId, name, place, access, createdAt: now, usedAt: now, expiresAt: later(IDLE_DAYS * 86_400) });
  return await issue(code.grant, access);
}

export async function refresh(value: string, clientId: string): Promise<TokenSet | null> {
  const collection = await tokens();
  const token = await collection.findOne({ _id: digest(value), kind: 'refresh' });
  if (!token || !alive(token)) return null;
  const grant = await (await grants()).findOne({ _id: token.grant });
  if (!grant || !alive(grant) || grant.clientId !== clientId) return null;
  const { modifiedCount } = await collection.updateOne({ _id: token._id, rotatedAt: { $exists: false } }, { $set: { rotatedAt: new Date() } });
  if (!modifiedCount && token.rotatedAt && Date.now() - token.rotatedAt.getTime() > REPEAT_SECONDS * 1000) {
    await endGrant(grant._id);
    return null;
  }
  await (await grants()).updateOne({ _id: grant._id }, { $set: { expiresAt: later(IDLE_DAYS * 86_400) } });
  return await issue(grant._id, grant.access);
}

export async function grantOf(accessToken: string): Promise<GrantDocument | null> {
  const token = await (await tokens()).findOne({ _id: digest(accessToken), kind: 'access' });
  if (!token || !alive(token)) return null;
  const grant = await (await grants()).findOne({ _id: token.grant });
  if (!grant || !alive(grant)) return null;
  if (Date.now() - grant.usedAt.getTime() > 5 * 60_000) await (await grants()).updateOne({ _id: grant._id }, { $set: { usedAt: new Date() } });
  return grant;
}
/** An application gives back what it has (RFC 7009). */
export async function giveBack(value: string): Promise<void> {
  const token = await (await tokens()).findOne({ _id: digest(value) });
  if (token) await endGrant(token.grant);
}

export async function grantsOf(owner: string) {
  const found = await (await grants()).find({ owner }).sort({ createdAt: -1 }).limit(50).toArray();
  return found.filter(alive).map(({ _id, name, place, access, createdAt, usedAt }) => ({ id: _id, name, place, access, createdAt: createdAt.getTime(), usedAt: usedAt.getTime() }));
}
export async function removeGrant(owner: string, id: string): Promise<void> {
  if (await (await grants()).findOne({ _id: id, owner })) await endGrant(id);
}
