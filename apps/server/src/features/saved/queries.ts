// The Saved feature's queries. Each takes the request's ActorTx from withActorTx, so
// row-level security applies to every one: the actor reads and writes only their own Saved
// Threads and Thread Responses, where they can still read them.
import {
  type SavedCursor,
  type SavedItem,
  type SavedPage,
  type SavedSummary,
  type SavedThreadResponseRow,
  type SavedThreadRow,
  THREAD_PAGE_SIZE,
} from '@ping/shared';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { ActorTx } from '../../auth/actor';
import { schema } from '../../db';
import { acknowledgeOwnPing } from '../../db/post-thread-response';
import {
  threadPreviewSql,
  threadResponsePreviewSql,
  threadRowColumns,
  toThreadRow,
} from '../../db/thread-row';
import { isSharedSql } from '../../db/thread-share';
import { canReact } from '../../permissions/reaction';
import type { ThreadChannelAccess, ThreadShareState } from '../../permissions/thread';

const {
  channel,
  channelMember,
  savedThread,
  savedThreadResponse,
  staffMember,
  thread,
  threadResponse,
  user,
} = schema;

/**
 * The Thread's Channel, and whether the Thread is shared with the actor, when the Thread is in that
 * Channel. Undefined when either is missing or hidden. (Other features have their own;
 * features don't share code.)
 */
export async function findSavedChannel(
  { tx, actor }: ActorTx,
  channelId: string,
  threadId: string,
): Promise<(ThreadChannelAccess & ThreadShareState) | undefined> {
  const [row] = await tx
    .select({
      visibility: channel.visibility,
      isMember: sql<boolean>`${channelMember.staffId} is not null`,
      isArchived: sql<boolean>`${channel.archivedAt} is not null`,
      isShared: isSharedSql(actor.staffId),
    })
    .from(thread)
    .innerJoin(channel, eq(channel.id, thread.channelId))
    .leftJoin(
      channelMember,
      and(eq(channelMember.channelId, channel.id), eq(channelMember.staffId, actor.staffId)),
    )
    .where(and(eq(thread.id, threadId), eq(thread.channelId, channelId)));
  return row;
}

/**
 * Saves a Thread for the actor, which Acknowledges their Ping on it. Saving one already
 * Saved keeps its place in the list and still Acknowledges.
 */
export async function saveThread(
  { tx, actor }: ActorTx,
  channelId: string,
  threadId: string,
): Promise<void> {
  await tx
    .insert(savedThread)
    .values({ staffId: actor.staffId, channelId, threadId })
    .onConflictDoNothing();
  await acknowledgeOwnPing(tx, actor.staffId, threadId);
}

/** Removes a Thread from the actor's Saved list. Any Ping on it stays. */
export async function removeSavedThread({ tx, actor }: ActorTx, threadId: string): Promise<void> {
  await tx
    .delete(savedThread)
    .where(and(eq(savedThread.threadId, threadId), eq(savedThread.staffId, actor.staffId)));
}

/** Whether the Thread Response is in the Thread and not deleted, so it can be Saved. */
export async function isLiveResponse(
  { tx }: ActorTx,
  threadId: string,
  threadResponseId: string,
): Promise<boolean> {
  const [row] = await tx
    .select({ id: threadResponse.id })
    .from(threadResponse)
    .where(
      and(
        eq(threadResponse.id, threadResponseId),
        eq(threadResponse.threadId, threadId),
        isNull(threadResponse.deletedAt),
      ),
    );
  return row !== undefined;
}

/**
 * Saves a Thread Response for the actor, which Acknowledges their Ping on its Thread. Saving
 * one already Saved keeps its place in the list and still Acknowledges.
 */
export async function saveThreadResponse(
  { tx, actor }: ActorTx,
  where: { channelId: string; threadId: string; threadResponseId: string },
): Promise<void> {
  const { channelId, threadId, threadResponseId } = where;
  await tx
    .insert(savedThreadResponse)
    .values({ staffId: actor.staffId, channelId, threadResponseId })
    .onConflictDoNothing();
  await acknowledgeOwnPing(tx, actor.staffId, threadId);
}

/** Removes a Thread Response from the actor's Saved list. Any Ping on its Thread stays. */
export async function removeSavedThreadResponse(
  { tx, actor }: ActorTx,
  threadResponseId: string,
): Promise<void> {
  await tx
    .delete(savedThreadResponse)
    .where(
      and(
        eq(savedThreadResponse.threadResponseId, threadResponseId),
        eq(savedThreadResponse.staffId, actor.staffId),
      ),
    );
}

/**
 * Everything the actor has Saved that they can still read: Threads, and Thread Responses that
 * aren't deleted. The list and the count both read this, so they always match. `id` is the
 * Thread's, or the Thread Response's when `is_response`.
 */
const ownSavedSql = (actorId: string) => sql`(
  select s.saved_at, t.id, t.id as thread_id, false as is_response
    from ${savedThread} s
    join ${thread} t on t.id = s.thread_id and t.channel_id = s.channel_id
   where s.staff_id = ${actorId}::uuid
  union all
  select s.saved_at, r.id, r.thread_id, true
    from ${savedThreadResponse} s
    join ${threadResponse} r on r.id = s.thread_response_id and r.channel_id = s.channel_id
   where s.staff_id = ${actorId}::uuid and r.deleted_at is null)`;

