import { file, serve } from 'bun';
import { resolve, sep } from 'node:path';
import { dispatchApiRequest } from './api-dispatch.js';
import { convertCalendars } from './calendar-migration.js';
import { crossOriginIsolationHeaders } from './cross-origin-isolation.js';
import { acceptLiveSocket, liveSocket } from './live-socket.js';
import { getDatabase } from './mongodb.js';

const root = resolve('dist');
/** Code of earlier builds: a tab that was open during a deployment still asks for it. */
const retired = process.env.KNOTE_RETIRED_ASSETS ? resolve(process.env.KNOTE_RETIRED_ASSETS) : null;
const origin = new URL(process.env.KARMANCOSID_REDIRECT_URI || 'http://localhost:3000').origin;
const index = file(resolve(root, 'index.html'));
if (!await index.exists()) throw Error('Run bun run build before starting KNote.');

async function respond(request: Request) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path.startsWith('/api/') || path.startsWith('/auth/') || path.startsWith('/.well-known/oauth-')) {
    // The proxy terminates TLS. Use the configured origin for cookies and CSRF checks.
    return dispatchApiRequest(new Request(origin + path + url.search, request));
  }
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
  if (path === '/healthz') return Response.json({ service: 'KNote', runtime: 'bun' });
  let decoded: string;
  try { decoded = decodeURIComponent(path); } catch { return new Response(null, { status: 400 }); }
  if (/[\\\0]/.test(decoded) || decoded.split('/').some(part => part.startsWith('.'))) {
    return new Response(null, { status: 404 });
  }
  const absolute = resolve(root, '.' + decoded);
  const shared = /^\/p\/[^/]+$/.test(path);
  const connecting = path === '/conectar';
  const spa = path === '/' || /^\/carga\/?$/.test(path) || shared || connecting;
  if (!spa && !absolute.startsWith(root + sep)) return new Response(null, { status: 404 });
  let asset = spa ? index : file(absolute);
  if (!await asset.exists()) {
    const earlier = retired && decoded.startsWith('/assets/') ? resolve(retired, decoded.slice('/assets/'.length)) : null;
    if (earlier?.startsWith(retired + sep)) asset = file(earlier);
    // Without this the proxy may remember for a while that a file is missing.
    if (!await asset.exists()) return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const headers = new Headers({
    'Content-Type': asset.type,
    'Cache-Control': shared ? 'private, no-store' : path.startsWith('/assets/') ? 'public, max-age=31536000, immutable'
      // The films and covers of the home page weigh too much to download on every visit.
      : /^\/(?:media|plantillas)\//.test(path) ? 'public, max-age=604800' : 'no-cache',
  });
  if (shared) {
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  }
  if (connecting) {
    // Nobody may draw this screen inside their own to obtain a click.
    headers.set('Content-Security-Policy', "frame-ancestors 'none'");
    headers.set('X-Frame-Options', 'DENY');
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('Cache-Control', 'private, no-store');
  }
  return new Response(request.method === 'HEAD' ? null : asset, { headers });
}

const server = serve({
  hostname: process.env.HOST || '0.0.0.0',
  port: Number(process.env.SERVER_PORT || process.env.PORT || 3000),
  maxRequestBodySize: 12 * 1024 * 1024,
  websocket: liveSocket,
  async fetch(request, server) {
    const { pathname, search } = new URL(request.url);
    if (pathname === '/api/live/socket') {
      const trusted = new Request(origin + pathname + search, { headers: request.headers });
      return acceptLiveSocket(request, trusted, (data) => server.upgrade(request, { data }));
    }
    // The live connection stays open for as long as the page does.
    if (pathname === '/api/live/stream') server.timeout(request, 0);
    const response = await respond(request);
    const document = response.headers.get('content-type')?.startsWith('text/html') ?? false;
    for (const [name, value] of Object.entries(crossOriginIsolationHeaders(request.headers.get('user-agent'), { document }))) {
      // An application may open the connection in a window and wait for it: isolating it, or the sign-in on the way, would cut them off.
      if (name === 'Cross-Origin-Opener-Policy' && (pathname === '/conectar' || pathname.startsWith('/auth/'))) continue;
      if (name === 'Vary') response.headers.append(name, value);
      else if (name === 'Cross-Origin-Resource-Policy' && response.headers.has(name)) continue;
      else response.headers.set(name, value);
    }
    response.headers.set('X-Content-Type-Options', 'nosniff');
    return response;
  },
  error() { return new Response('Error interno.', { status: 500 }); },
});
console.log('KNote listening on port', server.port);
// A build that is only being tried out does not touch the data.
if (!process.env.KNOTE_TRIAL) void getDatabase().then(convertCalendars).then((count) => { if (count) console.log('Calendars turned into tables:', count); })
  .catch((error: unknown) => { console.error('[KNote] Calendars could not be converted', { errorType: error instanceof Error ? error.name : 'UnknownError' }); });
