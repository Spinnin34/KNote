// @vitest-environment node
import { createHash } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Db } from 'mongodb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryDatabase } from './testing/memory-database';

const state = vi.hoisted(() => ({ database: null as unknown, addresses: [{ address: '104.18.0.1', family: 4 }] }));
vi.mock('./mongodb.js', () => ({ getDatabase: async () => state.database }));
vi.mock('node:dns/promises', async (importOriginal) => { const lookup = async () => state.addresses; return { ...await importOriginal<object>(), default: { lookup }, lookup }; });
vi.mock('./karmancos-auth.js', () => ({ getAuthenticatedProfile: async (request: Request) => {
  const user = request.headers.get('cookie');
  return user ? { subject: user, username: user, givenName: user, familyName: null, fullName: null, picture: null } : null;
} }));
const { dispatchApiRequest } = await import('./api-dispatch');
const { publicAddress, safeRedirectUri } = await import('./oauth/client');

const origin = 'https://knote.example';
const callback = 'https://chatgpt.example/callback';
const verifier = 'v'.repeat(50);
const pkce = createHash('sha256').update(verifier).digest('base64url');
const db = () => state.database as Db;
const go = async (path: string, init?: RequestInit) => {
  const response = await dispatchApiRequest(new Request(origin + path, init));
  return { status: response.status, headers: response.headers, body: await response.json() };
};
const post = (path: string, body: unknown, headers: Record<string, string> = {}) => go(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const own = (user: string, path: string, body: unknown) => post(path, body, { origin, cookie: user });
const exchange = (values: Record<string, string>) => go('/api/oauth/token', { method: 'POST', body: new URLSearchParams(values) });
const ping = async (token: string) => (await post('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' }, { accept: 'application/json, text/event-stream', authorization: `Bearer ${token}` })).status;

async function register(redirect = callback): Promise<string> { return (await post('/api/oauth/register', { client_name: 'ChatGPT', redirect_uris: [redirect] })).body.client_id; }
const query = (clientId: string, more: Record<string, string> = {}) => new URLSearchParams({
  response_type: 'code', client_id: clientId, redirect_uri: callback, code_challenge: pkce, code_challenge_method: 'S256', state: 's&1', resource: origin + '/api/mcp', ...more,
}).toString();
async function approve(user: string, request: string, access: string | null = 'edit') {
  const { account } = (await own(user, '/api/oauth/request', { query: request })).body;
  return new URL((await own(user, '/api/oauth/decide', { query: request, access, account: account.id })).body.redirect);
}
async function connect(user = 'ana', access = 'edit') {
  const client = await register();
  const code = (await approve(user, query(client), access)).searchParams.get('code')!;
  const redeem = { grant_type: 'authorization_code', client_id: client, code, redirect_uri: callback, code_verifier: verifier };
  return { client, redeem, tokens: (await exchange(redeem)).body };
}

