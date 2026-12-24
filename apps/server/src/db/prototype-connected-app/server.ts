// PROTOTYPE, throwaway (sparklanguages/ping#267). A read-only MCP server over stdio, acting as
// the seeded Staff member Pablo, on top of Ping's real queries and row-level security.
// Every call is appended to $PROTO_LOG so we can see how the AI app searched.
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { sql } from 'drizzle-orm';
import { type ActorTx, findActor } from '../../auth/actor';
import { listPings } from '../../features/ping/queries';
import { searchThreads } from '../../features/search/queries';
import { toSearchTerms } from '../../features/search/search-terms';
import { findThreadChannel, listThreads } from '../../features/thread/queries';
import { createDatabase } from '../index';

const ME = '00000000-0000-4000-8000-000000000004';
const database = createDatabase(
  'postgres://ping_app:ping_app@localhost:6432/ping_proto_connected_app',
);

type Args = Record<string, string | undefined>;
const rows = async (tx: ActorTx['tx'], q: ReturnType<typeof sql>) =>
  (await tx.execute(q)).rows as Record<string, unknown>[];

/** A Channel or person by name, so the AI app never handles IDs it would first have to look up. */
async function byName(tx: ActorTx['tx'], kind: 'channel' | 'person', name: string) {
  const like = `%${name}%`;
  const found = await rows(
    tx,
    kind === 'channel'
      ? sql`select id, name from channel where name ilike ${like}`
      : sql`select u.id, u.name from "user" u join staff_member s on s.id = u.id where u.name ilike ${like}`,
  );
  if (found.length === 1 && found[0]) return String(found[0].id);
  const all = await rows(
    tx,
    kind === 'channel'
      ? sql`select name from channel order by name`
      : sql`select name from "user" order by name`,
  );
  throw new Error(
    `${found.length ? 'More than one' : 'No'} ${kind} matches "${name}". Choose from: ${(found.length ? found : all).map((r) => r.name).join(', ')}`,
  );
}

const str = (description: string, values?: string[]) => ({
  type: 'string',
  description,
  ...(values ? { enum: values } : {}),
});
const readOnly = { readOnlyHint: true };
const TOOLS = [
  {
    name: 'search_threads',
    annotations: readOnly,
    description:
      'Search the Threads and Thread Responses this person can read. Keyword search: every word must appear in the same post, so use one or two words. It knows no synonyms or other languages, so search again with other wordings (staff write in English and Spanish). Never put a person’s name in q; use from.',
    inputSchema: {
      type: 'object',
      required: ['q'],
      properties: {
        q: str('One or two keywords'),
        from: str('Only posts written by this person'),
        channel: str('Only this Channel'),
        status: str('Default all', ['open', 'resolved', 'all']),
      },
    },
  },
  {
    name: 'list_threads',
    annotations: readOnly,
    description: 'List a Channel’s Threads, latest activity first, 50 at a time.',
    inputSchema: {
      type: 'object',
      required: ['channel'],
      properties: {
        channel: str('Channel name'),
        status: str('Default open', ['open', 'resolved', 'all']),
        after: str('nextCursor from the page before'),
      },
    },
  },
  {
    name: 'read_thread',
    annotations: readOnly,
    description:
      'Read one Thread in full, with every Thread Response. An open Thread may already be finished or put off, so read it before calling it outstanding.',
    inputSchema: {
      type: 'object',
      required: ['threadId'],
      properties: { threadId: str('Thread ID') },
    },
  },
  {
    name: 'list_pings',
    annotations: readOnly,
    description:
      'List this person’s unread Pings: Threads with something new for them. Reading them here does not mark them read.',
    inputSchema: { type: 'object', properties: {} },
  },
];

/** Variant B: one call takes every wording; the lists carry the latest Thread Response. */
const B = process.env.PROTO_VARIANT === 'b';
const TOOLS_B = TOOLS.map((t) =>
  t.name === 'search_threads'
    ? {
        ...t,
        description:
          'Search the Threads and Thread Responses this person can read. Exact keyword search with no synonyms or translation, so pass every wording staff might have used, in English and Spanish: abbreviations, full terms, everyday words. Each wording is one or two words and is searched separately; results are merged, newest first. Never put a person’s name in a wording; use from.',
        inputSchema: {
          type: 'object',
          required: ['wordings'],
          properties: {
            ...t.inputSchema.properties,
            q: undefined,
            wordings: {
              type: 'array',
              items: { type: 'string' },
              minItems: 1,
              maxItems: 8,
              description: 'For example ["wifi", "wi-fi", "internet", "red"]',
            },
          },
        },
      }
    : t,
);
const latest = async (tx: ActorTx['tx'], threadId: string) =>
  (
    await rows(
      tx,
      sql`select u.name as by, r.created_at as at, left(r.body_text, 300) as text from thread_response r join "user" u on u.id = r.author_id
    where r.thread_id = ${threadId}::uuid and r.deleted_at is null order by r.created_at desc limit 1`,
    )
  )[0] ?? null;
