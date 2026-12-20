// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { handleMcp } from './mcp';

const db = vi.hoisted(() => ({ findOne: vi.fn(), insertOne: vi.fn(), replaceOne: vi.fn(), deleteOne: vi.fn() }));
vi.mock('./mongodb.js', () => ({ getDatabase: async () => ({ collection: () => db }) }));
vi.mock('./karmancos-auth.js', () => ({ getAuthenticatedProfile: async (req: Request) =>
  req.headers.has('cookie') ? { subject: 'owner-a' } : null }));

const origin = 'https://knote.example';
const path = '/api/mcp';
function post(body: unknown, headers: Record<string, string> = {}, route = path) {
  return handleMcp(new Request(origin + route, {
    method: 'POST', headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  }), route);
}
const issue = { client: 'Codex', action: 'issue', write: false };
const headers = { origin, cookie: 'session' };
const settings = path + '/access';
const call = (name: string, args: object) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });

describe('MCP authorization', () => {
  it('requires a same-origin signed-in session for key management and a bearer key for tools', async () => {
    expect((await post(issue, { origin }, settings)).status).toBe(401);
    expect((await post(issue, { ...headers, origin: 'https://other.example' }, settings)).status).toBe(403);
    expect((await post({}, headers)).status).toBe(401);
    expect(db.replaceOne).not.toHaveBeenCalled();
  });

  it('scopes reads to the grant owner, blocks creation by default and checks expiry and revocation', async () => {
    const { token } = await (await post(issue, headers, settings)).json();
    const grant = db.replaceOne.mock.calls[0][1];
    expect(JSON.stringify(grant)).not.toContain(token);
    const auth = { authorization: 'Bearer ' + token };
    db.findOne.mockResolvedValueOnce(grant).mockResolvedValueOnce(null);
    const read = await post(call('read_note', { id: 'foreign' }), auth);
    expect((await read.json()).result.isError).toBe(true);
    expect(db.findOne).toHaveBeenCalledWith({ owner: 'owner-a', pageId: 'foreign' });
    expect(db.findOne.mock.calls[0][0]).toMatchObject({ hash: grant.hash, expires: { $gt: expect.any(Number) } });
    db.findOne.mockResolvedValueOnce(grant);
    const create = await post(call('create_note', { title: 'X', content: 'Y' }), auth);
    const denied = await create.json();
    expect(denied.error || denied.result?.isError).toBeTruthy();
    expect(db.insertOne).not.toHaveBeenCalled();
    await post({ ...issue, action: 'revoke' }, headers, settings);
    expect(db.deleteOne).toHaveBeenCalledWith({ owner: 'owner-a', _id: token.slice(3, 67) });
    db.findOne.mockResolvedValueOnce(null);
    expect((await post({}, auth)).status).toBe(401);
  });

  it('creates only a new private document under the authorized account', async () => {
    const { token } = await (await post({ ...issue, write: true }, headers, settings)).json();
    db.findOne.mockResolvedValueOnce(db.replaceOne.mock.calls[0][1]);
    const response = await post(call('create_note', { title: 'Idea', content: 'Prueba' }), { authorization: 'Bearer ' + token });
    expect((await response.json()).result.isError).toBe(false);
    expect(db.insertOne).toHaveBeenCalledWith(expect.objectContaining({
      owner: 'owner-a', revision: 1, page: expect.objectContaining({ type: 'doc', title: 'Idea', parentId: null }),
    }));
  });
});