beforeEach(() => { state.database = createMemoryDatabase(); state.addresses = [{ address: '104.18.0.1', family: 4 }]; });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('connecting by signing in', () => {
  it('works from nothing but the address with a standard client', async () => {
    let asked: URL | null = null;
    const saved: Record<string, unknown> = {};
    const provider: OAuthClientProvider = {
      redirectUrl: callback, clientMetadata: { client_name: 'ChatGPT', redirect_uris: [callback], token_endpoint_auth_method: 'none' }, state: () => 'abc',
      clientInformation: () => saved.client as never, saveClientInformation: (value) => { saved.client = value; },
      tokens: () => saved.tokens as never, saveTokens: (value) => { saved.tokens = value; },
      codeVerifier: () => saved.verifier as string, saveCodeVerifier: (value) => { saved.verifier = value; }, redirectToAuthorization: (url) => { asked = url; },
    };
    const visited: string[] = [];
    const transport = () => new StreamableHTTPClientTransport(new URL(origin + '/api/mcp'), { authProvider: provider, fetch: (url, init) => { visited.push(new URL(url).pathname); return dispatchApiRequest(new Request(url, init)); } });
    const first = transport();
    await expect(new Client({ name: 'x', version: '1' }).connect(first)).rejects.toThrow(UnauthorizedError);
    expect(asked!.origin + asked!.pathname).toBe(origin + '/conectar');
    expect(visited).toContain('/.well-known/oauth-protected-resource/api/mcp');

    const answer = await approve('ana', asked!.search.slice(1), 'edit');
    expect(answer.searchParams.get('state')).toBe('abc');
    expect(answer.searchParams.get('iss')).toBe(origin);
    await first.finishAuth(answer.searchParams.get('code')!);
    const client = new Client({ name: 'x', version: '1' });
    await client.connect(transport());
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toContain('edit_content');
    expect(names).not.toContain('publish_page');
    // What ChatGPT needs to search, cite and tell accounts apart.
    const created = await client.callTool({ name: 'create_pages', arguments: { pages: [{ title: 'Plan', content: 'Lanzar en marzo' }] } });
    const { id } = JSON.parse((created.content as { text: string }[])[0].text).created[0];
    expect((await client.callTool({ name: 'search', arguments: { query: 'marzo' } })).structuredContent).toMatchObject({ results: [{ id, title: 'Plan', url: `${origin}/#${id}` }] });
    expect((await client.callTool({ name: 'fetch', arguments: { id } })).structuredContent).toMatchObject({ id, title: 'Plan', text: 'Lanzar en marzo' });
    expect((await client.callTool({ name: 'get_profile', arguments: {} })).structuredContent).toMatchObject({ id: expect.stringMatching(/^[\da-f]{24}$/) });
  });

  it('tells applications where to begin', async () => {
    const denied = await post('/api/mcp', {});
    expect(denied.status).toBe(401);
    expect(denied.headers.get('www-authenticate')).toContain(`resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp"`);
    const resource = (await go('/.well-known/oauth-protected-resource')).body;
    expect(resource).toMatchObject({ resource: origin + '/api/mcp', authorization_servers: [origin] });
    expect((await go('/.well-known/oauth-authorization-server')).body).toMatchObject({ issuer: origin, code_challenge_methods_supported: ['S256'], client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true });
    expect((await go('/.well-known/other')).status).toBe(404);
  });

  it('knows ChatGPT by the document its id points to', async () => {
    const id = 'https://chatgpt.example/oauth/client.json';
    const document = { client_id: id, client_name: 'ChatGPT\u202e\n', redirect_uris: [callback] };
    const fetched = vi.fn(async (_url: URL, _init?: RequestInit) => Response.json(document));
    vi.stubGlobal('fetch', fetched);
    expect((await own('ana', '/api/oauth/request', { query: query(id) })).body.app).toEqual({ name: 'ChatGPT', place: 'chatgpt.example' });
    expect(fetched.mock.calls[0][1]).toMatchObject({ redirect: 'error' });
    const code = (await approve('ana', query(id))).searchParams.get('code')!;
    expect((await exchange({ grant_type: 'authorization_code', client_id: id, code, redirect_uri: callback, code_verifier: verifier })).status).toBe(200);

    document.client_id = 'https://chatgpt.example/otro.json';
    expect((await own('ana', '/api/oauth/request', { query: query(id) })).status).toBe(400);
    document.client_id = id;
    document.client_name = 'x'.repeat(70_000);
    expect((await own('ana', '/api/oauth/request', { query: query(id) })).status).toBe(400);
    fetched.mockClear();
    // Never towards the inner network, nor before knowing who asks.
    for (const address of ['127.0.0.1', '10.0.0.5', '169.254.169.254', '::1', 'fd00::1', '::ffff:10.0.0.1']) {
      state.addresses = [{ address: '104.18.0.1', family: 4 }, { address, family: address.includes(':') ? 6 : 4 }];
      expect((await own('ana', '/api/oauth/request', { query: query(id) })).status, address).toBe(400);
    }
    state.addresses = [{ address: '104.18.0.1', family: 4 }];
    for (const bad of ['http://chatgpt.example/c.json', 'https://127.0.0.1/c.json', 'https://localhost/c.json', 'https://a.example:8443/c.json', 'https://u:p@a.example/c.json', 'https://a.example/']) expect((await own('ana', '/api/oauth/request', { query: query(bad) })).status, bad).toBe(400);
    expect((await post('/api/oauth/request', { query: query(id) }, { origin })).status).toBe(401);
    expect(fetched).not.toHaveBeenCalled();
    expect(publicAddress('2606:4700::1')).toBe(true);
  });
});

