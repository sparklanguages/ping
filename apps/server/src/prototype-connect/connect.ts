// PROTOTYPE, throwaway (sparklanguages/ping#273). Ping as the sign-in server for an AI app:
// the plugins, the connection rules from #271, the MCP route and a log of what the AI app sent.
import { appendFileSync } from 'node:fs';
import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { mcp, requireMcpAuth } from '@better-auth/mcp';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { jwt } from 'better-auth/plugins';
import { sql } from 'drizzle-orm';
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { findActor, type SessionEnv, signedIn } from '../auth/actor';
import { confirmPassword } from '../auth/confirm-password';
import type { Auth } from '../auth/index';
import type { Database } from '../db';
import { runTool } from './run-tools';

const CLAUDE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
/** Exact documents, not an origin: Claude Code's sits on claude.ai too. */
const ALLOWED_CLIENTS = [CLAUDE, 'https://chatgpt.com/oauth/client.json'];
const SCOPES = ['ping:read', 'offline_access'];
const seconds = (name: string, fallback: number) => Number(process.env[name] ?? fallback);
/** Short, so a refresh happens while we watch. */
const ACCESS_TOKEN_SECONDS = seconds('PROTO_ACCESS_TOKEN_SECONDS', 120);
const REFRESH_TOKEN_SECONDS = 30 * 86_400;
/** #271: a connection ends 90 days after it was approved, however much it's used. */
const CONNECTION_SECONDS = 90 * 86_400;
/** #271: signed in longer ago than this, the password is asked for again. */
const FRESH_SECONDS = 600;

export const mcpResource = (baseUrl: string) => `${baseUrl}/api/mcp`;

export function log(event: string, data: Record<string, unknown>) {
  const line = JSON.stringify({ at: new Date().toISOString(), event, ...data });
  console.log(`[connect] ${line}`);
  if (process.env.PROTO_LOG) appendFileSync(process.env.PROTO_LOG, `${line}\n`);
}

/** When each session last gave its password again. On the server: `isContinuation` is the client's word. */
const confirmedAt = new Map<string, number>();

export function connectPlugins(baseUrl: string) {
  return [
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      resource: mcpResource(baseUrl),
      loginPage: '/connect/sign-in',
      consentPage: '/connect/consent',
      scopes: SCOPES,
      accessTokenExpiresIn: ACCESS_TOKEN_SECONDS,
      refreshTokenExpiresIn: REFRESH_TOKEN_SECONDS,
      clientPrivileges: () => false,
      postLogin: {
        page: '/connect/confirm-password',
        shouldRedirect: ({ session }) => {
          const last = Math.max(
            new Date(session.createdAt).getTime(),
            confirmedAt.get(session.id) ?? 0,
          );
          const ask = Date.now() - last > FRESH_SECONDS * 1000;
          log('password-again?', { ask, minutesSince: Math.round((Date.now() - last) / 60_000) });
          return ask;
        },
        consentReferenceId: () => undefined,
      },
    }),
    cimd({
      fetchClientMetadataResource,
      metadataProfile: 'mcp-2026-07-28',
      isMetadataDocumentUrlAllowed: (url) => {
        const allowed = ALLOWED_CLIENTS.includes(url);
        log('client-document', { url, allowed });
        return allowed;
      },
    }),
  ];
}

/** Better Auth's "delete consent" leaves refresh tokens working, so Ping deletes all three. */
export async function disconnect(database: Database, where: { userId: string; clientId?: string }) {
  await database.authDb.transaction(async (tx) => {
    for (const table of ['oauth_access_token', 'oauth_refresh_token', 'oauth_consent'])
      await tx.execute(
        sql`delete from ${sql.identifier(table)} where user_id = ${where.userId}::uuid
          and (${where.clientId ?? null}::text is null or client_id = ${where.clientId ?? null})`,
      );
  });
}

/** Ends every connection approved more than 90 days ago. Approving again moves updated_at. */
async function endOldConnections(database: Database) {
  const { rows } = await database.authDb.execute(
    sql`select user_id, client_id from oauth_consent where updated_at < now() - make_interval(secs => ${CONNECTION_SECONDS})`,
  );
  for (const row of rows as { user_id: string; client_id: string }[]) {
    await disconnect(database, { userId: row.user_id, clientId: row.client_id });
    log('ended-after-90-days', { clientId: row.client_id });
  }
}

