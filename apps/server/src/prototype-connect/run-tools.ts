// PROTOTYPE, throwaway (sparklanguages/ping#273). The four read-only tools, taken from the search
// prototype (#267, variant B) and run as whichever Staff member the token names.
import { sql } from 'drizzle-orm';
import type { ActorTx } from '../auth/actor';
import { listPings } from '../features/ping/queries';
import { searchThreads } from '../features/search/queries';
import { toSearchTerms } from '../features/search/search-terms';
import { findThreadChannel, listThreads } from '../features/thread/queries';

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
const latest = async (tx: ActorTx['tx'], threadId: string) =>
  (
    await rows(
      tx,
      sql`select u.name as by, r.created_at as at, left(r.body_text, 300) as text from thread_response r join "user" u on u.id = r.author_id
    where r.thread_id = ${threadId}::uuid and r.deleted_at is null order by r.created_at desc limit 1`,
    )
  )[0] ?? null;
export async function runTool(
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
