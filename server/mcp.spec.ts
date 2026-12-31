// @vitest-environment node
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Db } from 'mongodb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { agentKnows, type AgentEvent } from '../src/domain/live/agents';
import type { WorkspacePage } from '../src/domain/workspace/types';
import { liveConnections, type LiveConnection } from './live-hub';
import { createMemoryDatabase } from './testing/memory-database';

const state = vi.hoisted(() => ({ database: null as unknown, files: new Map<string, Buffer>() }));
vi.mock('node:dns/promises', async (importOriginal) => {
  const lookup = async (host: string) => [{ address: host.startsWith('interno') ? '10.0.0.7' : '93.184.216.34', family: 4 }];
  return { ...await importOriginal<object>(), default: { lookup }, lookup };
});
vi.mock('./mongodb.js', () => ({ getDatabase: async () => state.database }));
vi.mock('./karmancos-auth.js', () => ({ getAuthenticatedProfile: async (request: Request) => {
  const user = request.headers.get('cookie');
  return user ? { subject: user, username: user, givenName: user, familyName: null, fullName: null, picture: null } : null;
} }));
vi.mock('./asset-store.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./asset-store')>(),
  storeImage: async (_owner: string, data: Buffer, contentType: string) => { const pathname = String(state.files.size); state.files.set(pathname, data); return { pathname, size: data.length, contentType }; },
  loadImage: async ({ pathname }: { pathname: string }) => state.files.get(pathname) ?? null,
}));
const { handleCloudRequest } = await import('./cloud-router');
const { personId } = await import('./live');
const { convertCalendars } = await import('./calendar-migration');
const { GUIDE_IDS } = await import('./mcp/guide');

const origin = 'https://knote.example';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const SAMPLE_EXAM = `:::exam Historia
{ "minutes": 20 }
:::

:::question
{ "text": "¿Cuándo empezó?", "options": [{ "text": "1789", "correct": true, "chosen": true }, { "text": "1815" }] }
:::

:::question
{ "kind": "long", "text": "¿Por qué empezó?", "points": 2, "model": "Crisis e Ilustración", "answer": "Por la crisis." }
:::

:::question
{ "kind": "blanks", "text": "El rey era [[Luis XVI]]." }
:::`;
const db = () => state.database as Db;
async function request(path: string, body: unknown, headers: Record<string, string> = {}, method = 'POST') {
  const response = await handleCloudRequest(new Request(origin + path, { method, headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json() };
}
const access = (user: string, body: Record<string, unknown>) => request('/api/mcp/access', { client: 'Codex', ...body }, { origin, cookie: user });

interface Reply { error: boolean; text: string; data: any } // eslint-disable-line @typescript-eslint/no-explicit-any
async function connect(user = 'ana', grant: Record<string, unknown> = { access: 'full' }) {
  const { token } = (await access(user, { action: 'issue', ...grant })).body;
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(origin + '/api/mcp'), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } }, fetch: (url, init) => handleCloudRequest(new Request(url, init)),
  }));
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<Reply> => {
    const result = await client.callTool({ name, arguments: args });
    const [first] = result.content as { type: string; text?: string }[];
    const text = first.text ?? '';
    let data: unknown;
    try { data = JSON.parse(text.split('\n\n')[0]); } catch { data = first; }
    return { error: Boolean(result.isError), text, data };
  };
  const names = (await client.listTools()).tools.map((item) => item.name);
  return { client, call, names, token };
}
const stored = async (id: string) => (await db().collection('pages').findOne({ pageId: id }))?.page as WorkspacePage;
async function create(call: (name: string, args: Record<string, unknown>) => Promise<Reply>, page: Record<string, unknown>): Promise<string> {
  const reply = await call('create_pages', { pages: [page] });
  expect(reply.error, reply.text).toBe(false);
  return reply.data.created[0].id;
}

beforeEach(() => {
  state.database = createMemoryDatabase();
  process.env.KNOTE_SESSION_SECRET = 'x'.repeat(40);
});

describe('MCP authorization', () => {
  it('requires a same-origin signed-in session for keys and a bearer key for tools', async () => {
    const issue = { client: 'Codex', action: 'issue', access: 'read' };
    expect((await request('/api/mcp/access', issue, { origin })).status).toBe(401);
    expect((await request('/api/mcp/access', issue, { origin: 'https://other.example', cookie: 'ana' })).status).toBe(403);
    expect((await access('ana', { action: 'issue', access: 'create' })).status).toBe(400);
    expect((await access('ana', { action: 'issue' })).status).toBe(400);
    expect((await request('/api/mcp', {}, { cookie: 'ana' })).status).toBe(401);
  });
  it('stores only a hash and stops working when revoked or expired', async () => {
    const { token } = await connect();
    const bearer = { authorization: `Bearer ${token}` };
    const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
    expect(JSON.stringify(await db().collection('mcp_grants').findOne({}))).not.toContain(token);
    expect((await request('/api/mcp', ping, bearer)).status).toBe(200);
    await db().collection('mcp_grants').updateOne({}, { $set: { expires: Date.now() - 1 } });
    expect((await request('/api/mcp', ping, bearer)).status).toBe(401);
    const second = await connect();
    await access('ana', { action: 'revoke' });
    expect((await request('/api/mcp', ping, { authorization: `Bearer ${second.token}` })).status).toBe(401);
  });
  it('offers only the tools of each level, and old keys gain nothing', async () => {
    const read = (await connect('ana', { access: 'read' })).names;
    const edit = (await connect('ana', { access: 'edit' })).names;
    const full = (await connect('ana', { access: 'full' })).names;
    expect(read).not.toContain('create_pages');
    expect((await connect('ana', { write: false })).names).toEqual(read);
    const old = await connect('ana', { write: true });
    expect(old.names.filter((name) => !read.includes(name))).toEqual(['create_pages']);
    expect(edit.filter((name) => /publish|invit|remove_from/.test(name))).toEqual([]);
    expect(full).toEqual(expect.arrayContaining([...edit, 'publish_page', 'invite_to_page']));
    expect((await old.call('create_pages', { pages: [{ title: 'x', parentId: 'folder' }] })).error).toBe(true);
    expect((await old.call('delete_pages', { ids: ['x'] })).error).toBe(true);
  });
  it('never reaches the pages of another account', async () => {
    const ana = await connect('ana');
    const bea = await connect('bea');
    const id = await create(ana.call, { title: 'Secreto', content: 'clave' });
    for (const [name, args] of [['read_page', { id }], ['edit_content', { id, steps: [{ op: 'append', markdown: 'x' }] }], ['delete_pages', { ids: [id] }], ['publish_page', { id }], ['get_sharing', { id }],
      ['duplicate_page', { id }], ['update_pages', { changes: [{ id, title: 'x' }] }], ['read_page', { id: `shared-${personId('ana')}-${id}` }]] as const) expect((await bea.call(name, args)).error, name).toBe(true);
    expect((await bea.call('search', { query: 'clave' })).data.total).toBe(0);
    await ana.call('edit_content', { id, steps: [{ op: 'append', markdown: 'más' }] });
    const { versions } = (await ana.call('get_history')).data;
    expect((await bea.call('restore_version', { versionId: versions[0].versionId })).error).toBe(true);
    expect((await stored(id)).content).toContain('más');
  });
  it('keeps the details of a failure on the server', async () => {
    const { call } = await connect();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const collection = db().collection.bind(db());
    vi.spyOn(db(), 'collection').mockImplementation(((name: string) => { if (name === 'pages') throw new Error('mongodb://secret'); return collection(name); }) as never);
    const reply = await call('list_pages');
    expect(reply).toMatchObject({ error: true, text: 'No se pudo completar la operación en KNote.' });
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret');
  });
});

