import { authenticatedProfile, cloudError, cloudResponse, isRecord, requireSameOrigin } from './cloud-http.js';
import type { KarmancosProfile } from './karmancos-auth.js';
import { personId } from './live.js';
import { allowsRedirect, findClient, keepClient, redirectPlace, registerClient, type OAuthClient } from './oauth/client.js';
import { createCode, giveBack, grantsOf, redeemCode, refresh, removeGrant, requestedAccess, SCOPES, type OAuthAccess } from './oauth/grants.js';

/**
 * OAuth 2.1 for applications that connect by signing in, such as ChatGPT: discovery, registration, PKCE and rotating refresh tokens.
 * People sign in with Karmancos ID as always; KNote only decides what each application may do with their workspace.
 */
const BODY_BYTES = 64 * 1024;
/** Has to fit in the cookie that remembers it while the person signs in. */
const REQUEST_LENGTH = 2_400;
const METADATA_PATH = '/.well-known/oauth-protected-resource';
const resourceOf = (origin: string) => origin + '/api/mcp';

/** What a request without a valid token is told, so that the application knows where to begin. */
export const challenge = (origin: string, sentToken: boolean) => `Bearer realm="KNote", ${sentToken ? 'error="invalid_token", ' : ''}resource_metadata="${origin}${METADATA_PATH}/api/mcp", scope="${SCOPES.edit}"`;

// Applications that run in a browser read these from their own site. None of them looks at cookies.
const open = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, MCP-Protocol-Version', 'Cross-Origin-Resource-Policy': 'cross-origin' };
const reply = (body: unknown, status = 200) => cloudResponse(body, status, open);
const oauthError = (error: string, description: string, status = 400) => reply({ error, error_description: description }, status);

function resourceMetadata(origin: string) {
  return {
    resource: resourceOf(origin), authorization_servers: [origin], scopes_supported: SCOPES.full.split(' '), bearer_methods_supported: ['header'], resource_name: 'KNote',
    resource_documentation: 'https://github.com/Spinnin34/KNote#conectar-una-ia-por-mcp',
  };
}
function serverMetadata(origin: string) {
  return {
    issuer: origin, authorization_endpoint: origin + '/conectar', token_endpoint: origin + '/api/oauth/token', registration_endpoint: origin + '/api/oauth/register', revocation_endpoint: origin + '/api/oauth/revoke',
    scopes_supported: SCOPES.full.split(' '), response_types_supported: ['code'], response_modes_supported: ['query'], grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'], revocation_endpoint_auth_methods_supported: ['none'], code_challenge_methods_supported: ['S256'],
    client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
  };
}

async function readBody(request: Request): Promise<string | null> {
  if (Number(request.headers.get('content-length') ?? 0) > BODY_BYTES) return null;
  const body = await request.text();
  return body.length > BODY_BYTES ? null : body;
}
async function readObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const value = JSON.parse(await readBody(request) ?? '') as unknown;
    return isRecord(value) ? value : null;
  } catch { return null; }
}

// Registering needs no account, so each address gets a few and everybody together a sensible amount.
const registrations = new Map<string, number>();
let windowStart = 0;
function mayRegister(request: Request): boolean {
  if (Date.now() - windowStart > 60 * 60_000) { registrations.clear(); windowStart = Date.now(); }
  const address = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';
  const [own, all] = [registrations.get(address) ?? 0, registrations.get('*') ?? 0];
  if (own >= 60 || all >= 1_000) return false;
  registrations.set(address, own + 1);
  registrations.set('*', all + 1);
  return true;
}
async function register(request: Request): Promise<Response> {
  if (!mayRegister(request)) return oauthError('temporarily_unavailable', 'Too many registrations. Try again later.', 429);
  const client = await registerClient(await readObject(request));
  if (!client) return oauthError('invalid_redirect_uri', 'redirect_uris must be https addresses, a loopback address or the scheme of an application.');
  return reply({
    client_id: client.id, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: client.name, redirect_uris: client.redirectUris,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: SCOPES.full,
  }, 201);
}