async function runB(
  ctx: ActorTx,
  name: string,
  { wordings, ...a }: Args & { wordings?: string[] | undefined },
) {
  if (name === 'search_threads') {
    const found = new Map<string, { latestActivityAt: string; matched: string[] }>();
    for (const q of wordings ?? []) {
      const page = (await RUN.search_threads?.(ctx, { ...a, q })) as {
        threads: { threadId: string; latestActivityAt: string }[];
      };
      for (const t of page.threads)
        found.set(t.threadId, { ...t, matched: [...(found.get(t.threadId)?.matched ?? []), q] });
    }
    return {
      threads: [...found.values()].sort((x, y) =>
        y.latestActivityAt.localeCompare(x.latestActivityAt),
      ),
    };
  }
  const out = (await RUN[name]?.(ctx, a)) as { threads?: { threadId: string }[] };
  if (!out.threads) return out;
  const threads = [];
  for (const t of out.threads)
    threads.push({ ...t, latestResponse: await latest(ctx.tx, t.threadId) });
  return { ...out, threads };
}

const RUN: Record<string, (ctx: ActorTx, a: Args) => Promise<unknown>> = {
  async search_threads(ctx, a) {
    const query = toSearchTerms(a.q ?? '');
    if (!query) return { threads: [] };
    const page = await searchThreads(ctx, {
      query,
      status: (a.status ?? 'all') as 'all',
      scope: 'my_channels_and_public',
      sort: 'best_match',
      limit: 20,
      from: a.from ? await byName(ctx.tx, 'person', a.from) : undefined,
      in: a.channel ? await byName(ctx.tx, 'channel', a.channel) : undefined,
    } as Parameters<typeof searchThreads>[1]);
    return {
      more: page.nextCursor !== null,
      threads: page.threads.map((t) => ({
        threadId: t.id,
        title: t.title,
        channel: t.channelName,
        startedBy: t.author?.name,
        open: !t.resolvedAt,
        latestActivityAt: t.latestActivityAt,
        match: {
          by: t.response?.author.name ?? t.author?.name,
          at: t.response?.createdAt ?? t.createdAt,
          text: JSON.stringify(t.snippet),
        },
      })),
    };
  },
  async list_threads(ctx, a) {
    const channelId = await byName(ctx.tx, 'channel', a.channel ?? '');
    const access = await findThreadChannel(ctx, channelId);
    if (!access) throw new Error('Not found');
    const page = await listThreads(ctx, access, channelId, {
      status: a.status ?? 'open',
      sort: 'latest_activity',
      direction: 'desc',
      pings: 'all',
      after: a.after,
    } as Parameters<typeof listThreads>[3]);
    return {
      nextCursor: page.nextCursor,
      threads: page.threads.map((t) => ({
        threadId: t.id,
        title: t.title,
        startedBy: t.author?.name,
        preview: t.preview,
        responses: t.responseCount,
        open: !t.resolvedAt,
        latestActivityAt: t.latestActivityAt,
      })),
    };
  },
  async read_thread(ctx, a) {
    const [t] = await rows(
      ctx.tx,
      sql`select t.title, c.name as channel, u.name as "startedBy", t.created_at as "at", t.resolved_at as "resolvedAt", t.body_text as text
      from thread t join channel c on c.id = t.channel_id left join "user" u on u.id = t.author_id where t.id = ${a.threadId}::uuid`,
    );
    if (!t) throw new Error('Not found');
    return {
      ...t,
      responses: await rows(
        ctx.tx,
        sql`select u.name as by, r.created_at as at, r.body_text as text from thread_response r join "user" u on u.id = r.author_id
      where r.thread_id = ${a.threadId}::uuid and r.deleted_at is null order by r.created_at`,
      ),
    };
  },
  async list_pings(ctx) {
    const page = await listPings(ctx, undefined);
    return {
      threads: page.threads.map((t) => ({
        threadId: t.id,
        title: t.title,
        channel: t.channelName,
        startedBy: t.author?.name,
        new: t.pingCount,
        preview: t.preview,
        pingedAt: t.pingLastAt,
      })),
    };
  },
};

async function call(name: string, args: Args) {
  try {
    const out = await database.withStaffTx(ME, async (tx) => {
      const actor = await findActor(tx, ME);
      const run = RUN[name];
      if (!actor || !run) throw new Error('Unknown tool');
      return B ? runB({ tx, actor }, name, args) : run({ tx, actor }, args);
    });
    const text = JSON.stringify(out);
    if (process.env.PROTO_LOG)
      appendFileSync(
        process.env.PROTO_LOG,
        `${name} ${JSON.stringify(args)} -> ${(out as { threads?: unknown[] }).threads?.length ?? 1} (${text.length} chars)\n`,
      );
    return { content: [{ type: 'text', text }] };
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    if (process.env.PROTO_LOG)
      appendFileSync(process.env.PROTO_LOG, `${name} ${JSON.stringify(args)} -> ERROR ${text}\n`);
    return { isError: true, content: [{ type: 'text', text }] };
  }
}

for await (const line of createInterface({ input: process.stdin })) {
  const m = JSON.parse(line);
  if (m.id === undefined) continue;
  const result =
    m.method === 'initialize'
      ? {
          protocolVersion: m.params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'ping-prototype', version: '0' },
        }
      : m.method === 'tools/list'
        ? {
            tools: B
              ? TOOLS_B
              : process.env.PROTO_PLAIN
                ? TOOLS.map((t) => ({ ...t, description: t.description.split('. ')[0] }))
                : TOOLS,
          }
        : m.method === 'tools/call'
          ? await call(m.params.name, m.params.arguments ?? {})
          : {};
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: m.id, result })}\n`);
}
await database.close();
