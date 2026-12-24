// PROTOTYPE, throwaway (sparklanguages/ping#273). Plays both sides, the AI app and the browser,
// over real HTTP, as Claude identifies itself. Stops at the redirect to claude.ai and takes the
// code from it, so nothing is sent there. Run it before trying a real AI app.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const BASE = process.env.BETTER_AUTH_URL ?? '';
const RESOURCE = `${BASE}/api/mcp`;
const CLAUDE = {
  id: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
  redirect: 'https://claude.ai/api/mcp/auth_callback',
};
type Client = { id: string; redirect: string; secret?: string };
type Json = Record<string, unknown>;

const state = (...args: string[]) =>
  execFileSync('npx', ['tsx', 'src/prototype-connect/state.ts', ...args], {
    encoding: 'utf8',
  }).trim();
let failures = 0;
const check = (what: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failures++;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${what}${detail === '' ? '' : `  [${JSON.stringify(detail)}]`}`,
  );
};

/** A browser: cookies, and the signed request added to each call as Better Auth's client does. */
function browser() {
  const jar = new Map<string, string>();
  const send = async (url: string, init: RequestInit = {}) => {
    const res = await fetch(new URL(url, BASE), {
      redirect: 'manual',
      ...init,
      headers: { ...init.headers, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair = ''] = c.split(';');
      const at = pair.indexOf('=');
      if (/max-age=0/i.test(c)) jar.delete(pair.slice(0, at));
      else jar.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return res;
  };
  const post = async (path: string, body: Json, page?: URL) => {
    const res = await send(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: BASE, 'Sec-Fetch-Mode': 'cors' },
      body: JSON.stringify({ ...body, ...(page && { oauth_query: page.search.slice(1) }) }),
    });
    return { status: res.status, body: (await res.json().catch(() => ({}))) as Json };
  };
  const open = async (url: string | URL) => {
    const res = await send(String(url), {
      headers: { 'Sec-Fetch-Mode': 'navigate', Accept: 'text/html' },
    });
    // Node's fetch always says Sec-Fetch-Mode: cors, so Better Auth answers with JSON, not a 302.
    const json = (await res.json().catch(() => ({}))) as Json;
    return new URL(
      res.headers.get('location') ??
        String(
          json.url ?? `/none-${res.status}?${new URLSearchParams(json as Record<string, string>)}`,
        ),
      BASE,
    );
  };
  return { post, open };
}
type Browser = ReturnType<typeof browser>;

function request(client: Client, extra: Record<string, string> = { resource: RESOURCE }) {
  const verifier = randomBytes(32).toString('base64url');
  const url = new URL('/api/auth/oauth2/authorize', BASE);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: client.id,
    redirect_uri: client.redirect,
    scope: 'ping:read offline_access',
    state: randomBytes(8).toString('hex'),
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    ...extra,
  }).toString();
  return { url, verifier };
}

async function signIn(b: Browser, page: URL) {
  const first = await b.post(
    '/api/auth/sign-in/email',
    { email: process.env.PROTO_EMAIL, password: process.env.PROTO_PASSWORD },
    page,
  );
  check(
    'password step asks for a One-time password and does not resume',
    first.body.twoFactorRedirect === true && !first.body.url,
    first.status,
  );
  await b.post('/api/auth/two-factor/send-otp', {}, page);
  const second = await b.post(
    '/api/auth/two-factor/verify-otp',
    { code: state('otp'), trustDevice: false },
    page,
  );
  check(
    'One-time password step resumes the request',
    second.body.redirect === true,
    second.body.url && new URL(String(second.body.url), BASE).pathname,
  );
  return new URL(String(second.body.url), BASE);
}

async function approve(b: Browser, page: URL) {
  const answer = await b.post('/api/auth/oauth2/consent', { accept: true }, page);
  return new URL(String(answer.body.url), BASE);
}

async function token(client: Client, body: Record<string, string>) {
  const res = await fetch(`${BASE}/api/auth/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: client.id,
      ...(client.secret && { client_secret: client.secret }),
      ...body,
    }),
  });
  return { status: res.status, body: (await res.json()) as Json };
}
const exchange = (client: Client, at: URL, verifier: string, resource?: string) =>
  token(client, {
    grant_type: 'authorization_code',
    code: at.searchParams.get('code') ?? '',
    redirect_uri: client.redirect,
    code_verifier: verifier,
    ...(resource && { resource }),
  });
