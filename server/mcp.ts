import { createHash, randomBytes } from 'node:crypto';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { agentName } from '../src/domain/live/agents.js';
import { authenticatedProfile, cloudError, cloudResponse, isRecord, readJson, requireSameOrigin } from './cloud-http.js';
import type { Access, Session } from './mcp/store.js';
import { createServer } from './mcp/tools.js';
import { handleUpload } from './mcp/uploads.js';
import { getDatabase } from './mongodb.js';
import { challenge } from './oauth.js';
import { grantOf } from './oauth/grants.js';

type Grant = { _id: string; owner: string; client: string; write: boolean; access?: Access; hash: string; expires: number };
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const clients = ['Claude Code', 'Codex', 'Cursor', 'VS Code', 'Otro cliente'];
const levels: readonly unknown[] = ['read', 'edit', 'full'];

/** Keys from before there were levels keep exactly what their owner agreed to: reading and, at most, adding private notes. */
const accessOf = (grant: Pick<Grant, 'write' | 'access'>): Access => grant.access ?? (grant.write ? 'create' : 'read');

async function manage(request: Request) {
  const denied = requireSameOrigin(request);
  if (denied) return denied;
  const profile = await authenticatedProfile(request);
  if (profile instanceof Response) return profile;
  const owner = profile.subject;
  const body = await readJson(request);
  if (!isRecord(body) || typeof body.client !== 'string' || !clients.includes(body.client)) return cloudError('Cliente inválido', 400);
  const client = body.client;
  const grants = (await getDatabase()).collection<Grant>('mcp_grants');
  const _id = digest(JSON.stringify([owner, client]));
  if (body.action === 'revoke') {
    await grants.deleteOne({ _id, owner });
    return cloudResponse({ revoked: true });
  }
  if (body.action === 'status') {
    const grant = await grants.findOne({ _id, owner, expires: { $gt: Date.now() } });
    return cloudResponse(grant ? { access: accessOf(grant), write: accessOf(grant) !== 'read', expires: grant.expires } : {});
  }
  // A tab opened before the levels existed still sends only `write`.
  if (body.action !== 'issue' || (body.access === undefined ? typeof body.write !== 'boolean' : !levels.includes(body.access))) return cloudError('Acción inválida', 400);
  const access = body.access as Access | undefined;
  const token = 'kn_' + _id + '.' + randomBytes(32).toString('hex');
  const expires = Date.now() + 30 * 86400000;
  const grant = { owner, client, write: access ? access !== 'read' : body.write === true, ...(access ? { access } : {}), hash: digest(token), expires };
  await grants.replaceOne({ _id }, grant, { upsert: true });
  return cloudResponse({ token, expires, access: accessOf(grant), write: grant.write });
}

/** Keys created in the panel, or tokens of applications connected by signing in. */
async function identify(token: string, program: string | null): Promise<Pick<Session, 'owner' | 'access' | 'agent'> | null> {
  const agent = (id: string, name: string) => ({ id: digest('agent:' + id).slice(0, 24), name: agentName(name, program) });
  const key = /^kn_([a-f0-9]{64})\.[a-f0-9]{64}$/i.exec(token);
  if (key) {
    const grant = await (await getDatabase()).collection<Grant>('mcp_grants').findOne({ _id: key[1], hash: digest(token), expires: { $gt: Date.now() } });
    return grant && { owner: grant.owner, access: accessOf(grant), agent: agent(grant._id, grant.client) };
  }
  const grant = token.startsWith('kn_at_') ? await grantOf(token) : null;
  return grant && { owner: grant.owner, access: grant.access, agent: agent(grant._id, grant.name) };
}

export async function serveNotes(request: Request, session: Session) {
  const server = createServer(session);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  } finally { await server.close(); }
}

export async function handleMcp(request: Request, path: string) {
  // The address itself says what may be stored and where: whoever sends the file has no key at hand.
  if (path.startsWith('/api/mcp/upload/')) return handleUpload(request, path.slice('/api/mcp/upload/'.length));
  if (request.method !== 'POST') return cloudError('Usa POST', 405);
  if (path === '/api/mcp/access') return manage(request);
  // Only the Authorization header counts here, never the cookies, so it does not matter which site a request comes from.
  const { origin } = new URL(request.url);
  const token = request.headers.get('authorization')?.match(/^Bearer +([\w.-]{1,300})$/i)?.[1];
  const allowed = token ? await identify(token, request.headers.get('user-agent')) : null;
  if (!allowed) return cloudResponse({ error: 'Acceso MCP no válido o caducado' }, 401, { 'WWW-Authenticate': challenge(origin, Boolean(token)) });
  return serveNotes(request, { ...allowed, origin });
}