/**
 * A page of the actor's Saved list, Threads and Thread Responses together, by when each was
 * saved, newest first (ties by ID). `after` is where the page before ended.
 */
export async function listSaved(ctx: ActorTx, after: SavedCursor | undefined): Promise<SavedPage> {
  const { rows } = await ctx.tx.execute<{
    id: string;
    threadId: string;
    isResponse: boolean;
    savedAtMicros: string;
  }>(sql`
    with saved as ${ownSavedSql(ctx.actor.staffId)}
    select id, thread_id as "threadId", is_response as "isResponse",
           -- Read as text, so it loses no precision on its way into the cursor.
           (extract(epoch from saved_at) * 1000000)::bigint::text as "savedAtMicros"
      from saved
     ${after ? sql`where (saved_at, id) < ${placeSql(after)}` : sql``}
     order by saved_at desc, id desc
     limit ${THREAD_PAGE_SIZE + 1}`);
  const page = rows.slice(0, THREAD_PAGE_SIZE);
  const last = rows.length > THREAD_PAGE_SIZE ? page.at(-1) : undefined;
  const threads = await findThreadRows(ctx, [...new Set(page.map((row) => row.threadId))]);
  const responses = await findResponseRows(
    ctx,
    page.filter((row) => row.isResponse).map((row) => row.id),
  );
  const items = page.flatMap((row): SavedItem[] => {
    const inThread = threads.get(row.threadId);
    // Deleted since the page was read, a moment ago.
    if (!inThread) return [];
    if (!row.isResponse) return [{ kind: 'thread', thread: inThread }];
    const response = responses.get(row.id);
    if (!response) return [];
    const { id, channelId, channelName, number, title, resolvedAt } = inThread;
    return [
      {
        kind: 'thread_response',
        response: {
          ...response,
          thread: { id, channelId, channelName, number, title, resolvedAt },
        },
      },
    ];
  });
  return {
    items,
    threads: items.flatMap((item) => (item.kind === 'thread' ? [item.thread] : [])),
    nextCursor: last ? `${last.id}_${last.savedAtMicros}` : null,
  };
}

/**
 * The place a cursor names, as a row to compare with. Without a time, it's read from the item
 * itself, if it's still Saved.
 */
const placeSql = ({ id, savedAtMicros }: SavedCursor) =>
  savedAtMicros
    ? sql`('epoch'::timestamptz + ${savedAtMicros}::bigint * interval '1 microsecond', ${id}::uuid)`
    : sql`(select saved_at, id from saved where id = ${id}::uuid)`;

/** Thread rows by ID, as a Channel's feed shows them, with the Channel's name. */
async function findThreadRows(
  { tx, actor }: ActorTx,
  ids: string[],
): Promise<Map<string, SavedThreadRow>> {
  const rows = await tx
    .select({
      ...threadRowColumns(actor.staffId),
      preview: threadPreviewSql,
      channelName: channel.name,
      visibility: channel.visibility,
      isMember: sql<boolean>`${channelMember.staffId} is not null`,
      isArchived: sql<boolean>`${channel.archivedAt} is not null`,
    })
    .from(thread)
    .innerJoin(channel, eq(channel.id, thread.channelId))
    .leftJoin(
      channelMember,
      and(eq(channelMember.channelId, channel.id), eq(channelMember.staffId, actor.staffId)),
    )
    .leftJoin(staffMember, eq(staffMember.id, thread.authorId))
    .leftJoin(user, eq(user.id, thread.authorId))
    .where(inArray(thread.id, ids));
  return new Map(
    rows.map(({ preview, channelName, visibility, isMember, isArchived, ...row }) => [
      row.id,
      {
        ...toThreadRow(row, canReact(actor, { visibility, isMember, isArchived }, row).allow),
        preview,
        channelName,
      },
    ]),
  );
}

/** Thread Responses by ID, with their author and the start of their text. */
async function findResponseRows(
  { tx }: ActorTx,
  ids: string[],
): Promise<Map<string, Omit<SavedThreadResponseRow, 'thread'>>> {
  const rows = await tx
    .select({
      id: threadResponse.id,
      createdAt: threadResponse.createdAt,
      preview: threadResponsePreviewSql,
      authorId: threadResponse.authorId,
      authorName: user.name,
      authorDeactivated: sql<boolean>`${staffMember.deactivatedAt} is not null`,
    })
    .from(threadResponse)
    .innerJoin(staffMember, eq(staffMember.id, threadResponse.authorId))
    .innerJoin(user, eq(user.id, threadResponse.authorId))
    .where(and(inArray(threadResponse.id, ids), isNull(threadResponse.deletedAt)));
  return new Map(
    rows.map((row) => [
      row.id,
      {
        id: row.id,
        author: {
          staffId: row.authorId,
          name: row.authorName,
          isDeactivated: row.authorDeactivated,
        },
        createdAt: row.createdAt.toISOString(),
        preview: row.preview,
      },
    ]),
  );
}

/** How many Threads and Thread Responses the actor has Saved: as many as the list shows. */
export async function summariseSaved({ tx, actor }: ActorTx): Promise<SavedSummary> {
  const { rows } = await tx.execute<SavedSummary>(
    sql`select count(*)::int as count from ${ownSavedSql(actor.staffId)} saved`,
  );
  return { count: rows[0]?.count ?? 0 };
}