interface Authorization { client: OAuthClient; redirectUri: string; state: string | null; challenge: string; access: OAuthAccess }
/** `back` is set once it is certain that the answer goes to the right place. Until then the problem is only shown here. */
type Problem = { message: string; back?: string };

function answerUrl(origin: string, redirectUri: string, state: string | null, values: Record<string, string>): string {
  const url = new URL(redirectUri);
  for (const [name, value] of Object.entries({ ...values, ...(state === null ? {} : { state }), iss: origin })) url.searchParams.set(name, value);
  return url.href;
}
async function readAuthorization(origin: string, query: unknown): Promise<Authorization | Problem> {
  if (typeof query !== 'string' || !query) return { message: 'Falta la solicitud. Empieza la conexión desde la aplicación que quieres usar con KNote.' };
  if (query.length > REQUEST_LENGTH) return { message: 'La solicitud de la aplicación es demasiado larga.' };
  const parameters = new URLSearchParams(query);
  const names = [...parameters.keys()];
  if (new Set(names).size !== names.length) return { message: 'La solicitud de la aplicación tiene datos repetidos.' };
  const client = await findClient(parameters.get('client_id') ?? '');
  if (!client) return { message: 'KNote no reconoce esta aplicación. Quita la conexión en ella y vuelve a añadirla.' };
  const redirectUri = parameters.get('redirect_uri') ?? '';
  if (!allowsRedirect(client, redirectUri)) return { message: 'La dirección de vuelta no es la que registró la aplicación. Por seguridad, la conexión no puede continuar.' };

  const state = parameters.get('state');
  const problem = (error: string, message: string): Problem => ({ message, back: answerUrl(origin, redirectUri, state, { error }) });
  if (parameters.get('response_type') !== 'code') return problem('unsupported_response_type', 'La aplicación pide un tipo de conexión que KNote no admite.');
  const pkce = parameters.get('code_challenge') ?? '';
  if (parameters.get('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(pkce)) return problem('invalid_request', 'La aplicación no usa la protección PKCE que KNote exige.');
  if (!isResource(origin, parameters.get('resource'))) return problem('invalid_target', 'La aplicación pide acceso a otro servicio, no a este KNote.');
  return { client, redirectUri, state, challenge: pkce, access: requestedAccess(parameters.get('scope') ?? '') };
}
/** Older applications leave it out or give the address of the site. */
const isResource = (origin: string, value: string | null) => value === null || [resourceOf(origin), origin].includes(value.replace(/\/$/, ''));

const accountOf = (profile: KarmancosProfile) => ({
  id: personId(profile.subject), name: profile.fullName || [profile.givenName, profile.familyName].filter(Boolean).join(' ') || profile.username || 'Tu cuenta', username: profile.username,
});

/** The screen at /conectar: describes the request, and later says yes or no. */
async function consent(request: Request, decide: boolean): Promise<Response> {
  const denied = requireSameOrigin(request);
  if (denied) return denied;
  const profile = await authenticatedProfile(request);
  if (profile instanceof Response) return profile;
  const { origin } = new URL(request.url);
  const body = await readObject(request);
  if (!body) return cloudError('Solicitud inválida.', 400);
  const authorization = await readAuthorization(origin, body.query);
  if ('message' in authorization) return cloudResponse({ error: authorization.message, ...(authorization.back ? { back: authorization.back } : {}) }, 400);
  const { client, redirectUri, state } = authorization;
  const place = redirectPlace(redirectUri);
  const account = accountOf(profile);
  if (!decide) return cloudResponse({ app: { name: client.name, place }, access: authorization.access, account });

  // Another window may have changed the account since the screen was drawn.
  if (body.account !== account.id) return cloudError('La cuenta ha cambiado. Recarga la página para continuar.', 409);
  if (body.access === null) return cloudResponse({ redirect: answerUrl(origin, redirectUri, state, { error: 'access_denied' }) });
  if (typeof body.access !== 'string' || !Object.hasOwn(SCOPES, body.access)) return cloudError('Permiso inválido.', 400);
  const code = await createCode({ owner: profile.subject, clientId: client.id, name: client.name, place, redirectUri, challenge: authorization.challenge, access: body.access as OAuthAccess });
  await keepClient(client.id);
  return cloudResponse({ redirect: answerUrl(origin, redirectUri, state, { code }) });
}

async function token(request: Request): Promise<Response> {
  const form = new URLSearchParams(await readBody(request) ?? '');
  const read = (name: string) => form.get(name) ?? '';
  const { origin } = new URL(request.url);
  if (!isResource(origin, form.get('resource'))) return oauthError('invalid_target', 'The resource is not this KNote.');
  if (!read('client_id')) return oauthError('invalid_request', 'client_id is missing.');
  if (read('grant_type') === 'authorization_code') {
    const issued = await redeemCode({ code: read('code'), clientId: read('client_id'), redirectUri: read('redirect_uri'), verifier: read('code_verifier') });
    return issued ? reply(issued) : oauthError('invalid_grant', 'The code is not valid, has expired or was already used.');
  }
  if (read('grant_type') === 'refresh_token') {
    const issued = await refresh(read('refresh_token'), read('client_id'));
    return issued ? reply(issued) : oauthError('invalid_grant', 'The connection has ended. Connect to KNote again.');
  }
  return oauthError('unsupported_grant_type', 'Use authorization_code or refresh_token.');
}

/** The applications a person has connected, and the way to disconnect them. */
async function connections(request: Request): Promise<Response> {
  const denied = requireSameOrigin(request);
  if (denied) return denied;
  const profile = await authenticatedProfile(request);
  if (profile instanceof Response) return profile;
  const body = await readObject(request);
  if (!body || (body.remove !== undefined && typeof body.remove !== 'string')) return cloudError('Solicitud inválida.', 400);
  if (typeof body.remove === 'string') await removeGrant(profile.subject, body.remove);
  return cloudResponse({ apps: await grantsOf(profile.subject) });
}

const publicRoutes: Record<string, (request: Request) => Promise<Response>> = {
  '/api/oauth/register': register,
  '/api/oauth/token': token,
  '/api/oauth/revoke': async (request) => { await giveBack(new URLSearchParams(await readBody(request) ?? '').get('token') ?? ''); return reply({}); },
};
const ownRoutes: Record<string, (request: Request) => Promise<Response>> = {
  '/api/oauth/request': (request) => consent(request, false),
  '/api/oauth/decide': (request) => consent(request, true),
  '/api/oauth/apps': connections,
};
// With and without the path of the resource: applications look in both places.
const metadataRoutes: Record<string, (origin: string) => unknown> = {
  [METADATA_PATH]: resourceMetadata, [`${METADATA_PATH}/api/mcp`]: resourceMetadata, '/api/oauth/resource': resourceMetadata,
  '/.well-known/oauth-authorization-server': serverMetadata, '/.well-known/oauth-authorization-server/api/mcp': serverMetadata, '/api/oauth/server': serverMetadata,
};

export const isOAuthRoute = (path: string) => path.startsWith('/api/oauth/') || path.startsWith('/.well-known/oauth-');
export async function handleOAuth(request: Request, path: string): Promise<Response> {
  const metadata = Object.hasOwn(metadataRoutes, path) ? metadataRoutes[path] : undefined;
  const run = Object.hasOwn(publicRoutes, path) ? publicRoutes[path] : undefined;
  if (request.method === 'OPTIONS' && (metadata || run)) return new Response(null, { status: 204, headers: open });
  if (metadata) return request.method === 'GET' ? reply(metadata(new URL(request.url).origin)) : cloudError('Método no permitido.', 405);
  const own = Object.hasOwn(ownRoutes, path) ? ownRoutes[path] : undefined;
  if (!run && !own) return cloudError('Ruta no encontrada.', 404);
  return request.method === 'POST' ? await (run ?? own)!(request) : cloudError('Método no permitido.', 405);
}
