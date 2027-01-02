// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LiveEvent, LiveLibrary } from '../src/domain/live/protocol';
import { createMemoryDatabase } from './testing/memory-database';

const state = vi.hoisted(() => ({ database: null as unknown }));
vi.mock('./mongodb.js', () => ({ getDatabase: async () => state.database }));
vi.mock('./cloud-http.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./cloud-http')>(),
  authenticatedProfile: async (request: Request) => {
    const username = request.headers.get('x-user')!;
    return { subject: 'subject-' + username, username, givenName: username, familyName: null, fullName: null, picture: null };
  },
}));
vi.mock('./asset-store.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./asset-store')>(),
  storeImage: async (_owner: string, data: Buffer, contentType: string) => ({ pathname: 'a'.repeat(64), size: data.length, contentType }),
  loadImage: async () => Buffer.from([1]),
}));
const { handleCloudRequest } = await import('./cloud-router');
const { liveInput, openLiveInput, personId } = await import('./live');

const origin = 'https://knote.test';
const aborts: AbortController[] = [];
async function call(user: string, path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
  const response = await handleCloudRequest(new Request(origin + path, {
    method, headers: { origin, 'x-user': user }, ...(body === undefined ? {} : { body: body instanceof Uint8Array ? body as BodyInit : JSON.stringify(body) }),
  }));
  return { status: response.status, body: response.headers.get('content-type')?.includes('json') ? await response.json() as Record<string, any> : {} }; // eslint-disable-line @typescript-eslint/no-explicit-any
}
const library = async (user: string) => (await call(user, '/api/live')).body as LiveLibrary;
const page = (id: string, more = {}) => ({ id, title: id, type: 'doc', parentId: null, content: '', favorite: true, createdAt: 1, updatedAt: 1, entries: [], ...more });
const save = (user: string, value: ReturnType<typeof page>, revision = 0) => call(user, `/api/workspace/pages/${value.id}`, { page: value, revision }, 'PUT');
async function share(id: string, guest = 'bea') {
  await library(guest);
  expect((await call('ana', '/api/live/invite', { page: id, username: '@' + guest.toUpperCase() })).status).toBe(200);
  const [invitation] = (await library(guest)).invitations;
  expect((await call(guest, '/api/live/answer', { id: invitation.id, accept: true })).status).toBe(200);
}
async function connect(user: string) {
  const client = `${user}-client-0000000`;
  const abort = new AbortController();
  aborts.push(abort);
  const response = await handleCloudRequest(new Request(`${origin}/api/live/stream?client=${client}`, { headers: { 'x-user': user }, signal: abort.signal }));
  const events: LiveEvent[] = [];
  const reader = response.body!.getReader();
  void (async () => {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      for (const line of new TextDecoder().decode(part.value).split('\n')) if (line.startsWith('data: ')) events.push(JSON.parse(line.slice(6)));
    }
  })();
  return { client, events, close: () => abort.abort() };
}

beforeEach(() => { state.database = createMemoryDatabase(); });
afterEach(async () => { aborts.splice(0).forEach((abort) => abort.abort()); await new Promise((resolve) => setTimeout(resolve, 5)); });

it('invites by username and only gives access once the invitation is accepted', async () => {
  await save('ana', page('plan'));
  expect((await call('ana', '/api/live/invite', { page: 'plan', username: 'bea' })).status).toBe(404);
  await library('bea');
  expect((await call('ana', '/api/live/invite', { page: 'plan', username: 'Bea' })).body.person).toMatchObject({ username: 'bea', name: 'bea' });
  expect((await call('ana', '/api/live/invite', { page: 'plan', username: 'bea' })).status).toBe(409);
  const pending = await library('bea');
  expect(pending.invitations).toMatchObject([{ title: 'plan', from: { username: 'ana' } }]);
  expect(pending.shared).toEqual([]);
  const target = `/api/live/page?owner=${personId('subject-ana')}&page=plan`;
  expect((await call('bea', target)).status).toBe(403);
  expect((await call('eva', '/api/live/answer', { id: pending.invitations[0].id, accept: true })).status).toBe(404);
  await call('bea', '/api/live/answer', { id: pending.invitations[0].id, accept: true });
  expect((await call('bea', target)).status).toBe(200);
  const accepted = await library('bea');
  expect(accepted.shared).toMatchObject([{ page: 'plan', root: true, content: { title: 'plan', favorite: false } }]);
  expect(JSON.stringify(accepted)).not.toContain('subject-ana');
});