const tool = {
  channel: z.string().describe('Channel name'),
  status: z.enum(['open', 'resolved', 'all']).optional(),
};

function createTools(database: Database, staffId: string) {
  const server = new McpServer({ name: 'ping', title: 'Ping', version: '0.0.0-prototype' });
  const run = (name: string) => async (args: Record<string, unknown>) => {
    try {
      const out = await database.withStaffTx(staffId, async (tx) => {
        await tx.execute(sql`set transaction read only`);
        const actor = await findActor(tx, staffId);
        if (!actor) throw new Error('No longer active');
        return runTool({ tx, actor }, name, args as Record<string, string>);
      });
      const text = JSON.stringify(out);
      const threads = (out as { threads?: unknown[] }).threads?.length;
      log('tool', { name, args, threads, characters: text.length });
      return { content: [{ type: 'text' as const, text }] };
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      log('tool', { name, args, error: text });
      return { isError: true, content: [{ type: 'text' as const, text }] };
    }
  };
  const annotations = { readOnlyHint: true, openWorldHint: false };
  server.registerTool(
    'search_threads',
    {
      title: 'Search Threads',
      annotations,
      description:
        'Search the Threads and Thread Responses this person can read. Exact keyword search with no synonyms or translation, so pass every wording staff might have used, in English and Spanish: abbreviations, full terms, everyday words. Each wording is one or two words and is searched separately; results are merged, newest first. Never put a person’s name in a wording; use from.',
      inputSchema: z.object({
        wordings: z
          .array(z.string())
          .min(1)
          .max(8)
          .describe('For example ["wifi", "wi-fi", "internet", "red"]'),
        from: z.string().optional().describe('Only posts written by this person'),
        channel: tool.channel.optional(),
        status: tool.status.describe('Default all'),
      }),
    },
    run('search_threads'),
  );
  server.registerTool(
    'list_threads',
    {
      title: 'List a Channel’s Threads',
      annotations,
      description: 'List a Channel’s Threads, latest activity first, 50 at a time.',
      inputSchema: z.object({
        channel: tool.channel,
        status: tool.status.describe('Default open'),
        after: z.string().optional().describe('nextCursor from the page before'),
      }),
    },
    run('list_threads'),
  );
  server.registerTool(
    'read_thread',
    {
      title: 'Read a Thread',
      annotations,
      description:
        'Read one Thread in full, with every Thread Response. An open Thread may already be finished or put off, so read it before calling it outstanding.',
      inputSchema: z.object({ threadId: z.uuid().describe('Thread ID') }),
    },
    run('read_thread'),
  );
  server.registerTool(
    'list_pings',
    {
      title: 'List unread Pings',
      annotations,
      description:
        'List this person’s unread Pings: Threads with something new for them. Reading them here does not mark them read.',
      inputSchema: z.object({}),
    },
    run('list_pings'),
  );
  return server;
}