describe('MCP tools', () => {
  it('builds a whole structure at once and finds its way around it', async () => {
    const { call } = await connect();
    const { data } = await call('create_pages', { pages: [
      { type: 'folder', title: 'Viaje', key: 'trip', icon: 'plane' },
      { title: 'Itinerario', parentKey: 'trip', content: '# Día 1\n\nLlegada a **Kioto**' },
      { type: 'database', title: 'Gastos', parentKey: 'trip', fields: [{ name: 'Importe', type: 'number' }, { name: 'Pagado', type: 'checkbox' }], view: 'board', entries: [
        { title: 'Hotel', fields: { importe: 320.5, Pagado: true }, tags: ['Alojamiento'], due: '2027-01-02', priority: 'Alta', content: 'Junto a la *estación*', subtasks: [{ title: 'Confirmar', done: true }] }] },
    ] });
    const [folder, doc, table] = data.created;
    expect(doc.parentId).toBe(folder.id);
    expect((await stored(doc.id)).content).toBe('knote-rich-v1:<h1>Día 1</h1><p>Llegada a <strong>Kioto</strong></p>');
    expect((await call('get_workspace')).text).toContain(`- [folder] Viaje (${folder.id})\n  - [doc] Itinerario`);
    expect((await call('read_page', { id: folder.id })).text).toContain('[database] Gastos');
    expect((await call('read_page', { id: table.id })).text).toContain('"fields":{"Importe":320.5,"Pagado":true}');
    expect((await call('search', { query: 'kióto LLEGADA' })).data.results).toMatchObject([{ id: doc.id, title: 'Itinerario', url: `${origin}/#${doc.id}`, match: 'content' }]);
    expect((await call('search', { query: 'estacion' })).data.results).toMatchObject([{ id: table.id, match: 'entry', title: 'Hotel · Gastos' }]);
    expect((await call('fetch', { id: doc.id })).data).toMatchObject({ id: doc.id, text: '# Día 1\n\nLlegada a **Kioto**', url: `${origin}/#${doc.id}` });
    expect((await call('query_tasks', { open: true, dueTo: '2027-01-05', tag: 'alojamiento' })).data.tasks).toMatchObject([{ title: 'Hotel', page: 'Gastos', subtasks: 1 }]);
    expect((await db().collection('user_state').findOne({ owner: 'ana' }))?.databaseViewStates[table.id].view).toBe('board');
    expect((await call('create_pages', { pages: [{ title: 'x', content: ':::callout idea\nsin fin' }, { title: 'y' }] })).text).toContain('cerrar');
    expect((await call('create_pages', { pages: [{ title: 'x', typo: 1 }] })).error).toBe(true);
    expect(await db().collection('pages').find({}).toArray()).toHaveLength(3);
  });

  it('edits the blocks it is told to, refuses stale numbers and can be undone', async () => {
    const { call } = await connect();
    const id = await create(call, { title: 'Notas', content: 'uno\n\ndos\n\ntres' });
    const formatted = 'knote-rich-v1:<p style="text-align:center">uno</p><p>dos</p><p>tres</p>';
    await db().collection('pages').updateOne({ pageId: id }, { $set: { 'page.content': formatted } });
    expect((await call('read_page', { id })).text).toContain('[1] uno\n[2] dos\n[3] tres');
    expect((await call('edit_content', { id, steps: [{ op: 'delete', from: 2 }] })).text).toContain('revision');
    const edited = await call('edit_content', { id, revision: 1, steps: [{ op: 'delete', from: 2 }, { op: 'insert_after', after: 3, markdown: '- [ ] cuatro' }, { op: 'move', from: 3, after: 0 }, { op: 'replace_text', find: 'uno', replacement: '1 & 1' }] });
    expect(edited.data).toMatchObject({ revision: 2, length: 3, replaced: 1 });
    expect((await stored(id)).content).toMatch(/^knote-rich-v1:<p>tres<\/p><p style="text-align:center">1 &amp; 1<\/p><ul><li data-task="false">/);
    expect((await call('edit_content', { id, revision: 1, steps: [{ op: 'delete', from: 1 }] })).text).toContain('cambió');
    expect((await call('edit_content', { id, steps: [{ op: 'replace_text', find: 'nada', replacement: 'x' }] })).error).toBe(true);
    await call('restore_version', { versionId: edited.data.undoWith });
    expect((await stored(id)).content).toBe(formatted);
    // Undoing can also be undone.
    expect((await call('get_history', { id })).data.versions).toHaveLength(2);
  });

  it('edits code by lines', async () => {
    const { call } = await connect();
    const id = await create(call, { type: 'code', title: 'Script', content: 'a = 1\nb = 2\nprint(a)' });
    expect((await call('read_page', { id })).text).toContain('2\tb = 2');
    await call('edit_content', { id, revision: 1, steps: [{ op: 'replace', from: 2, to: 3, markdown: 'if a:\n    print("$&")' }] });
    await call('edit_content', { id, steps: [{ op: 'replace_text', find: 'a = 1\nif a', replacement: 'c = 1\nif c' }] });
    expect((await stored(id)).content).toBe('c = 1\nif c:\n    print("$&")');
  });

  it('manages tasks, their properties and where they are', async () => {
    const { call } = await connect();
    const board = await create(call, { type: 'board', title: 'Tablero', fields: [{ name: 'Horas', type: 'number' }] });
    const other = await create(call, { type: 'tasks', title: 'Lista', fields: [{ name: 'horas', type: 'number' }] });
    const { added } = (await call('add_entries', { pageId: board, entries: [{ title: 'A', fields: { Horas: 3 }, tags: ['x', 'y'] }, { title: 'B' }] })).data;
    const [a, b] = added.map((entry: { id: string }) => entry.id);
    expect((await call('update_entries', { pageId: board, updates: [{ id: a, done: true, due: '2027-02-28' }] })).data.updated).toMatchObject([{ status: 'Hecho', due: '2027-02-28', title: 'A' }]);
    for (const update of [{ due: '2027-02-30' }, { fields: { Horas: 'muchas' } }, { fields: { Nada: 1 } }]) expect((await call('update_entries', { pageId: board, updates: [{ id: a, ...update }] })).error).toBe(true);
    await call('edit_content', { id: board, entryId: b, steps: [{ op: 'set', markdown: 'Una **idea**' }] });
    expect((await call('read_entry', { pageId: board, entryId: b })).text).toContain('[1] Una **idea**');
    await call('update_database', { pageId: board, renameTags: [{ name: 'x', newName: 'z' }], deleteTags: ['y'], addFields: [{ name: 'Listo', type: 'checkbox' }], view: { view: 'table', hiddenFields: ['Listo'] } });
    expect((await stored(board)).entries[0].tags).toEqual(['z']);
    await call('move_entries', { pageId: board, ids: [b], parentEntryId: a });
    expect((await stored(board)).entries).toMatchObject([{ title: 'A', subtasks: [{ title: 'B' }] }]);
    expect((await call('move_entries', { pageId: board, ids: [a], parentEntryId: b })).error).toBe(true);
    await call('move_entries', { pageId: board, ids: [a], toPageId: other });
    const moved = await stored(other);
    expect((await stored(board)).entries).toEqual([]);
    expect(moved.entries[0].fields).toEqual({ [moved.fields![0].id]: '3' });
    const { undoWith } = (await call('delete_entries', { pageId: other, ids: [a] })).data;
    await call('restore_version', { versionId: undoWith });
    expect((await stored(other)).entries[0].subtasks).toHaveLength(1);
  });

  it('sets up a table with prices, formulas, own columns and views, and answers about it', async () => {
    const { call } = await connect();
    const id = await create(call, {
      type: 'database', title: 'Pedidos', labels: { title: 'Pedido' }, columns: [{ name: 'Nuevo' }, { name: 'Preparando', limit: 2 }, { name: 'Entregado' }],
      fields: [{ name: 'Total', type: 'formula', formula: '{Unidades} * {Precio} * (1 + {IVA})', format: 'currency' }, { name: 'Unidades', type: 'number' }, { name: 'Precio', type: 'currency' }, { name: 'IVA', type: 'percent' }, { name: 'Canal', type: 'select', options: ['Web'] }],
      entries: [
        { title: 'Uno', column: 'preparando', fields: { Unidades: 2, Precio: '10,50 €', IVA: 21, Canal: 'web' } }, { title: 'Dos', column: 'Entregado', fields: { Unidades: 1, Precio: 100, IVA: 10, Canal: 'Tienda' } }, { title: 'Tres' },
      ],
      views: [{ name: 'Ventas', type: 'chart', groupBy: 'Canal', measure: { property: 'Total', kind: 'sum' } }, { name: 'Todo', type: 'table', properties: ['Total', 'column'], summaries: { Total: 'sum' } }],
    });
    const page = await stored(id);
    expect(page.entries.map((entry) => entry.status)).toEqual(['En curso', 'Hecho', 'Por hacer']);
    expect(page.fields!.find((field) => field.name === 'Canal')!.options!.map((option) => option.name)).toEqual(['Web', 'Tienda']);
    const read = (await call('read_page', { id }));
    expect(read.data).toMatchObject({ columns: [{ name: 'Nuevo', status: 'Por hacer' }, { name: 'Preparando', status: 'En curso', limit: 2 }, { name: 'Entregado', status: 'Hecho' }], views: [{ name: 'Ventas', groupBy: 'Canal' }, { name: 'Todo', properties: ['Total', 'Estado'] }] });
    expect(read.data.fields[0].formula).toBe('{Unidades} * {Precio} * (1 + {IVA})');
    expect(read.text).toContain('"column":"Preparando","fields":{"Total":25.41,"Unidades":2,"Precio":10.5,"IVA":21,"Canal":"Web"}');
    const answer = (await call('query_database', { pageId: id, filters: [{ property: 'Total', operator: 'gt', value: 20 }], sorts: [{ property: 'total', direction: 'desc' }], groupBy: 'Canal', measures: [{ property: 'Total', kind: 'sum' }], properties: ['Total'] })).data;
    expect(answer).toMatchObject({ total: 2, next: null, measures: [{ value: 135.41, text: '135,41\u00a0€' }], groups: [{ name: 'Web', count: 1 }, { name: 'Tienda', count: 1 }], rows: [{ title: 'Dos', fields: { Total: 110 } }, { title: 'Uno' }] });
    const reply = await call('update_database', {
      pageId: id, columns: [{ name: 'Pendiente', formerName: 'Nuevo' }, { name: 'Entregado' }], updateFields: [{ name: 'Canal', renameOptions: [{ name: 'Web', newName: 'Internet' }] }],
      addViews: [{ name: 'Caros', type: 'gallery', filters: [{ property: 'Precio', operator: 'gte', value: 50 }] }], updateViews: [{ name: 'Todo', newName: 'Tabla', sorts: [{ property: 'Precio', direction: 'desc' }] }], deleteViews: ['Ventas'], activeView: 'Caros', arrange: [{ property: 'title' }],
    });
    expect(reply.error, reply.text).toBe(false);
    const changed = await stored(id);
    expect(changed.views!.map((view) => view.name)).toEqual(['Tabla', 'Caros']);
    expect(changed.entries.map((entry) => entry.title)).toEqual(['Dos', 'Tres', 'Uno']);
    // A column that disappears leaves its cards in one that still exists.
    expect((await call('query_database', { pageId: id, filters: [{ property: 'column', operator: 'is', value: 'Pendiente' }] })).data.total).toBe(2);
    expect((await db().collection('user_state').findOne({ owner: 'ana' }))?.databaseViewStates[id].activeViewId).toBe(changed.views![1].id);
    expect((await call('query_database', { pageId: id, view: 'caros', limit: 0 })).data).toEqual({ total: 1, next: null });
  });

  it('explains what is wrong with a table and leaves it as it was', async () => {
    const { call } = await connect();
    const id = await create(call, { type: 'database', title: 'T', fields: [{ name: 'Precio', type: 'currency' }, { name: 'Nota', type: 'rating' }, { name: 'Día', type: 'date' }, { name: 'Doble', type: 'formula', formula: '{Precio} * 2' }] });
    const before = await stored(id);
    for (const [change, words] of [
      [{ addFields: [{ name: 'X', type: 'formula', formula: '{Nada} + 1' }] }, 'Nada'], [{ updateFields: [{ name: 'Doble', formula: '{Doble} + 1' }] }, 'sí misma'], [{ deleteFields: ['Precio'] }, 'Doble'], [{ addFields: [{ name: 'precio', type: 'text' }] }, 'Ya existe'],
      [{ columns: [{ name: 'A', status: 'Por hacer' }, { name: 'B', status: 'En curso' }] }, 'terminado'], [{ addViews: [{ name: 'V', type: 'calendar', dateBy: 'Precio' }] }, 'fecha'], [{ addViews: [{ name: 'V', type: 'table', filters: [{ property: 'Precio', operator: 'contains', value: 'a' }] }] }, 'no admite'], [{ deleteViews: ['Tabla', 'Tablero'] }, 'al menos una'],
    ] as const) {
      const reply = await call('update_database', { pageId: id, ...change });
      expect([reply.error, reply.text]).toEqual([true, expect.stringContaining(words)]);
    }
    for (const fields of [{ Precio: 'caro' }, { Nota: 7 }, { Día: '2027-02-30' }, { Doble: 3 }]) expect((await call('add_entries', { pageId: id, entries: [{ title: 'x', fields }] })).error).toBe(true);
    expect(await stored(id)).toEqual(before);
  });

  it('builds from pieces and moves rows between tables by name', async () => {
    const { call } = await connect();
    for (const base of ['seguimiento', 'catalogo', 'registro', 'comparativa']) {
      const id = await create(call, { type: 'database', title: base, kit: { base, pieces: ['cantidad', 'coste'], names: { categoria: ['Una'] } }, entries: [{ title: 'x', fields: { Cantidad: 3 } }] });
      for (const view of (await call('read_page', { id })).data.views) expect((await call('query_database', { pageId: id, view: view.name })).error, `${base} ${view.name}`).toBe(false);
    }
    const from = await create(call, { type: 'board', title: 'A', columns: [{ name: 'Hoy' }, { name: 'Fin' }], fields: [{ name: 'Color', type: 'select', options: ['Rojo'] }], entries: [{ title: 'x', column: 'Fin', fields: { Color: 'Rojo' } }] });
    const to = await create(call, { type: 'board', title: 'B', fields: [{ name: 'color', type: 'select', options: ['Azul'] }] });
    await call('move_entries', { pageId: from, ids: [(await stored(from)).entries[0].id], toPageId: to });
    expect((await call('query_database', { pageId: to })).data.rows).toMatchObject([{ title: 'x', status: 'Hecho', fields: { color: 'Rojo' } }]);
  });

  it('makes a calendar as a view of a table, and reads the old ones so', async () => {
    const { call } = await connect();
    const made = (await call('create_pages', { pages: [{ type: 'calendar', title: 'Agenda', entries: [{ title: 'Dentista', due: '2027-01-04' }] }] })).data.created[0];
    expect(made).toMatchObject({ type: 'database', views: ['Calendario (calendar)', 'Tabla (table)'] });
    expect(await stored(made.id)).toMatchObject({ type: 'database', icon: 'calendar' });
    await db().collection('pages').updateOne({ pageId: made.id }, { $set: { page: { ...await stored(made.id), type: 'calendar', views: undefined } } });
    expect((await call('list_pages', { type: 'database' })).text).toContain('Agenda');
    expect((await call('add_entries', { pageId: made.id, entries: [{ title: 'Cena', due: '2027-01-05' }] })).error).toBe(false);
    expect((await stored(made.id)).type).toBe('database');
    await db().collection('pages').updateOne({ pageId: made.id }, { $set: { page: { ...await stored(made.id), type: 'calendar', views: undefined } } });
    expect([await convertCalendars(db()), await convertCalendars(db())]).toEqual([1, 0]);
    expect((await stored(made.id)).views?.[0].type).toBe('calendar');
    const [version] = (await call('get_history', { id: made.id })).data.versions;
    expect(version.replacedBy).toBe('calendar_to_table');
  });

  it('decides the order and the width of the charts of a dashboard', async () => {
    const { call } = await connect();
    const chart = (name: string) => ({ name, type: 'chart', groupBy: 'status' });
    const id = await create(call, { type: 'database', title: 'Ventas', entries: [{ title: 'x' }], views: [{ name: 'Panel', type: 'dashboard', charts: ['B', { chart: 'A', size: 'large' }] }, chart('A'), chart('B')] });
    const read = async () => { const { views } = await stored(id); return [views![0].panels!.map((panel) => views!.find((view) => view.id === panel)!.name), views![1].size, views![2].size]; };
    expect(await read()).toEqual([['B', 'A'], 'large', undefined]);
    expect((await call('update_database', { pageId: id, updateViews: [{ name: 'Panel', charts: [{ chart: 'A', size: null }, { chart: 'B', size: 'wide' }] }] })).error).toBe(false);
    expect(await read()).toEqual([['A', 'B'], undefined, 'wide']);
  });

  it('changes statuses, priorities, tabs and charts', async () => {
    const { call } = await connect();
    const id = await create(call, {
      type: 'database', title: 'Pruebas', fields: [{ name: 'Nota', type: 'percent', better: 'higher' }, { name: 'Tiempo', type: 'number', unit: 'ms', better: 'lower' }],
      entries: [{ title: 'A', status: 'En curso', priority: 'Baja', fields: { Nota: 80, Tiempo: 200 } }, { title: 'B', status: 'Hecho', priority: 'urgente', fields: { Nota: 90, Tiempo: 500 } }],
      views: [
        { name: 'Resumen', type: 'dashboard', charts: ['Tiempos'] }, { name: 'Tiempos', type: 'chart', tab: false, note: 'Medido en casa', groupBy: 'title', measure: { property: 'Tiempo', kind: 'average' }, chart: { style: 'columns', baseline: 'A', target: 300 } },
        { name: 'Datos', type: 'table' },
      ],
    });
    const changed = (await call('update_database', {
      pageId: id, viewOrder: ['Datos'], updateViews: [{ name: 'Resumen', icon: 'gauge', charts: null }],
      choices: [
        { property: 'status', add: [{ name: 'Bloqueado', color: '#FF4D6D' }], update: [{ name: 'Por hacer', newName: 'Pendiente' }], remove: [{ name: 'En curso', moveTo: 'Bloqueado' }] },
        { property: 'priority', set: [{ name: 'Normal', formerName: 'Baja', color: '#a9d3ff' }, 'Alta', { name: 'Ya mismo', formerName: 'Urgente' }] },
      ],
    })).data;
    expect(changed.columns).toMatchObject([{ name: 'Pendiente', status: 'Por hacer' }, { name: 'Bloqueado', status: 'En curso', color: '#ff4d6d' }, { name: 'Hecho', status: 'Hecho' }]);
    expect(changed.priorities.map((item: { name: string }) => item.name)).toEqual(['Normal', 'Alta', 'Ya mismo']);
    expect(changed.views.map((view: { name: string }) => view.name)).toEqual(['Datos', 'Resumen', 'Tiempos']);
    expect(changed.views[1]).toEqual({ name: 'Resumen', type: 'dashboard', icon: 'gauge', charts: ['Tiempos'] });
    // In full only what was touched; the rest is in read_page.
    expect(changed.views[2]).toEqual({ name: 'Tiempos', type: 'chart', tab: false });
    expect((await call('read_page', { id })).data.views[2]).toMatchObject({ tab: false, note: 'Medido en casa', chart: { style: 'columns', baseline: 'A', target: 300 } });
    const { rows, charts } = (await call('query_database', { pageId: id, view: 'Resumen' })).data;
    expect(rows).toMatchObject([{ title: 'A', column: 'Bloqueado', priority: 'Normal' }, { title: 'B', column: 'Hecho', priority: 'Ya mismo' }]);
    expect(charts.Tiempos.panels[0].series[0].values).toEqual({ A: '200\u00a0ms ★', B: '500\u00a0ms (×2,5)' });
    expect((await call('update_entries', { pageId: id, updates: [{ id: rows[0].id, status: 'pendiente', priority: 'ya mismo' }] })).error).toBe(false);
    expect((await stored(id)).entries[0]).toMatchObject({ status: 'Por hacer', done: false });
    expect((await call('query_tasks', { pageId: id, status: ['Pendiente'], priority: ['Ya mismo'] })).data.total).toBe(1);
    const before = await stored(id);
    for (const change of [
      { choices: [{ property: 'status', remove: ['Hecho'] }] }, { choices: [{ property: 'priority', update: [{ name: 'Nada', newName: 'x' }] }] }, { choices: [{ property: 'Nota', add: ['x'] }] }, { choices: [{ property: 'priority', add: [{ name: 'x', limit: 2 }] }] },
      { updateViews: [{ name: 'Datos', chart: { style: 'line' } }] }, { updateViews: [{ name: 'Resumen', charts: ['Datos'] }] }, { updateViews: [{ name: 'Tiempos', chart: { style: 'scatter', x: 'title' } }] }, { choices: [{ property: 'priority', add: [{ name: 'x', color: 'feo' }] }] },
    ]) expect((await call('update_database', { pageId: id, ...change })).error, JSON.stringify(change)).toBe(true);
    for (const wrong of [{ status: 'Nunca' }, { priority: 'Mínima' }]) expect((await call('add_entries', { pageId: id, entries: [{ title: 'x', ...wrong }] })).error).toBe(true);
    expect(await stored(id)).toEqual(before);
  });

  it('understands loose words, warns about what will not look right and changes many at once', async () => {
    const { call } = await connect();
    const made = (await call('create_pages', { pages: [{
      type: 'database', title: 'Bench', kit: { base: 'comparativa', item: 'Modelo', names: { metricas: ['Precisión (%) +', 'Latencia (ms) -'], categoria: ['Abierto', 'Cerrado'] } },
      entries: [{ title: 'A', fields: { Precisión: '91,5 %', Latencia: '300 ms', Categoría: ['Abierto'], Estado: 'en progreso', Prioridad: 'Alta', Fecha: '2/1/2027', Etiquetas: 'x, y' } }, { title: 'B', fields: { Latencia: 120, Categoría: 'cerrado' } }],
    }] })).data.created[0];
    expect(made).toMatchObject({ entries: 2, properties: ['Categoría', 'Precisión', 'Latencia'] });
    expect(made.views).toContain('Clasificación (chart, sin pestaña)');
    const id = made.id as string;
    const [first] = (await call('query_database', { pageId: id })).data.rows;
    expect(first).toMatchObject({ title: 'A', status: 'En curso', priority: 'Alta', due: '2027-01-02', tags: ['x', 'y'], fields: { Precisión: 91.5, Latencia: 300, Categoría: 'Abierto' } });
    for (const [value, words] of [['1.200', '1200'], ['3 s', 'en ms']]) expect((await call('add_entries', { pageId: id, entries: [{ title: 'C', fields: { Latencia: value } }] })).text).toContain(words);

    const merged = (await call('add_entries', { pageId: id, matchBy: 'Modelo', entries: [{ title: 'a', fields: { Latencia: 250 } }, { title: 'C', fields: { Categoría: 'Abirto' } }, { title: 'c', fields: { Latencia: 90 } }] })).data;
    expect([merged.added.length, merged.updated.length]).toEqual([1, 1]);
    expect(merged.notes[0]).toContain('Abirto');
    expect((await stored(id)).entries).toHaveLength(3);

    const several = [{ property: 'Categoría', operator: 'is', value: ['Abierto', 'Cerrado'] }];
    expect((await call('query_database', { pageId: id, filters: several })).data.total).toBe(2);
    expect((await call('update_entries', { pageId: id, where: { filters: several }, set: { status: 'Hecho' } })).data.total).toBe(2);
    expect((await stored(id)).entries.map((entry) => entry.done)).toEqual([true, true, false]);
    for (const wrong of [{}, { set: { status: 'Hecho' } }, { where: { filters: several }, set: {} }]) expect((await call('update_entries', { pageId: id, ...wrong })).error).toBe(true);

    const { views, notes } = (await call('update_database', { pageId: id, kit: { pieces: ['precio', 'prioridad'] }, addViews: [
      { name: 'Dos', type: 'table', filters: several }, { name: 'Nada', type: 'table', filters: [{ property: 'Latencia', operator: 'gt', value: 9999 }] },
      { name: 'Contra Z', type: 'chart', groupBy: 'title', measure: { property: 'Latencia', kind: 'average' }, chart: { baseline: 'Z' } },
    ] })).data;
    expect(views.find((view: { name: string }) => view.name === 'Dos').filters[0].value).toEqual(['Abierto', 'Cerrado']);
    expect(notes.join(' ')).toMatch(/«Nada» no muestra nada.*baseline «Z»/);
    // A piece the page had put away comes back into view.
    expect((await stored(id)).views![0].hidden).not.toContain('priority');
    const moved = (await call('update_database', { pageId: id, choices: [{ property: 'status', add: [{ name: 'Listo', meaning: 'Hecho' }, 'Bloqueado'], remove: [{ name: 'Hecho', moveTo: 'Listo' }] }] })).data;
    expect(moved.notes[0]).toContain('2 elementos pasaron de «Hecho» a «Listo»');
    // A new choice does not repeat a colour that is already there, whatever it was called.
    expect(new Set(moved.columns.map((column: { color: string }) => column.color)).size).toBe(moved.columns.length);
  });

  it('organises, duplicates, deletes and brings back pages', async () => {
    const { call } = await connect();
    const folder = await create(call, { type: 'folder', title: 'F' });
    const [a, b] = [await create(call, { title: 'A', parentId: folder }), await create(call, { title: 'B' })];
    await call('update_pages', { changes: [{ id: b, after: a, favorite: true, title: 'Be' }] });
    expect(await stored(b)).toMatchObject({ parentId: folder, favorite: true, title: 'Be' });
    expect((await call('update_pages', { changes: [{ id: folder, parentId: folder }] })).error).toBe(true);
    expect((await call('update_pages', { changes: [{ id: b, parentId: a }] })).text).toContain('no es una carpeta');
    const copy = (await call('duplicate_page', { id: folder })).data;
    expect(copy.pages).toBe(3);
    expect((await db().collection('pages').find({ 'page.parentId': copy.id }).toArray()).map((item) => item.page.title).sort()).toEqual(['A', 'Be']);
    expect((await call('delete_pages', { ids: [folder] })).text).toContain('includeChildren');
    const { deleted } = (await call('delete_pages', { ids: [folder], includeChildren: true })).data;
    expect(deleted).toHaveLength(3);
    expect(await stored(a)).toBeUndefined();
    for (const { undoWith } of deleted) expect((await call('restore_version', { versionId: undoWith })).error).toBe(false);
    expect((await stored(a)).parentId).toBe(folder);
  });

  it('tells what was done, by whom and which lines, as git does', async () => {
    const { call } = await connect();
    const id = await create(call, { title: 'Plan', content: 'Uno\n\nDos\n\nTres' });
    await call('edit_content', { id, steps: [{ op: 'replace_text', find: 'Dos', replacement: 'Dos y medio' }] });
    const [first] = (await call('get_history', { id })).data.versions;
    expect(first).toMatchObject({ by: 'Codex', replacedBy: 'edit_content', changed: '+1 -1', lines: ['- Dos', '+ Dos y medio'] });
    expect(first.editedByHandAfter).toBeUndefined();
    await call('edit_content', { id, steps: [{ op: 'append', markdown: 'Cuatro' }] });
    const diff = await call('compare_versions', { from: first.versionId });
    expect(diff.data).toMatchObject({ id, added: 2, removed: 1 });
    expect(diff.text).toContain('+ Cuatro');
    const { versions } = (await call('get_history', { id })).data;
    expect((await call('compare_versions', { from: versions[1].versionId, to: versions[0].versionId })).data).toMatchObject({ added: 1, removed: 1 });
    // The user writes something in the app.
    await db().collection('pages').updateOne({ pageId: id }, { $set: { revision: 9 } });
    expect((await call('get_history', { id })).data.versions[0].editedByHandAfter).toBe(true);
    expect((await (await connect('bea')).call('compare_versions', { from: first.versionId })).error).toBe(true);
  });

  it('goes back to a checkpoint with everything that was in it', async () => {
    const { call } = await connect();
    const folder = await create(call, { type: 'folder', title: 'Proyecto' });
    const doc = await create(call, { title: 'Notas', parentId: folder, content: 'Original' });
    const list = await create(call, { type: 'tasks', title: 'Lista', parentId: folder, entries: [{ title: 'Primera' }] });
    const other = await create(call, { title: 'Aparte', content: 'Sin tocar' });
    const saved = (await call('save_checkpoint', { name: 'Antes del lío', ids: [folder] })).data;
    expect(saved).toMatchObject({ name: 'Antes del lío', pages: 3 });
    expect((await call('save_checkpoint', { name: 'Todo' })).data.pages).toBe(4);
    // What has not changed is stored once.
    expect(await db().collection('checkpoint_pages').find({}).toArray()).toHaveLength(4);

    await call('edit_content', { id: doc, steps: [{ op: 'set', markdown: 'Estropeado' }] });
    await call('update_pages', { changes: [{ id: doc, parentId: null, title: 'Otra cosa' }] });
    await call('delete_pages', { ids: [folder], includeChildren: true });
    await call('edit_content', { id: other, steps: [{ op: 'append', markdown: 'Nuevo' }] });
    const extra = await create(call, { title: 'Reciente' });
    await db().collection('pages').updateOne({ pageId: extra }, { $set: { 'page.createdAt': Date.now() + 1_000 } });

    const since = (await call('compare_versions', { from: 'antes del lio' })).data;
    expect(since.pages).toEqual(expect.arrayContaining([expect.objectContaining({ id: list, deleted: true }), expect.objectContaining({ id: doc, changed: expect.any(String) })]));
    expect((await call('compare_versions', { from: saved.checkpoint, id: doc })).text).toContain('- Original');
    const preview = (await call('go_back', { checkpoint: 'Antes del lío', preview: true })).data;
    expect(preview.wouldChange).toHaveLength(3);
    expect((await stored(doc)).title).toBe('Otra cosa');

    const back = (await call('go_back', { checkpoint: 'Antes del lío' })).data;
    expect(back.restored).toHaveLength(3);
    expect(back.createdSince).toEqual([{ id: extra, title: 'Reciente' }]);
    expect(await stored(doc)).toMatchObject({ title: 'Notas', parentId: folder });
    expect((await stored(doc)).content).toContain('Original');
    expect((await stored(list)).entries[0].title).toBe('Primera');
    expect((await stored(other)).content).toContain('Nuevo');
    // And going back can be undone.
    await call('go_back', { checkpoint: back.undoWith });
    expect(await stored(doc)).toMatchObject({ title: 'Otra cosa', parentId: null });
    expect((await call('go_back', { checkpoint: 'Otro' })).text).toContain('Antes del lío');
    expect((await call('go_back', {})).error).toBe(true);
    expect((await (await connect('bea')).call('go_back', { checkpoint: saved.checkpoint })).error).toBe(true);
  });

  it('undoes what agents did since a moment, and never what the user wrote', async () => {
    const { call } = await connect();
    const [mine, theirs] = [await create(call, { title: 'A', content: 'uno' }), await create(call, { title: 'B', content: 'uno' })];
    await db().collection('pages').updateMany({}, { $set: { 'page.createdAt': 1 } });
    for (const id of [mine, theirs]) for (const markdown of ['dos', 'tres']) await call('edit_content', { id, steps: [{ op: 'append', markdown }] });
    const byHand = await stored(theirs);
    const { revision } = (await db().collection('pages').findOne({ pageId: theirs }))!;
    await db().collection('pages').updateOne({ pageId: theirs }, { $set: { page: { ...byHand, title: 'A mano' }, revision: revision + 1 } });
    await call('edit_content', { id: theirs, steps: [{ op: 'append', markdown: 'cuatro' }] });

    const since = '2020-01-01T00:00:00Z';
    const back = (await call('go_back', { since })).data;
    expect(back.restored.map((page: { id: string }) => page.id)).toEqual([mine]);
    expect(back.skipped.map((page: { id: string }) => page.id)).toEqual([theirs]);
    expect((await stored(mine)).content).not.toContain('dos');
    expect((await stored(theirs)).title).toBe('A mano');
    await call('go_back', { since, ids: [theirs], overUserEdits: true });
    expect((await stored(theirs)).title).toBe('B');
    // Nor does it bring back what the user deleted.
    await call('save_checkpoint', { name: 'Con A' });
    await db().collection('pages').deleteOne({ pageId: mine });
    expect((await call('go_back', { checkpoint: 'Con A' })).data.skipped).toHaveLength(1);
    expect(await stored(mine)).toBeUndefined();
  });

  it('keeps the last checkpoints only', async () => {
    const { call } = await connect();
    const id = await create(call, { title: 'A' });
    let last: Record<string, unknown> = {};
    for (let index = 0; index <= 20; index += 1) {
      await call('update_pages', { changes: [{ id, title: `A${index}` }] });
      last = (await call('save_checkpoint', { name: `Punto ${index}` })).data;
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    expect(last.dropped).toEqual(['Punto 0']);
    expect((await call('get_history')).data.checkpoints).toHaveLength(20);
    expect(await db().collection('checkpoint_pages').find({}).toArray()).toHaveLength(20);
  });

  it('keeps today and the look of the space', async () => {
    const { call } = await connect();
    const { today } = (await call('update_today', { add: [{ title: 'Uno' }, { title: 'Dos', group: 'Casa' }] })).data;
    expect((await call('update_today', { update: [{ id: today[1].id, done: true }], delete: [today[0].id] })).data.today).toEqual([{ id: today[1].id, title: 'Dos', done: true, group: 'Casa' }]);
    expect((await call('update_preferences', { width: 'wide' })).data.preferences).toEqual({ glass: 'balanced', width: 'wide', density: 'comfortable' });
  });

  it('stores and shows images', async () => {
    const { call, client } = await connect();
    const id = await create(call, { title: 'Fotos' });
    const { image } = (await call('upload_image', { pageId: id, data: PNG.toString('base64'), mimeType: 'image/png', alt: 'a]b', caption: 'Pie "x"', width: 40 })).data;
    expect((await stored(id)).content).toContain(`data-asset-id="${image.slice('knote-asset:'.length)}"`);
    expect((await stored(id)).content).toContain('data-width="40"');
    const seen = await client.callTool({ name: 'read_image', arguments: { assetId: image } });
    expect(seen.content).toEqual([{ type: 'image', mimeType: 'image/png', data: PNG.toString('base64') }]);
    expect((await (await connect('bea')).call('read_image', { assetId: image })).error).toBe(true);
    expect((await call('upload_image', { pageId: id, data: Buffer.from('esto no es una foto').toString('base64') })).text).toContain('no es una imagen');
  });

  it('puts images between blocks, in tasks, in their properties and as covers', async () => {
    const { call } = await connect();
    const doc = await create(call, { title: 'Doc', content: 'Uno\n\nDos' });
    const data = PNG.toString('base64');
    expect((await call('upload_image', { pageId: doc, data, after: 1 })).text).toContain('revision');
    expect((await call('upload_image', { pageId: doc, data, after: 9, revision: 1 })).text).toContain('No existe el bloque 9');
    expect((await call('upload_image', { pageId: doc, data, after: 1, revision: 1 })).data.placed).toBe(true);
    expect((await call('read_page', { id: doc })).text).toMatch(/\[1\] Uno\s+\[2\] !\[\]\(knote-asset:[\w-]+\)\s+\[3\] Dos/);

    const table = await create(call, { type: 'database', title: 'Catálogo', fields: [{ name: 'Foto', type: 'image' }, { name: 'Precio', type: 'number' }], entries: [{ title: 'Silla' }] });
    const entryId = (await stored(table)).entries[0].id;
    expect((await call('upload_image', { pageId: table, data })).text).toContain('entryId');
    expect((await call('upload_image', { pageId: table, data, entryId, field: 'Precio' })).text).toContain('no es una propiedad de imagen');
    const { image } = (await call('upload_image', { pageId: table, data, entryId, field: 'Foto' })).data;
    expect(Object.values((await stored(table)).entries[0].fields!)).toEqual([image]);
    await call('upload_image', { pageId: table, data, entryId });
    expect((await stored(table)).entries[0].content).toContain('data-asset-id=');
    await call('upload_image', { pageId: table, data, placement: 'cover' });
    expect((await stored(table)).banner).toMatch(/^knote-asset:/);

    const covered = await create(call, { title: 'Con portada', banner: image });
    expect((await stored(covered)).banner).toBe(image);
    await call('update_pages', { changes: [{ id: covered, banner: null }] });
    expect((await stored(covered)).banner).toBeUndefined();
    await call('update_pages', { changes: [{ id: covered, banner: image }] });
    expect((await stored(covered)).banner).toBe(image);
    expect((await call('create_pages', { pages: [{ type: 'whiteboard', title: 'P', banner: image }] })).error).toBe(true);
  });

  it('takes a file of the computer through an address of its own', async () => {
    const { call } = await connect();
    const id = await create(call, { title: 'Doc' });
    const { url, run, uploaded } = (await call('upload_image', { pageId: id, caption: 'Secreto' })).data;
    expect(uploaded).toBe(false);
    expect(run).toContain(url);
    expect(Buffer.from(url.split('/').at(-1), 'base64url').toString('latin1')).not.toMatch(/Secreto|ana/);
    const send = (address: string, body: BodyInit | null, method = 'PUT') => handleCloudRequest(new Request(address, { method, body }));
    const reply = await send(url, new Uint8Array(PNG));
    expect(reply.status).toBe(200);
    expect(await reply.json()).toMatchObject({ placed: true, width: 1, height: 1 });
    expect((await stored(id)).content).toContain('Secreto');
    expect((await send(url, 'esto no es ninguna foto')).status).toBe(400);
    expect((await send(url, null, 'GET')).status).toBe(405);
    expect((await send(url.slice(0, -4) + 'AAAA', new Uint8Array(PNG))).status).toBe(401);
    expect((await send(url, new Uint8Array(12 * 1024 * 1024 + 1))).status).toBe(413);
    vi.useFakeTimers({ now: Date.now() + 16 * 60_000, toFake: ['Date'] });
    try { expect((await send(url, new Uint8Array(PNG))).status).toBe(401); } finally { vi.useRealTimers(); }
    expect((await call('upload_image', { pageId: 'no-existe' })).error).toBe(true);
  });

  it('copies images of the web, and never opens the inner network', async () => {
    const { call } = await connect();
    const id = await create(call, { type: 'whiteboard', title: 'Pizarra' });
    const web: Record<string, () => Response> = {
      'https://fotos.example/a.png': () => new Response(null, { status: 302, headers: { location: '/b.png' } }), 'https://fotos.example/b.png': () => new Response(new Uint8Array(PNG)),
      'https://fotos.example/web': () => new Response('<!doctype html><title>Foto</title>'), 'https://fotos.example/dentro': () => new Response(null, { status: 302, headers: { location: 'https://interno.example/x.png' } }),
    };
    const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => web[String(input)]?.() ?? new Response(null, { status: 404 }));
    try {
      const draw = (image: string) => call('draw_whiteboard', { id, add: [{ id: 'foto', type: 'image', image, text: 'La foto' }] });
      for (const [address, reason] of [['https://fotos.example/web', 'no lleva a una imagen'], ['https://fotos.example/nada', '404'], ['https://fotos.example/dentro', 'públicas'], ['https://interno.example/x.png', 'públicas'], ['https://127.0.0.1/x.png', 'públicas']]) {
        expect((await draw(address)).text).toContain(reason);
      }
      expect(fetched.mock.calls.some(([input]) => String(input).includes('interno'))).toBe(false);
      expect((await draw('https://fotos.example/a.png')).error).toBe(false);
    } finally { fetched.mockRestore(); }
    const scene = JSON.parse((await stored(id)).content);
    const picture = scene.elements.find((element: { id: string }) => element.id === 'foto');
    const { dataURL } = scene.files[picture.fileId];
    expect(dataURL).toMatch(/^knote-asset:/);
    expect((await call('read_page', { id })).text).toContain(`"image":"${dataURL}"`);
    expect((await call('read_image', { assetId: dataURL })).error).toBe(false);
    expect((await (await connect('bea')).call('create_pages', { pages: [{ type: 'whiteboard', title: 'Ajena', shapes: [{ type: 'image', image: dataURL }] }] })).error).toBe(true);
    const made = await create(call, { type: 'whiteboard', title: 'Otra', shapes: [{ type: 'image', image: dataURL }] });
    expect((await stored(made)).content).toContain(dataURL);
  });

  it('shows a whiteboard as a picture, whole or in part', async () => {
    const { client, call } = await connect('ana', { access: 'edit' });
    const image = (await call('upload_image', { data: PNG.toString('base64') })).data.image;
    const id = await create(call, { type: 'whiteboard', title: 'Dibujo', shapes: [
      { id: 'sol', type: 'star', text: 'Sol', color: '#ffe08a', x: 0, y: 0, width: 200, height: 200, group: 'cielo' }, { id: 'foto', type: 'image', image, x: 1000, y: 0, width: 200, height: 200 }, { type: 'arrow', from: 'sol', to: 'foto', text: 'mira' },
    ] });
    const look = async (args: Record<string, unknown> = {}) => {
      const [picture, about] = (await client.callTool({ name: 'view_whiteboard', arguments: { id, ...args } })).content as { type: string; data: string; mimeType: string; text: string }[];
      expect(picture).toMatchObject({ type: 'image', mimeType: 'image/png' });
      const bytes = Buffer.from(picture.data, 'base64');
      return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), size: bytes.length, about: JSON.parse(about.text) };
    };
    const whole = await look();
    expect(whole).toMatchObject({ width: 1200, about: { covers: { x: -24, y: -24, width: 1248, height: 248 } } });
    expect(whole.about.notes).toBeUndefined();
    expect((await look({ only: ['cielo'], size: 400 }))).toMatchObject({ width: 400, about: { covers: { width: 248 } } });
    expect((await look({ area: { x: 0, y: 0, width: 100, height: 50 } })).about.covers).toEqual({ x: -24, y: -24, width: 148, height: 98 });
    expect((await call('view_whiteboard', { id, only: ['nada'] })).text).toContain('No hay ningún elemento');
    expect((await call('view_whiteboard', { id: await create(call, { title: 'Doc' }) })).text).toContain('no es una pizarra');
    expect((await call('view_whiteboard', { id: await create(call, { type: 'whiteboard', title: 'Vacía' }) })).text).toBe('(empty board)');
    expect((await (await connect('bea')).call('view_whiteboard', { id })).error).toBe(true);
  });

  it('does not fill a whiteboard with sticky notes unless they were asked for', async () => {
    const { call } = await connect();
    const notes = (count: number) => Array.from({ length: count }, (_, index) => ({ type: 'note', text: String(index) }));
    expect((await call('create_pages', { pages: [{ type: 'whiteboard', title: 'Ideas', shapes: notes(4) }] })).text).toContain('stickyNotes');
    const id = await create(call, { type: 'whiteboard', title: 'Ideas', shapes: notes(2) });
    expect((await call('draw_whiteboard', { id, add: notes(2) })).text).toContain('stickyNotes');
    expect((await call('draw_whiteboard', { id, add: notes(1) })).error).toBe(false);
    expect((await call('draw_whiteboard', { id, add: [{ type: 'rectangle', text: 'Idea' }] })).error).toBe(false);
    expect((await call('draw_whiteboard', { id, add: notes(3), clear: true })).error).toBe(false);
    expect((await call('draw_whiteboard', { id, add: notes(10), stickyNotes: true })).error).toBe(false);
  });

  it('publishes, invites and works on pages shared by someone else', async () => {
    const [ana, bea] = [await connect('ana'), await connect('bea')];
    await Promise.all(['ana', 'bea'].map((user) => handleCloudRequest(new Request(origin + '/api/live', { headers: { cookie: user } }))));
    const id = await create(ana.call, { title: 'Plan', content: 'hola' });
    const link = (await ana.call('publish_page', { id })).data;
    expect(link.url).toMatch(/^https:\/\/knote\.example\/p\/[\w-]{43}$/);
    expect((await ana.call('get_sharing', { id })).data.publicLink).toEqual(link);
    expect((await handleCloudRequest(new Request(origin + '/api/public/' + link.url.split('/').at(-1)))).status).toBe(200);
    await ana.call('unpublish_page', { id });
    expect((await handleCloudRequest(new Request(origin + '/api/public/' + link.url.split('/').at(-1)))).status).toBe(404);

    expect((await ana.call('invite_to_page', { id, username: '@Bea' })).data.status).toBe('pending');
    const invitationId = /invites to «Plan» \(([\w-]+)\)/.exec((await bea.call('get_workspace')).text)![1];
    const shared = (await bea.call('answer_invitation', { invitationId, accept: true })).data.id;
    const edit = (await bea.call('edit_content', { id: shared, steps: [{ op: 'append', markdown: 'desde fuera' }] })).data;
    expect((await stored(id)).content).toContain('desde fuera');
    expect((await bea.call('update_pages', { changes: [{ id: shared, favorite: true }] })).error).toBe(true);
    expect((await bea.call('delete_pages', { ids: [shared] })).error).toBe(true);
    await bea.call('restore_version', { versionId: edit.undoWith });
    expect((await stored(id)).content).not.toContain('desde fuera');
    const { people } = (await ana.call('get_sharing', { id })).data;
    await ana.call('remove_from_page', { id, person: people.find((person: { role: string }) => person.role === 'editor').id });
    expect((await bea.call('read_page', { id: shared })).error).toBe(true);
  });

  it('tells the open screens of that account, and nobody else', async () => {
    const { call } = await connect();
    const screens = ['ana', 'bea'].map((subject) => ({ client: subject, subject, page: null, send: vi.fn(), close: vi.fn() }));
    screens.forEach((screen) => liveConnections.set(screen.client, screen as unknown as LiveConnection));
    await create(call, { title: 'Nueva' });
    screens.forEach((screen) => liveConnections.delete(screen.client));
    expect(screens[0].send).toHaveBeenCalledWith({ type: 'workspace' });
    expect(screens[1].send).not.toHaveBeenCalled();
  });

  it('does not lose simultaneous edits', async () => {
    const { call } = await connect();
    const id = await create(call, { type: 'tasks', title: 'Lista' });
    await Promise.all(Array.from({ length: 12 }, (_, index) => call('add_entries', { pageId: id, entries: [{ title: String(index) }] })));
    expect((await stored(id)).entries).toHaveLength(12);
  });

  it('writes components, changes a piece of them and explains what is wrong', async () => {
    const { call } = await connect();
    const id = await create(call, { title: 'Guía', content: 'Hola\n\n:::steps Instalar\n[{ "title": "Descarga" }, { "title": "Abre", "text": "El **archivo**" }]\n:::\n\n:::toggle Más\n:::stats\n{ "items": [{ "title": "Ventas", "value": "10 €" }] }\n:::\n:::\n\n:::table Precios {"style":"zebra","color":"#338ced","rows":{"1":"#ffc9a3"}}\n| A | B |\n| --- | ---: |\n| [web](https://example.com) | 2 |\n:::' });
    const first = (await call('read_components', { id })).data;
    expect(first.components).toMatchObject([{ number: 1, type: 'steps', title: 'Instalar', items: [{ title: 'Descarga' }, { title: 'Abre' }] }, { number: 2, type: 'stats' }]);
    const page = (await call('read_page', { id })).text;
    expect(page).toContain(':::table Precios {"style":"zebra","color":"#338ced","rows":{"1":"#ffc9a3"}}');
    expect(page).toContain('[web](https://example.com)');
    expect((await call('update_components', { id, changes: [{ number: 1, set: { title: 'X' } }] })).text).toContain('revision');
    const reply = await call('update_components', { id, revision: first.revision, changes: [
      { number: 1, set: { title: null, style: 'checks' }, items: [{ op: 'set', at: 2, item: { title: 'Ábrelo' } }, { op: 'add', at: 1, item: { title: 'Busca' } }, { op: 'move', at: 3, to: 1 }] }, { type: 'stats', items: [{ op: 'add', item: { title: 'Bajas', value: '3' } }] },
    ] });
    expect(reply.data.changed).toEqual([1, 2]);
    expect((await call('read_components', { id })).data.components).toEqual([
      { number: 1, type: 'steps', style: 'checks', items: [{ title: 'Ábrelo', text: 'El **archivo**' }, { title: 'Busca' }, { title: 'Descarga' }] },
      { number: 2, type: 'stats', items: [{ title: 'Ventas', value: '10 €' }, { title: 'Bajas', value: '3' }] },
    ]);
    const revision = reply.data.revision;
    expect((await call('update_components', { id, revision, changes: [{ number: 1, set: { style: 'nube' } }] })).text).toContain('numbers, dots, checks');
    expect((await call('update_components', { id, revision, changes: [{ number: 9, set: { title: 'x' } }] })).text).toContain('No existe el componente 9');
    expect((await call('create_pages', { pages: [{ title: 'x', content: ':::cards\n[{ "titulo": "x" }]\n:::' }] })).text).toContain('titulo: no existe');
    expect((await call('restore_version', { versionId: reply.data.undoWith })).error).toBe(false);
    expect((await call('search', { query: 'descarga' })).data.results).toMatchObject([{ id }]);
  });

  it('corrects an exam and keeps what the user wrote', async () => {
    const { call } = await connect();
    const id = await create(call, { title: 'Examen', content: SAMPLE_EXAM });
    const before = (await call('read_components', { id })).data;
    expect(before.exams).toEqual([{ exam: 1, title: 'Historia', state: 'open', questions: [2, 3, 4], answered: 2 }]);
    expect(before.components[1].check).toEqual({ points: 1, state: 'right' });
    const first = (await call('grade_exam', { id })).data;
    expect(first).toMatchObject({ state: 'pending', score: 1, total: 4, results: [{ number: 2, state: 'right' }, { number: 3, state: 'pending', points: null }, { number: 4, state: 'wrong', points: 0 }], toRead: [{ number: 3, answer: 'Por la crisis.', of: 2 }] });
    expect((await call('grade_exam', { id, revision: first.revision, marks: [{ number: 3, points: 5 }] })).text).toContain('vale 2 puntos');
    const done = (await call('grade_exam', { id, revision: first.revision, marks: [{ number: 3, points: 1.5, feedback: 'Faltan las ideas ilustradas.' }], feedback: 'Repasa las fechas.' })).data;
    expect(done).toMatchObject({ state: 'graded', score: 2.5, total: 4, mark: 6.25, outOf: 10 });
    const after = (await call('read_components', { id })).data;
    expect(after.components[2]).toMatchObject({ answer: 'Por la crisis.', result: { points: 1.5, state: 'partial', feedback: 'Faltan las ideas ilustradas.' } });
    expect(after.exams[0]).toMatchObject({ mark: 6.25, feedback: 'Repasa las fechas.' });
    expect((await call('grade_exam', { id, reset: true })).data).toMatchObject({ state: 'open', questions: 3 });
    expect((await call('grade_exam', { id })).text).toContain('todavía no ha contestado');
    const plain = await create(call, { title: 'Doc', content: 'hola' });
    expect((await call('grade_exam', { id: plain })).text).toContain('ningún examen');
  });

  it('links pages made together, keeps the colour of links and says which ones lead nowhere', async () => {
    const { call } = await connect();
    const made = (await call('create_pages', { pages: [
      { title: 'Uno', key: 'uno', content: 'Ir a [dos](#dos){#338ced} y a [nada](/docs/a.md)\n\n:::buttons\n[{"title":"Dos","url":"#dos"}]\n:::' },
      { title: 'Dos', key: 'dos', content: 'Volver a [uno](#uno), [web](example.com) y [otra](#page-perdida)' },
    ] })).data;
    const [one, two] = made.created.map((page: { id: string }) => page.id);
    expect((await stored(one)).content).toContain(`<a href="#${two}" data-knote-text-color="#338ced" style="color:#338ced">dos</a>`);
    expect((await stored(one)).content).toContain(`&quot;url&quot;:&quot;#${two}&quot;`);
    expect((await stored(two)).content).toContain(`<a href="#${one}">uno</a>, <a href="https://example.com">web</a>`);
    expect(made.notes).toEqual([expect.stringContaining('«/docs/a.md»'), expect.stringContaining('«page-perdida»')]);

    const read = await call('read_page', { id: one });
    expect(read.text).toContain(`[dos](#${two}){#338ced}`);
    const fixed = await call('edit_content', { id: two, steps: [{ op: 'replace_text', find: '#page-perdida', replacement: '#' + one }] });
    expect(fixed.data).toMatchObject({ replaced: 1 });
    expect(fixed.data.notes).toBeUndefined();
    expect((await call('edit_content', { id: two, steps: [{ op: 'append', markdown: '[mal](nada)' }] })).data.notes).toEqual([expect.stringContaining('«nada»')]);

    const folder = (await call('create_pages', { pages: [{ type: 'folder', title: 'Carpeta', key: 'c' }, { title: 'A', key: 'a', parentKey: 'c', content: '[b](#b)' }, { title: 'B', key: 'b', parentKey: 'c' }] })).data.created;
    await call('duplicate_page', { id: folder[0].id });
    const pages = (await db().collection('pages').find({}).toArray()).map((item) => item.page as WorkspacePage);
    const copy = pages.find((page) => page.title === 'Carpeta (copia)')!;
    const [a, b] = ['A', 'B'].map((title) => pages.find((page) => page.parentId === copy.id && page.title === title)!);
    expect(a.content).toContain(`href="#${b.id}"`);
  });

  it('teaches with examples that work', async () => {
    const { client, call, names } = await connect();
    expect((await call('read_guide')).text).toContain('- whiteboards:');
    const guide = (await call('read_guide', { topics: GUIDE_IDS })).text;
    const examples = [...guide.matchAll(/```json (\w+)\n([\s\S]*?)\n```/g)];
    expect(examples.length).toBeGreaterThan(15);
    for (const [, name, source] of examples) {
      // Each one starts from fresh pages, so that their numbers and revisions are those of the example.
      const { created } = (await call('create_pages', { pages: [
        { title: 'Doc', content: 'Primero\n\nSegundo\n\nTercero' }, { type: 'board', title: 'Tablero', entries: [{ title: 'A', due: '2027-01-01' }] },
        { type: 'whiteboard', title: 'Pizarra', shapes: [{ id: 'a', type: 'rectangle', text: 'A' }] }, { type: 'code', title: 'Código', content: 'a = 1\nprint(a)' }, { type: 'folder', title: 'Carpeta' }, { title: 'Examen', content: SAMPLE_EXAM },
      ] })).data;
      const [doc, board, whiteboard, code, folder, exam] = created.map((page: { id: string }) => page.id);
      const ids: Record<string, string> = { DOC_ID: doc, BOARD_ID: board, WHITEBOARD_ID: whiteboard, CODE_ID: code, FOLDER_ID: folder, EXAM_ID: exam, ENTRY_ID: (await stored(board)).entries[0].id, IMAGE_ID: (await call('upload_image', { data: PNG.toString('base64') })).data.image };
      const reply = await call(name, JSON.parse(source.replace(/\b[A-Z]+_ID\b/g, (key) => ids[key])));
      expect(reply.error, `${name}: ${reply.text}\n${source}`).toBe(false);
    }
    // Every tool it talks about exists, and it leaves none of them out.
    const mentioned = new Set(guide.match(/\b(?:read|get|list|query|grade|create|update|edit|duplicate|delete|restore|add|move|draw|view|upload|publish|unpublish|invite|remove|answer)_[a-z_]+\b/g));
    expect([...mentioned].filter((name) => !names.includes(name))).toEqual([]);
    expect(names.filter((name) => name !== 'read_guide' && !mentioned.has(name) && !guide.includes(name))).toEqual([]);
    expect(JSON.stringify(await client.readResource({ uri: 'knote://guide/tasks' }))).toContain('Por hacer');
    expect((await (await connect('ana', { access: 'read' })).call('read_guide', { topics: ['sharing'] })).text).toContain('this connection cannot');
  });

  it('describes itself in a way every client understands', async () => {
    const { client, call } = await connect();
    const id = await create(call, { title: 'Doc', content: '**hola**' });
    for (const { name, description, inputSchema, annotations } of (await client.listTools()).tools) {
      expect(description, name).toBeTruthy();
      expect(annotations?.title, name).toBeTruthy();
      expect(inputSchema.type, name).toBe('object');
      expect(JSON.stringify(inputSchema), name).not.toContain('$ref');
    }
    expect(client.getInstructions()).toContain('get_workspace');
    expect((await client.listResources()).resources).toEqual(expect.arrayContaining([expect.objectContaining({ uri: `knote://page/${id}`, name: 'Doc' }), expect.objectContaining({ uri: 'knote://guide/start' })]));
    expect((await client.readResource({ uri: `knote://page/${id}` })).contents[0]).toMatchObject({ text: '# Doc\n\n**hola**' });
    expect((await client.listPrompts()).prompts).toHaveLength(5);
    expect(JSON.stringify(await client.getPrompt({ name: 'planificar_semana', arguments: { tema: 'el viaje' } }))).toContain('el viaje');
  });
});