it('applies edits of both people and reports the current version when they cross', async () => {
  await save('ana', page('plan', { content: 'hola' }));
  await share('plan');
  const [ana, bea] = [await connect('ana'), await connect('bea')];
  const owner = personId('subject-ana');
  const edit = (user: string, client: string, revision: number, patch: object) => call(user, '/api/live/change', { client, owner, page: 'plan', revision, patch });
  expect((await edit('bea', bea.client, 1, { content: [{ start: 4, end: 4, text: ' mundo' }] })).body).toEqual({ revision: 2 });
  await vi.waitFor(() => expect(ana.events).toContainEqual(expect.objectContaining({ type: 'change', from: 1, revision: 2, client: bea.client })));
  expect(bea.events.some((event) => event.type === 'change')).toBe(false);
  const crossed = await edit('ana', ana.client, 1, { content: [{ start: 0, end: 0, text: '¡' }] });
  expect(crossed).toMatchObject({ status: 409, body: { revision: 2, page: { content: 'hola mundo', favorite: true } } });
  expect((await edit('bea', bea.client, 2, { set: { parentId: 'x' } })).status).toBe(409);
  expect((await edit('eva', 'eva-client-0000000', 2, { set: { title: 'x' } })).status).toBe(403);
  await edit('ana', ana.client, 2, { set: { title: 'Nuevo', favorite: false, updatedAt: 9 } });
  await vi.waitFor(() => expect(bea.events.at(-1)).toMatchObject({ type: 'change', patch: { set: { title: 'Nuevo' } } }));
  expect(JSON.stringify(bea.events.at(-1))).not.toContain('favorite');
});

it('shows who is working where and forgets them when they leave or lose access', async () => {
  await save('ana', page('plan'));
  await share('plan');
  const owner = personId('subject-ana');
  const [ana, bea] = [await connect('ana'), await connect('bea')];
  await call('bea', '/api/live/presence', { client: bea.client, owner, page: 'plan', cursor: { at: 3, secret: 'x' } });
  await vi.waitFor(() => expect(ana.events.at(-1)).toMatchObject({ type: 'presence', person: { username: 'bea' }, at: { page: 'plan' }, cursor: { at: 3 } }));
  expect(JSON.stringify(ana.events)).not.toContain('secret');
  expect((await call('ana', '/api/live/presence', { client: bea.client, owner, page: 'plan', cursor: {} })).body.connected).toBe(false);
  await call('ana', '/api/live/remove', { page: 'plan', person: personId('subject-bea') });
  await vi.waitFor(() => expect(ana.events).toContainEqual(expect.objectContaining({ type: 'presence', at: null })));
  await vi.waitFor(() => expect(bea.events.at(-1)).toEqual({ type: 'library' }));
  expect((await library('bea')).shared).toEqual([]);
  expect((await call('bea', '/api/live/presence', { client: bea.client, owner, page: 'plan', cursor: {} })).status).toBe(403);
});

it('carries pointers only between people on the same page', async () => {
  await save('ana', page('plan', { type: 'whiteboard' }));
  await share('plan');
  const owner = personId('subject-ana');
  const [ana, bea] = [await connect('ana'), await connect('bea')];
  const pointers = () => ana.events.filter((event) => event.type === 'pointer');
  const input = { close: vi.fn() };
  expect(openLiveInput(bea.client, 'subject-ana', input)).toBe(false);
  expect(openLiveInput(bea.client, 'subject-bea', input)).toBe(true);
  const move = (x: number, where = 'plan') => liveInput(bea.client, input, JSON.stringify({ owner, page: where, pointer: { x, y: 2, secret: 'x' } }));
  await call('bea', '/api/live/presence', { client: bea.client, owner, page: 'plan', cursor: null });
  move(1);
  await call('ana', '/api/live/presence', { client: ana.client, owner, page: 'plan', cursor: null });
  move(5);
  move(6, 'otra');
  await vi.waitFor(() => expect(pointers()).toEqual([{ type: 'pointer', client: bea.client, pointer: { x: 5, y: 2 } }]));
  liveInput(bea.client, input, JSON.stringify({ owner, page: 'plan', draft: { updates: [{ element: { id: 'a', version: 2, versionNonce: 3 } }, { element: { id: 'b' } }, null], gone: ['c', 4] } }));
  await vi.waitFor(() => expect(ana.events.at(-1)).toEqual({ type: 'draft', client: bea.client, owner, page: 'plan', updates: [{ element: { id: 'a', version: 2, versionNonce: 3 } }], gone: ['c'] }));
  // Requests that arrive late do not move the pointer back.
  for (const turn of [2, 1]) await call('bea', '/api/live/pointer', { client: bea.client, turn, pointer: { x: turn * 10, y: 0 } });
  await vi.waitFor(() => expect(pointers().at(-1)).toMatchObject({ pointer: { x: 20 } }));
  await call('ana', '/api/live/remove', { page: 'plan', person: personId('subject-bea') });
  move(9);
  await vi.waitFor(() => expect(bea.events.at(-1)).toEqual({ type: 'library' }));
  expect(pointers()).toHaveLength(2);
});

