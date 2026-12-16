// @vitest-environment node
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';

const revocations = new Map<string, number>();
vi.mock('./session-revocation.js', () => ({
  revokeSessions: async (subject: string, before: number) => { revocations.set(subject, before); },
  isSessionRevoked: async (subject: string, issuedAt: number) => issuedAt <= (revocations.get(subject) ?? -1),
}));
const { handleAuthRequest } = await import('./karmancos-auth');

const ISSUER = 'https://id.example.test';
const ORIGIN = 'http://localhost:5173';
let privateKey: CryptoKey;
let jwk: Record<string, unknown>;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  jwk = { ...await exportJWK(pair.publicKey), kid: 'test', alg: 'RS256', use: 'sig' };
});

beforeEach(() => {
  revocations.clear();
  Object.assign(process.env, {
    KARMANCOSID_ISSUER: ISSUER, KARMANCOSID_CLIENT_ID: 'knote', KARMANCOSID_CLIENT_SECRET: 'not-a-real-secret',
    KARMANCOSID_REDIRECT_URI: `${ORIGIN}/auth/callback`, KNOTE_SESSION_SECRET: 'only-for-tests-'.repeat(4),
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

const sign = (claims: Record<string, unknown>, subject = 'person') => new SignJWT(claims)
  .setProtectedHeader({ alg: 'RS256', kid: 'test' }).setIssuer(ISSUER).setAudience('knote').setSubject(subject)
  .setIssuedAt().setExpirationTime('2m').setJti(crypto.randomUUID()).sign(privateKey);

/** Plays the provider: discovery, keys and the token answer. */
function provider(nonce: () => string) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes('openid-configuration')) return Response.json({
      issuer: ISSUER, authorization_endpoint: `${ISSUER}/oauth2/authorize`, token_endpoint: `${ISSUER}/oauth2/token`, jwks_uri: `${ISSUER}/oauth2/jwks`,
      response_types_supported: ['code'], code_challenge_methods_supported: ['S256'], id_token_signing_alg_values_supported: ['RS256'],
    });
    if (url.endsWith('/oauth2/jwks')) return Response.json({ keys: [jwk] });
    if (url.endsWith('/oauth2/token')) return Response.json({ access_token: 'access', token_type: 'Bearer', expires_in: 300, id_token: await sign({ nonce: nonce(), name: 'Alba' }) });
    throw new Error(`Unexpected request to ${url}`);
  });
}

async function signIn(query: string) {
  let nonce = '';
  provider(() => nonce);
  const start = await handleAuthRequest(new Request(`${ORIGIN}/auth/login?${query}`), '/auth/login');
  const target = new URL(start.headers.get('location') ?? '');
  nonce = target.searchParams.get('nonce') ?? '';
  const transaction = start.headers.getSetCookie()[0].split(';')[0];
  const answer = (parameters: string) => handleAuthRequest(
    new Request(`${ORIGIN}/auth/callback?state=${target.searchParams.get('state')}&${parameters}`, { headers: { cookie: transaction } }), '/auth/callback');
  return { target, answer };
}

const sessionOf = (response: Response) => response.headers.getSetCookie().find((cookie) => cookie.startsWith('knote_session='))?.split(';')[0] ?? '';
const profile = async (cookie: string) => (await (await handleAuthRequest(new Request(`${ORIGIN}/auth/session`, { headers: { cookie } }), '/auth/session')).json()).profile;

test('the popup signs in, tells the other window and carries no personal data', async () => {
  const { target, answer } = await signIn('display=popup&prompt=select_account');
  expect(target.searchParams.get('display')).toBe('popup');
  expect(target.searchParams.get('prompt')).toBe('select_account');
  const response = await answer('code=abc');
  const page = await response.text();
  expect(response.status).toBe(200);
  expect(page).toContain("BroadcastChannel('knote-auth')");
  expect(page).not.toContain('Alba');
  expect(await profile(sessionOf(response))).toMatchObject({ subject: 'person', fullName: 'Alba' });
});

test('the full page keeps returning to where the person was', async () => {
  const { target, answer } = await signIn('returnTo=%2F%3Fpage%3D1');
  expect(target.searchParams.has('display')).toBe(false);
  const response = await answer('code=abc');
  expect(response.headers.get('location')).toBe(`${ORIGIN}/?page=1`);
});

test('cancelling is reported without opening a session', async () => {
  const { answer } = await signIn('display=popup');
  const response = await answer('error=access_denied');
  expect(await response.text()).toContain('{"error":"denied"}');
  expect(sessionOf(response)).toBe('');
});

test('a signed sign-out notice ends the session and other tokens do not', async () => {
  const { answer } = await signIn('display=popup');
  const cookie = sessionOf(await answer('code=abc'));
  const notify = async (token: string) => (await handleAuthRequest(new Request(`${ORIGIN}/auth/backchannel-logout`, {
    method: 'POST', body: new URLSearchParams({ logout_token: token }),
  }), '/auth/backchannel-logout')).status;
  const events = { 'http://schemas.openid.net/event/backchannel-logout': {} };
  vi.spyOn(console, 'error').mockImplementation(() => undefined);

  expect(await notify(await sign({}))).toBe(400);
  expect(await notify(await sign({ events, nonce: 'n' }))).toBe(400);
  expect(await notify(`${(await sign({ events })).slice(0, -8)}AAAAAAAA`)).toBe(400);
  expect(await profile(cookie)).not.toBeNull();
  expect(await notify(await sign({ events }, 'someone-else'))).toBe(200);
  expect(await profile(cookie)).not.toBeNull();
  expect(await notify(await sign({ events }))).toBe(200);
  expect(await profile(cookie)).toBeNull();
});