describe('MCP live activity', () => {
  it('tells the screens of the account, and only them, what the assistant does', async () => {
    const heard: Record<string, AgentEvent[]> = { ana: [], bea: [] };
    for (const subject of ['ana', 'bea']) liveConnections.set(subject, { client: subject, subject, person: { id: subject, name: subject, username: subject, picture: null }, page: null, cursor: null, audience: null, pointerTurn: 0, input: null, behind: () => false, close: () => undefined, send: (event: { type: string }) => { if (event.type === 'agent') heard[subject].push(event as AgentEvent); } } as unknown as LiveConnection);
    try {
      const { call, names } = await connect('ana');
      expect(names.filter((name) => !agentKnows(name))).toEqual([]);
      const id = await create(call, { type: 'database', title: 'Secreto' });
      await call('add_entries', { pageId: id, entries: [{ title: 'Uno' }, { title: 'Dos' }] });
      await call('read_page', { id: 'no-existe' });
      expect(heard.ana.map(({ tool, state }) => `${tool} ${state}`)).toEqual(['create_pages start', 'create_pages done', 'add_entries start', 'add_entries done', 'read_page start', 'read_page failed']);
      expect(heard.ana[1]).toMatchObject({ name: 'Codex', pages: [id], amount: 1 });
      expect(heard.ana[3]).toMatchObject({ pages: [id], amount: 2, step: heard.ana[2].step });
      expect(JSON.stringify(heard.ana)).not.toMatch(/Secreto|Uno/);
      expect(heard.bea).toEqual([]);
      const { recentAgents } = await import('./live-hub');
      expect(recentAgents('ana').every((event) => event.state !== 'start')).toBe(true);
    } finally { liveConnections.delete('ana'); liveConnections.delete('bea'); }
  });
});