it('shares a folder with the pages inside it, and nothing else', async () => {
  await save('ana', page('carpeta', { type: 'folder' }));
  await save('ana', page('dentro', { parentId: 'carpeta' }));
  await save('ana', page('fuera'));
  await share('carpeta');
  const shared = (await library('bea')).shared;
  expect(shared.map((item) => [item.page, item.root])).toEqual([['carpeta', true], ['dentro', false]]);
  expect(shared[1].people).toContainEqual(expect.objectContaining({ username: 'bea', inherited: true }));
  expect((await call('bea', `/api/live/page?owner=${personId('subject-ana')}&page=fuera`)).status).toBe(403);
  await call('ana', '/api/workspace/pages/carpeta', { revision: 1 }, 'DELETE');
  expect((await library('bea')).shared).toEqual([]);
});

it('lets guests see and add the images of the shared page only', async () => {
  const [visible, hidden, added] = ['1', '2', '3'].map((digit) => digit.repeat(32));
  const png = new Uint8Array(20);
  await save('ana', page('plan', { type: 'whiteboard', content: JSON.stringify({ elements: [], files: { f: { dataURL: `knote-asset:${visible}` } } }) }));
  await save('ana', page('diario', { banner: `knote-asset:${hidden}` }));
  for (const id of [visible, hidden]) await call('ana', `/api/assets/upload?id=${id}`, png);
  await share('plan');
  expect((await call('bea', `/api/assets/${visible}`)).status).toBe(200);
  expect((await call('bea', `/api/assets/${hidden}`)).status).toBe(404);
  const owner = personId('subject-ana');
  expect((await call('bea', `/api/assets/upload?id=${added}&owner=${owner}&page=plan`, png)).status).toBe(200);
  expect((await call('bea', `/api/assets/upload?id=${added}&owner=${owner}&page=diario`, png)).status).toBe(403);
  expect((await call('ana', `/api/assets/${added}`)).status).toBe(200);
});

it('tells the other screens of the same person what one of them saved, and nobody else', async () => {
  const [pc, other] = [await connect('ana'), await connect('bea')];
  const send = (path: string, method: string, body: unknown, client?: string) => handleCloudRequest(new Request(origin + path, {
    method, headers: { origin, 'x-user': 'ana', ...(client ? { 'X-KNote-Client': client } : {}) }, body: JSON.stringify(body),
  }));
  const notices = () => pc.events.filter((event) => event.type === 'workspace');
  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

  await send('/api/workspace/pages/plan', 'PUT', { page: page('plan'), revision: 0 }, 'phone-client-000000');
  await vi.waitFor(() => expect(notices()).toEqual([{ type: 'workspace', device: true }]));
  const preferences = { glass: 'soft', width: 'standard', density: 'compact' };
  await send('/api/workspace/state', 'PUT', { state: { todayTasks: [], preferences, databaseViewStates: {} }, revision: 0 }, 'phone-client-000000');
  await vi.waitFor(() => expect(notices()).toHaveLength(2));
  // Its own changes, those already saved and the ones of older screens are not news.
  await send('/api/workspace/pages/plan', 'PUT', { page: page('plan', { content: 'a' }), revision: 1 }, pc.client);
  await send('/api/workspace/pages/plan', 'PUT', { page: page('plan', { content: 'a' }), revision: 1 }, 'phone-client-000000');
  await send('/api/workspace/pages/plan', 'PUT', { page: page('plan', { content: 'b' }), revision: 2 });
  await settle();
  expect(notices()).toHaveLength(2);
  await send('/api/workspace/pages/plan', 'DELETE', { revision: 3 }, 'phone-client-000000');
  await vi.waitFor(() => expect(notices()).toHaveLength(3));
  expect(other.events.some((event) => event.type === 'workspace')).toBe(false);
});
