// The search feature's queries (product.md › Search). Each takes the request's ActorTx from
// withActorTx, so row-level security applies to every one. A Private channel can be visible
// without belonging in the results (ADR 0015), so each query also says what it finds: Public
// channels, the Private channels the actor is in and, for Threads, those shared with them,
// Admins included. Scope only narrows that. Matching uses the generated `search` vectors and their GIN indexes,
// which leave out Mentions, so a person's name never matches; deleted Thread Responses are
// left out by hand, and deleted Threads are gone.
import type {
  ChannelSearchResult,
  SearchChannelsQuery,
  SearchPerson,
  SearchStatus,
  SearchThreadsQuery,
  ThreadAuthor,
  ThreadSearchPage,
} from '@ping/shared';
import {
  type AnyColumn,
  and,
  asc,
  desc,
  eq,
  isNotNull,
  isNull,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { ActorTx } from '../../auth/actor';
import { schema } from '../../db';
import { threadRowColumns, toThreadRow } from '../../db/thread-row';
import { hasSharedThreadSql, isSharedSql, shareCountsInChannelSql } from '../../db/thread-share';
import type { SeeChannelAccess } from '../../permissions/channel';
import type { SearchTerms } from './search-terms';
import { MATCH_START, MATCH_STOP, toSnippet } from './snippet';

const { channel, channelMember, staffMember, thread, threadResponse, user } = schema;

/** How many Channels a search answers with: Spark has far fewer that match. */
const CHANNEL_RESULTS_MAX = 50;

/**
 * ts_headline's settings: a passage around the match, marked for toSnippet. A short text
 * shows whole; the row clamps a long one to three lines.
 */
const HEADLINE_OPTIONS = `MaxWords=35, MinWords=25, ShortWord=2, StartSel=${MATCH_START}, StopSel=${MATCH_STOP}`;

/**
 * The tsquery for the typed terms: every word stemmed, and the last as a prefix, stemmed
 * or as typed ('simple' keeps stop words and doesn't stem). An empty part drops out. Joined
 * with ||, any one word is enough: for ranking only.
 */
const tsquery = ({ words, last }: SearchTerms, join: '&&' | '||' = '&&') => {
  const others = join === '&&' ? words : words.replaceAll('&', '|');
  return sql`(to_tsquery('english', ${others}) ${sql.raw(join)} (to_tsquery('english', ${last}) || to_tsquery('simple', ${last})))`;
};

/**
 * How well a search vector matches. ts_rank of the whole query rewards words close together,
 * but scores next to nothing when they all match one word ("room" and "roo") or sit far
 * apart, whatever the weights. Adding the rank of any of the words keeps a title or name
 * match counting for more.
 */
const rankSql = (vector: SQL | AnyColumn, terms: SearchTerms) => {
  const anyWord = tsquery(terms, '||');
  return sql`(ts_rank(${vector}, ${tsquery(terms)}) + ts_rank(${vector}, ${anyWord}))`;
};

/** A ts_headline of `text`, with the marker characters taken out of the text first. */
const headlineSql = (text: SQL | typeof thread.bodyText, query: SearchTerms) =>
  sql<string>`ts_headline('english', translate(${text}, ${MATCH_START + MATCH_STOP}, ''), ${tsquery(query)}, ${HEADLINE_OPTIONS})`;

/** My Channels, for a query that reads `channel`: whether the actor is a member of it. */
const isMemberSql = (actorId: string) => sql`${channel.id} in (
  select ${channelMember.channelId} from ${channelMember}
   where ${channelMember.staffId} = ${actorId}::uuid)`;

/**
 * A Thread shared with the actor counts as My Channels while the share does
 * (permissions/thread-share.ts), and not in an Archived channel, as on the Shared Threads
 * screen.
 */
const isSharedNowSql = (actorId: string) => and(isSharedSql(actorId), shareCountsInChannelSql());

const isPublic = eq(channel.visibility, 'public');

/**
 * The Channel In names, as the permissions module needs it. Undefined when it's missing or
 * hidden.
 */
export async function findSearchChannel(
  { tx, actor }: ActorTx,
  channelId: string,
): Promise<SeeChannelAccess | undefined> {
  const [row] = await tx
    .select({
      visibility: channel.visibility,
      isMember: sql<boolean>`${channelMember.staffId} is not null`,
      isArchived: sql<boolean>`${channel.archivedAt} is not null`,
      hasSharedThread: hasSharedThreadSql(actor.staffId),
    })
    .from(channel)
    .leftJoin(
      channelMember,
      and(eq(channelMember.channelId, channel.id), eq(channelMember.staffId, actor.staffId)),
    )
    .where(eq(channel.id, channelId));
  return row;
}

/**
 * Channels whose name or description match, best match or newest Latest activity first. A
 * match in the name ranks above one in the description, and ties go by Latest activity.
 */
export async function searchChannels(
  { tx, actor }: ActorTx,
  { query, scope, sort }: Omit<SearchChannelsQuery, 'q'> & { query: SearchTerms },
): Promise<ChannelSearchResult[]> {
  const q = tsquery(query);
  const latestActivityAt = sql<Date>`coalesce((
    select max(${thread.latestActivityAt}) from ${thread} where ${thread.channelId} = ${channel.id}),
    ${channel.createdAt})`;
  const rows = await tx
    .select({
      id: channel.id,
      name: channel.name,
      description: channel.description,
      visibility: channel.visibility,
      isArchived: sql<boolean>`${channel.archivedAt} is not null`,
      isMember: sql<boolean>`${channelMember.staffId} is not null`,
      latestActivityAt: latestActivityAt.mapWith(channel.createdAt),
    })
    .from(channel)
    .leftJoin(
      channelMember,
      and(eq(channelMember.channelId, channel.id), eq(channelMember.staffId, actor.staffId)),
    )
    .where(
      and(
        sql`${channel.search} @@ ${q}`,
        scope === 'my_channels'
          ? isMemberSql(actor.staffId)
          : or(isPublic, isMemberSql(actor.staffId)),
      ),
    )
    .orderBy(
      ...(sort === 'best_match' ? [desc(rankSql(channel.search, query))] : []),
      desc(latestActivityAt),
      desc(channel.id),
    )
    .limit(CHANNEL_RESULTS_MAX);
  return rows.map((row) => ({ ...row, latestActivityAt: row.latestActivityAt.toISOString() }));
}

const STATUS: Record<SearchStatus, SQL | undefined> = {
  all: undefined,
  open: isNull(thread.resolvedAt),
  resolved: isNotNull(thread.resolvedAt),
};

/** The chips and page, as the route validated them, with the typed text from toSearchTerms. */
type ThreadSearch = Omit<SearchThreadsQuery, 'q'> & { query: SearchTerms };

/** The matched Thread Response, as the query reads it. */
type ResponseHit = {
  id: string;
  createdAt: string;
  authorId: string;
  authorName: string;
  authorDeactivated: boolean;
  headline: string;
};

/**
 * A page of Threads whose title and description, or one of whose Thread Responses, match,
 * one result each. Best match orders them by rank, then Latest activity; Newest first by
 * Latest activity alone (ties by Thread ID). A Thread's rank is the best of its own text's
 * and its matching Thread Responses'. From narrows the match, and so the rank, to what that
 * person wrote. A Thread's own match is the one shown; otherwise the result carries its
 * best-matching Thread Response. `after` is where the page before ended, and `limit` the
 * page's size.
 */
export async function searchThreads(
  { tx, actor }: ActorTx,
  search: ThreadSearch,
): Promise<ThreadSearchPage> {
  const q = tsquery(search.query);
  const threadMatches = and(
    sql`${thread.search} @@ ${q}`,
    search.from ? eq(thread.authorId, search.from) : undefined,
  );
  // Correlated on the outer Thread; r and its joins are this subquery's own.
  const responseMatches = sql`r.thread_id = ${thread.id} and r.deleted_at is null
    and r.search @@ ${q} ${search.from ? sql`and r.author_id = ${search.from}::uuid` : sql``}`;
  const responseHit = sql<ResponseHit | null>`case when ${threadMatches} then null else (
    select json_build_object(
             'id', r.id,
             'createdAt', r.created_at,
             'authorId', r.author_id,
             'authorName', u.name,
             'authorDeactivated', s.deactivated_at is not null,
             'headline', ${headlineSql(sql`r.body_text`, search.query)})
      from ${threadResponse} r
      join ${user} u on u.id = r.author_id
      join ${staffMember} s on s.id = r.author_id
     where ${responseMatches}
     order by ${rankSql(sql`r.search`, search.query)} desc, r.created_at desc, r.id desc
     limit 1) end`;
  const rank = sql`greatest(
    case when ${threadMatches} then ${rankSql(thread.search, search.query)} end,
    (select max(${rankSql(sql`r.search`, search.query)}) from ${threadResponse} r where ${responseMatches}))`;
  const byBestMatch = search.sort === 'best_match';
  const position = byBestMatch
    ? [rank, thread.latestActivityAt, thread.id]
    : [thread.latestActivityAt, thread.id];
  // Best match's cursor carries its place. Otherwise the cursor Thread's position is read
  // again: that subquery's `thread` is its own, not the outer one.
  const startAfter =
    byBestMatch && search.after?.place
      ? placeSql(search.after.threadId, search.after.place)
      : sql`(select ${sql.join(position, sql`, `)} from ${thread}
              where ${thread.id} = ${search.after?.threadId})`;
  const beyond = search.after ? sql`(${sql.join(position, sql`, `)}) < ${startAfter}` : undefined;
  const inScope = or(
    isMemberSql(actor.staffId),
    isSharedNowSql(actor.staffId),
    search.scope === 'my_channels' && !search.in ? undefined : isPublic,
  );
  const rows = await tx
    .select({
      ...threadRowColumns(actor.staffId),
      channelName: channel.name,
      channelIsArchived: sql<boolean>`${channel.archivedAt} is not null`,
      response: responseHit,
      headline: headlineSql(thread.bodyText, search.query),
      // Read as text, so neither loses precision on its way into the cursor.
      rank: byBestMatch ? sql<string>`${rank}::text` : sql<null>`null`,
      latestActivityMicros: sql<string>`(extract(epoch from ${thread.latestActivityAt}) * 1000000)::bigint::text`,
    })
    .from(thread)
    .innerJoin(channel, eq(channel.id, thread.channelId))
    .leftJoin(staffMember, eq(staffMember.id, thread.authorId))
    .leftJoin(user, eq(user.id, thread.authorId))
    .where(
      and(
        sql`(${threadMatches} or exists (select 1 from ${threadResponse} r where ${responseMatches}))`,
        search.in ? eq(thread.channelId, search.in) : undefined,
        inScope,
        STATUS[search.status],
        beyond,
      ),
    )
    .orderBy(...position.map((part) => desc(part)))
    .limit(search.limit + 1);
  const page = rows.slice(0, search.limit);
  const last = rows.length > search.limit ? page.at(-1) : undefined;
  return {
    threads: page.map((found) => {
      const { channelName, channelIsArchived, response, headline, ...rest } = found;
      const { rank: _rank, latestActivityMicros: _micros, ...columns } = rest;
      // toThreadRow writes a System thread's title and folds the author as every Thread
      // list does. Reactions aren't shown on a search result, so whether the actor may react
      // is moot.
      const row = toThreadRow(columns, false);
      return {
        id: row.id,
        channelId: row.channelId,
        channelName,
        channelIsArchived,
        number: row.number,
        title: row.title,
        author: row.author,
        createdAt: row.createdAt,
        latestActivityAt: row.latestActivityAt,
        resolvedAt: row.resolvedAt,
        response: response
          ? {
              id: response.id,
              author: toAuthor(response),
              createdAt: new Date(response.createdAt).toISOString(),
            }
          : null,
        snippet: toSnippet(response ? response.headline : headline),
      };
    }),
    nextCursor: last
      ? [last.id, ...(last.rank === null ? [] : [last.rank, last.latestActivityMicros])].join('_')
      : null,
  };
}

type CursorPlace = NonNullable<NonNullable<SearchThreadsQuery['after']>['place']>;

/** The place a Best match cursor carries, as a row to compare a Thread's position with. */
const placeSql = (threadId: string, { rank, latestActivityMicros }: CursorPlace) =>
  sql`(${rank}::real,
       'epoch'::timestamptz + ${latestActivityMicros}::bigint * interval '1 microsecond',
       ${threadId}::uuid)`;

function toAuthor(hit: ResponseHit): ThreadAuthor {
  return { staffId: hit.authorId, name: hit.authorName, isDeactivated: hit.authorDeactivated };
}

/** Everyone the From chip offers: every Staff member who has joined, Deactivated included. */
export async function listSearchPeople({ tx }: ActorTx): Promise<SearchPerson[]> {
  return tx
    .select({
      staffId: staffMember.id,
      name: user.name,
      isDeactivated: sql<boolean>`${staffMember.deactivatedAt} is not null`,
    })
    .from(staffMember)
    .innerJoin(user, eq(user.id, staffMember.id))
    .where(isNotNull(staffMember.joinedAt))
    .orderBy(asc(user.name), asc(staffMember.id));
}