const refresh = (client: Client, t: unknown, resource?: string) =>
  token(client, {
    grant_type: 'refresh_token',
    refresh_token: String(t),
    ...(resource && { resource }),
  });

async function call(
  accessToken: unknown,
  method = 'tools/call',
  params: Json = { name: 'list_pings', arguments: {} },
) {
  const res = await fetch(RESOURCE, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return {
    status: res.status,
    challenge: res.headers.get('www-authenticate'),
    text: await res.text(),
  };
}

async function connect(b: Browser, client: Client = CLAUDE) {
  const r = request(client);
  const page = await b.open(r.url);
  const back = await approve(b, page);
  return (await exchange(client, back, r.verifier, RESOURCE)).body;
}

console.log('\n— Discovery');
const cold = await call(undefined);
check(
  'no token: 401 naming the metadata',
  cold.status === 401 && Boolean(cold.challenge?.includes('resource_metadata')),
  cold.challenge,
);
for (const path of [
  'oauth-protected-resource/api/mcp',
  'oauth-protected-resource',
  'oauth-authorization-server/api/auth',
]) {
  const res = await fetch(`${BASE}/.well-known/${path}`);
  check(path, res.ok && Boolean(res.headers.get('content-type')?.includes('json')), res.status);
}
const unknown = await fetch(`${BASE}/.well-known/nothing-here`);
check('unknown .well-known is a 404, not the web app', unknown.status === 404, unknown.status);

console.log('\n— First connection');
const me = browser();
const first = request(CLAUDE);
const signInPage = await me.open(first.url);
check(
  'signed out: sent to sign-in',
  signInPage.pathname === '/connect/sign-in',
  signInPage.pathname,
);
const consentPage = await signIn(me, signInPage);
check(
  'then to the connect screen',
  consentPage.pathname === '/connect/consent',
  consentPage.pathname,
);
const back = await approve(me, consentPage);
check(
  'approve: back to Claude with a code',
  back.href.startsWith(CLAUDE.redirect) && back.searchParams.has('code'),
  back.origin + back.pathname,
);
const tokens = await exchange(CLAUDE, back, first.verifier, RESOURCE);
check(
  'token issued, with a refresh token',
  tokens.status === 200 && Boolean(tokens.body.refresh_token),
  { expiresIn: tokens.body.expires_in, scope: tokens.body.scope },
);
const pings = await call(tokens.body.access_token);
check(
  'a read-only tool answers with fake Pings',
  pings.status === 200 && pings.text.includes('Lift inspection'),
  pings.status,
);
const secret = await call(tokens.body.access_token, 'tools/call', {
  name: 'search_threads',
  arguments: { wordings: ['aircon', 'AC'], from: 'Bob' },
});
check(
  'search works, and the Private channel stays out',
  secret.text.includes('Room 14') && !secret.text.includes('server room'),
  secret.status,
);

console.log('\n— Refresh');
const next = await refresh(CLAUDE, tokens.body.refresh_token, RESOURCE);
check(
  'refresh works and replaces the refresh token',
  next.status === 200 && next.body.refresh_token !== tokens.body.refresh_token,
  next.status,
);
const retry = await refresh(CLAUDE, tokens.body.refresh_token, RESOURCE);
check('the old one again within 30 s gets the same answer', retry.status === 200, retry.status);
state('sign-out');
const after = await refresh(CLAUDE, next.body.refresh_token, RESOURCE);
check(
  'ordinary sign-out does not end it',
  after.status === 200 && (await call(after.body.access_token)).status === 200,
  after.status,
);

console.log('\n— Disconnect');
state('disconnect');
const cut = await call(after.body.access_token);
check('a live access token is refused at once', cut.status === 401, cut.challenge);
const dead = await refresh(CLAUDE, after.body.refresh_token, RESOURCE);
check('and the refresh token is dead', dead.status === 400, dead.body);

console.log('\n— Password again');
const again = browser();
const r1 = request(CLAUDE);
await approve(again, await signIn(again, await again.open(r1.url)));
state('age-session', '20');
const r2 = request(CLAUDE);
const confirmPage = await again.open(r2.url);
check(
  'signed in 20 minutes ago: password asked for',
  confirmPage.pathname === '/connect/confirm-password',
  confirmPage.pathname,
);
const cheat = await again.post('/api/auth/oauth2/continue', { postLogin: true }, confirmPage);
check(
  'skipping it leads back to it',
  String(cheat.body.url).includes('/connect/confirm-password'),
  cheat.status,
);
const cheat2 = await again.post('/api/auth/oauth2/consent', { accept: true }, confirmPage);
check(
  'approving without it gives no code',
  !String(cheat2.body.url).includes('code='),
  new URL(String(cheat2.body.url), BASE).pathname,
);
const wrong = await again.post('/api/prototype-connect/confirm-password', {
  password: 'wrong-password-1',
});
check('a wrong password is refused', wrong.status === 400 || wrong.status === 422, wrong.status);
await again.post('/api/prototype-connect/confirm-password', {
  password: process.env.PROTO_PASSWORD,
});
const onward = await again.post('/api/auth/oauth2/continue', { postLogin: true }, confirmPage);
const consent2 = new URL(String(onward.body.url), BASE);
check(
  'right password: on to the connect screen, no One-time password',
  consent2.pathname === '/connect/consent',
  consent2.pathname,
);
const t2 = await exchange(CLAUDE, await approve(again, consent2), r2.verifier, RESOURCE);
check('and connected', t2.status === 200, t2.status);

console.log('\n— Two accounts of one AI app');
const other = await connect(again);
check(
  'both work',
  (await call(t2.body.access_token)).status === 200 &&
    (await call(other.access_token)).status === 200,
);
const table = state('show');
check(
  'Ping holds one consent for both',
  (
    table
      .split('Consents')[1]
      ?.split('Refresh')[0]
      ?.match(/claude\.ai/g) ?? []
  ).length === 1,
);
state('disconnect');
check(
  'Disconnect ends both',
  (await call(t2.body.access_token)).status === 401 &&
    (await call(other.access_token)).status === 401,
);

console.log('\n— 90 days');
const old = await connect(again);
state('age-consent', '89');
const day89 = await refresh(CLAUDE, old.refresh_token, RESOURCE);
check('day 89: still refreshes', day89.status === 200, day89.status);
state('age-consent', '91');
const day91 = await refresh(CLAUDE, day89.body.refresh_token, RESOURCE);
check('day 91: refused, though refreshed moments ago', day91.status === 400, day91.body);
check('and the live access token too', (await call(day89.body.access_token)).status === 401);

console.log('\n— Deactivated');
const gone = await connect(again);
state('deactivate');
check('refused on the next call', (await call(gone.access_token)).status === 401);
const goneRefresh = await refresh(CLAUDE, gone.refresh_token, RESOURCE);
console.log(
  `     (the refresh token on its own answers ${goneRefresh.status}: Ping has to delete it)`,
);
state('reactivate');
state('disconnect');

console.log('\n— Who may connect');
const code = request({
  id: 'https://claude.ai/oauth/claude-code-client-metadata',
  redirect: 'http://localhost/callback',
});
const refusedAt = await again.open(code.url);
check(
  'Claude Code gets no connect screen',
  !refusedAt.pathname.startsWith('/connect/'),
  refusedAt.pathname + refusedAt.search,
);

if (process.env.PROTO_GEMINI) {
  console.log('\n— A client with an ID and secret, as Gemini would have');
  const g = JSON.parse(readFileSync(process.env.PROTO_GEMINI, 'utf8'));
  const gemini: Client = { id: g.clientId, redirect: g.redirectUri, secret: g.secret };
  const run = async (inUrl: boolean) => {
    state('show');
    const r = request(gemini, inUrl ? { resource: RESOURCE } : {});
    const t = await exchange(gemini, await approve(again, await again.open(r.url)), r.verifier);
    const called = await call(t.body.access_token);
    const fresh = await refresh(gemini, t.body.refresh_token);
    return {
      token: t.status,
      call: called.status,
      refresh: fresh.status,
      callAfter: (await call(fresh.body.access_token)).status,
    };
  };
  const without = await run(false);
  check(
    'never sends resource: token issued, but the call is refused',
    without.token === 200 && without.call === 401,
    without,
  );
  const withIt = await run(true);
  check(
    'resource only in the authorize address: works, refresh too',
    withIt.call === 200 && withIt.callAfter === 200,
    withIt,
  );
  const bad = await token(
    { ...gemini, secret: 'nope' },
    { grant_type: 'refresh_token', refresh_token: 'x' },
  );
  check('a wrong secret is refused', bad.body.error === 'invalid_client', bad.status);
}
state('disconnect');
console.log(failures ? `\n${failures} failed` : '\nAll as expected');