describe('what must not work', () => {
  it('answers only to registered addresses', async () => {
    for (const bad of ['http://evil.example/x', 'javascript:alert(1)', 'data:text/html,x', 'file:///x', 'blob:https://a/b', 'https://a.example/#x', 'https://u@a.example/']) {
      expect(safeRedirectUri(bad), bad).toBe(false);
      expect((await post('/api/oauth/register', { redirect_uris: [bad] })).status, bad).toBe(400);
    }
    for (const good of ['http://127.0.0.1:5000/cb', 'http://localhost/cb', 'cursor://anysphere.cursor-mcp/oauth/callback', 'com.example.app:/cb']) expect(safeRedirectUri(good), good).toBe(true);
    const client = await register();
    for (const redirect_uri of ['https://chatgpt.example/callback/', 'https://chatgpt.example/callback?x=1', 'https://evil.example/callback']) {
      const { status, body } = await own('ana', '/api/oauth/request', { query: query(client, { redirect_uri }) });
      expect(status).toBe(400);
      expect(body.back).toBeUndefined();
    }
    const local = await register('http://127.0.0.1/cb');
    expect((await own('ana', '/api/oauth/request', { query: query(local, { redirect_uri: 'http://127.0.0.1:49152/cb' }) })).status).toBe(200);
    expect((await own('ana', '/api/oauth/request', { query: query(local, { redirect_uri: 'http://127.0.0.1:49152/otra' }) })).status).toBe(400);
  });

  it('requires PKCE and this resource, and reports it to the application', async () => {
    const client = await register();
    for (const [more, error] of [[{ code_challenge_method: 'plain' }, 'invalid_request'], [{ code_challenge: '' }, 'invalid_request'], [{ response_type: 'token' }, 'unsupported_response_type'], [{ resource: 'https://other.example' }, 'invalid_target']] as const) {
      const { status, body } = await own('ana', '/api/oauth/request', { query: query(client, more) });
      expect(status).toBe(400);
      const back = new URL(body.back);
      expect([back.searchParams.get('error'), back.searchParams.get('state'), back.searchParams.get('iss')]).toEqual([error, 's&1', origin]);
    }
    expect((await own('ana', '/api/oauth/request', { query: query(client) + '&redirect_uri=https://evil.example' })).status).toBe(400);
  });

  it('gives nothing without the consent of the person on this site', async () => {
    const client = await register();
    const body = { query: query(client), access: 'full' };
    const { account } = (await own('ana', '/api/oauth/request', body)).body;
    expect((await post('/api/oauth/decide', { ...body, account: account.id }, { origin: 'https://evil.example', cookie: 'ana' })).status).toBe(403);
    expect((await post('/api/oauth/decide', { ...body, account: account.id }, { cookie: 'ana' })).status).toBe(403);
    expect((await own('bea', '/api/oauth/decide', { ...body, account: account.id })).status).toBe(409);
    for (const access of ['create', 'admin', 'constructor']) expect((await own('ana', '/api/oauth/decide', { ...body, access, account: account.id })).status).toBe(400);
    const no = await approve('ana', query(client), null);
    expect(no.searchParams.get('error')).toBe('access_denied');
    expect(await db().collection('oauth_codes').find({}).toArray()).toEqual([]);
    // Asking for everything does not preselect everything.
    expect((await own('ana', '/api/oauth/request', { query: query(client, { scope: 'knote:read knote:edit knote:full' }) })).body.access).toBe('edit');
  });

  it('accepts each code once, from whoever asked for it and in time', async () => {
    const client = await register();
    const fresh = async () => ({ grant_type: 'authorization_code', client_id: client, code: (await approve('ana', query(client))).searchParams.get('code')!, redirect_uri: callback, code_verifier: verifier });
    for (const wrong of [{ code_verifier: 'w'.repeat(50) }, { client_id: await register() }, { redirect_uri: 'https://chatgpt.example/x' }, { code: 'kn_code_x' }]) expect((await exchange({ ...await fresh(), ...wrong })).body.error).toBe('invalid_grant');
    const late = await fresh();
    vi.useFakeTimers({ now: Date.now() + 6 * 60_000 });
    expect((await exchange(late)).status).toBe(400);
    vi.useRealTimers();
    const good = await fresh();
    const { access_token } = (await exchange(good)).body;
    expect(await ping(access_token)).toBe(200);
    expect((await exchange(good)).status).toBe(400);
    expect(await ping(access_token)).toBe(401);
  });

  it('renews with rotating tokens and ends everything if an old one comes back', async () => {
    const { client, tokens } = await connect();
    const renew = (refresh_token: string, client_id = client) => exchange({ grant_type: 'refresh_token', refresh_token, client_id });
    expect((await renew(tokens.access_token)).status).toBe(400);
    expect((await renew(tokens.refresh_token, await register())).status).toBe(400);
    expect(await ping(tokens.refresh_token)).toBe(401);
    const second = (await renew(tokens.refresh_token)).body;
    expect(second.refresh_token).not.toBe(tokens.refresh_token);
    // Two at once is normal; hours later it is not.
    expect((await renew(tokens.refresh_token)).status).toBe(200);
    vi.useFakeTimers({ now: Date.now() + 61 * 60_000 });
    expect(await ping(tokens.access_token)).toBe(401);
    const third = (await renew(second.refresh_token)).body;
    expect(await ping(third.access_token)).toBe(200);
    expect((await renew(tokens.refresh_token)).status).toBe(400);
    expect(await ping(third.access_token)).toBe(401);
    expect((await renew(third.refresh_token)).status).toBe(400);
  });

  it('stores no secret as it is', async () => {
    const { redeem, tokens } = await connect();
    const everything = JSON.stringify(await Promise.all(['oauth_codes', 'oauth_grants', 'oauth_tokens'].map((name) => db().collection(name).find({}).toArray())));
    for (const value of [redeem.code, tokens.access_token, tokens.refresh_token]) expect(everything).not.toContain(value);
  });

  it('lets each person see and disconnect only their applications', async () => {
    const [ana, bea] = [await connect('ana', 'read'), await connect('bea', 'full')];
    const { apps } = (await own('ana', '/api/oauth/apps', {})).body;
    expect(apps).toMatchObject([{ name: 'ChatGPT', place: 'chatgpt.example', access: 'read' }]);
    await own('bea', '/api/oauth/apps', { remove: apps[0].id });
    expect(await ping(ana.tokens.access_token)).toBe(200);
    expect((await own('ana', '/api/oauth/apps', { remove: apps[0].id })).body.apps).toEqual([]);
    expect(await ping(ana.tokens.access_token)).toBe(401);
    await go('/api/oauth/revoke', { method: 'POST', body: new URLSearchParams({ token: bea.tokens.refresh_token }) });
    expect(await ping(bea.tokens.access_token)).toBe(401);
    expect((await post('/api/oauth/apps', {}, { cookie: 'ana', origin: 'https://evil.example' })).status).toBe(403);
  });
});