export function connectRoutes(options: { auth: Auth; database: Database; baseUrl: string }) {
  const { auth, database, baseUrl } = options;
  const resource = mcpResource(baseUrl);
  const refuse = () =>
    new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Connect again' },
        id: null,
      }),
      {
        status: 401,
        headers: {
          'Content-Type': 'application/json',
          'WWW-Authenticate': `Bearer error="invalid_token", error_description="This connection has ended", resource_metadata="${baseUrl}/.well-known/oauth-protected-resource/api/mcp", scope="ping:read"`,
        },
      },
    );
  const serve = requireMcpAuth(
    auth as unknown as Parameters<typeof requireMcpAuth>[0],
    async (request, claims) => {
      const staffId = String(claims.sub);
      const clientId = String(claims.azp);
      // The token alone lives on after a disconnect, so every call checks the connection.
      const { rows } = await database.authDb.execute(
        sql`select 1 from oauth_consent where user_id = ${staffId}::uuid and client_id = ${clientId}`,
      );
      const actor = await database.withStaffTx(staffId, (tx) => findActor(tx, staffId));
      if (!rows.length || !actor) {
        log('call-refused', { connected: rows.length > 0, active: Boolean(actor) });
        return refuse();
      }
      return createMcpHandler(() => createTools(database, staffId)).fetch(request);
    },
    { resource, requiredScopes: ['ping:read'], challengeScopes: ['ping:read'] },
  );

  return new Hono<SessionEnv>()
    .on(['GET', 'HEAD'], '/.well-known/*', (c) => auth.handler(c.req.raw))
    .get('/api/auth/oauth2/authorize', async (c) => {
      await endOldConnections(database);
      const url = new URL(c.req.url);
      // Always show the connect screen: with a consent already there, Better Auth skips it.
      if (process.env.PROTO_FORCE_CONSENT !== 'off') url.searchParams.set('prompt', 'consent');
      return auth.handler(new Request(url, c.req.raw));
    })
    .post('/api/auth/oauth2/token', async (c) => {
      await endOldConnections(database);
      return auth.handler(c.req.raw);
    })
    .post('/api/prototype-connect/confirm-password', signedIn(auth), async (c) => {
      const { password } = z.object({ password: z.string() }).parse(await c.req.json());
      await confirmPassword(c, { auth, database }, password);
      const session = await auth.api.getSession({ headers: c.req.raw.headers });
      if (session) confirmedAt.set(session.session.id, Date.now());
      return c.json({ ok: true });
    })
    .all('/api/mcp', async (c) => {
      await endOldConnections(database);
      return serve(c.req.raw);
    });
}

const SAFE = [
  'client_id',
  'redirect_uri',
  'scope',
  'resource',
  'prompt',
  'max_age',
  'grant_type',
  'response_type',
  'code_challenge_method',
  'token_type_hint',
  'error',
  'error_description',
];
const pick = (params: URLSearchParams) =>
  Object.fromEntries(SAFE.filter((k) => params.has(k)).map((k) => [k, params.getAll(k).join(' ')]));

async function describeRequest(c: Context) {
  const type = c.req.header('content-type') ?? '';
  if (c.req.method !== 'POST') return {};
  const text = await c.req.raw.clone().text();
  if (type.includes('form')) {
    const body = new URLSearchParams(text);
    return { body: pick(body), otherFields: [...body.keys()].filter((k) => !SAFE.includes(k)) };
  }
  if (c.req.path !== '/api/mcp') return {};
  const message = JSON.parse(text || '{}');
  return {
    rpc: message.method,
    protocol: message.params?.protocolVersion ?? c.req.header('mcp-protocol-version'),
    clientInfo: message.params?.clientInfo ?? message.params?._meta,
  };
}

/** Everything the AI app and the browser send in the flow. Never a code, token, state or password. */
export const logConnectTraffic: MiddlewareHandler = async (c, next) => {
  const { path } = c.req;
  if (!/^\/(\.well-known\/|api\/mcp|api\/auth\/|connect\/)/.test(path)) return next();
  const request = await describeRequest(c).catch(() => ({}));
  await next();
  const location = c.res.headers.get('location');
  const to = location ? new URL(location, 'http://relative') : undefined;
  const token =
    path.endsWith('/oauth2/token') && c.res.headers.get('content-type')?.includes('json')
      ? ((await c.res.clone().json()) as Record<string, unknown>)
      : undefined;
  log('http', {
    method: c.req.method,
    path,
    status: c.res.status,
    query: pick(new URL(c.req.url).searchParams),
    ...request,
    ...(to && {
      redirectsTo: to.origin + to.pathname,
      redirectError: to.searchParams.get('error'),
    }),
    ...(token && {
      issued: Object.keys(token).filter((k) => token[k] != null),
      expiresIn: token.expires_in,
      error: token.error,
      errorDescription: token.error_description,
    }),
    challenge: c.res.headers.get('www-authenticate') ?? undefined,
    agent: c.req.header('user-agent')?.slice(0, 90),
    fetchDest: c.req.header('sec-fetch-dest'),
    fetchSite: c.req.header('sec-fetch-site'),
  });
};
