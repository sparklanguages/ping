// The Shared Thread feature's queries. Each takes the request's ActorTx from withActorTx, so
// row-level security applies to every one. It shows every share in the Channels the actor can
// read, so a query about the actor's own says so.
import {
  type SharedThreadPage,
  type SharedThreadSummary,
  type SharedThreadsView,
  THREAD_PAGE_SIZE,
} from '@ping/shared';
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { ActorTx } from '../../auth/actor';
import { schema } from '../../db';
import { lockPingFanOut } from '../../db/lock-ping-fan-out';
import { threadRowColumns, toThreadRow } from '../../db/thread-row';
import {
  isSharedSql,
  recordShareChange,
  type SharedWhere,
  shareCountsInChannelSql,
} from '../../db/thread-share';
import type { ThreadChannelAccess, ThreadShareState } from '../../permissions/thread';
import { cleanUpLostAccess } from '../../system-actions';

const { channel, channelMember, staffMember, thread, threadShare, user } = schema;

/** The Thread's Channel, whether the Thread is shared with the actor, and who started it. */
type ShareAccess = ThreadChannelAccess &
  ThreadShareState & { isChannelAdmin: boolean; threadAuthorId: string | null };

/**
 * The Thread and its Channel, as the permissions module needs them, when the Thread is in that
 * Channel. Undefined when either is missing or hidden. (Other features have their own;
 * features don't share code.)
 */
export async function findSharedChannel(
  { tx, actor }: ActorTx,
  channelId: string,
  threadId: string,
): Promise<ShareAccess | undefined> {
  const [row] = await tx
    .select({
      visibility: channel.visibility,
      isMember: sql<boolean>`${channelMember.staffId} is not null`,
      isChannelAdmin: sql<boolean>`coalesce(${channelMember.isChannelAdmin}, false)`,
      isArchived: sql<boolean>`${channel.archivedAt} is not null`,
      isShared: isSharedSql(actor.staffId),
      threadAuthorId: thread.authorId,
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

/** Someone to add to a Thread: whether they're active (an unknown ID isn't) and a member. */
export async function findPersonToAdd(
  { tx }: ActorTx,
  channelId: string,
  staffId: string,
): Promise<{ isActiveStaff: boolean; isMember: boolean }> {
  const [person] = await tx
    .select({
      isActiveStaff: sql<boolean>`${staffMember.joinedAt} is not null and ${staffMember.deactivatedAt} is null`,
      isMember: sql<boolean>`${channelMember.staffId} is not null`,
    })
    .from(staffMember)
    .leftJoin(
      channelMember,
      and(eq(channelMember.staffId, staffMember.id), eq(channelMember.channelId, channelId)),
    )
    .where(eq(staffMember.id, staffId));
  return person ?? { isActiveStaff: false, isMember: false };
}

/** Who shared the Thread with someone, or null when it isn't shared with them. */
export async function findSharedBy(
  { tx }: ActorTx,
  threadId: string,
  staffId: string,
): Promise<string | null> {
  const [row] = await tx
    .select({ sharedBy: threadShare.sharedBy })
    .from(threadShare)
    .where(and(eq(threadShare.threadId, threadId), eq(threadShare.staffId, staffId)));
  return row?.sharedBy ?? null;
}

/**
 * Stops the Thread being shared with someone, and returns whether it was. In a Public channel
 * any Ping they have on it stays. In a Private one they can't read it any more, so their Ping
 * and Saved row go too, and it's recorded in audit_event.
 */
export async function removeShare(
  { tx, actor }: ActorTx,
  where: SharedWhere,
  staffId: string,
): Promise<boolean> {
  const removed = await tx
    .delete(threadShare)
    .where(and(eq(threadShare.threadId, where.threadId), eq(threadShare.staffId, staffId)))
    .returning({ staffId: threadShare.staffId });
  if (removed.length === 0) return false;
  if (where.visibility === 'private') {
    // Reacting takes no lock on the Thread, so one in progress could leave a Ping behind.
    await lockPingFanOut(tx, where.threadId);
    await cleanUpLostAccess(tx, where.channelId);
  }
  await recordShareChange(tx, actor.staffId, 'thread_unshared', where, [staffId]);
  return true;
}

/**
 * The shares that count now (permissions/thread-share.ts), for a query that joins their
 * Channel: one the actor isn't in, Public or Private. Archived channels are left out, because
 * a share is hidden until the Channel is unarchived.
 */
const sharedNow = (actorId: string) =>
  and(
    eq(threadShare.staffId, actorId),
    shareCountsInChannelSql(),
    sql`not exists (
      select 1 from ${channelMember}
       where ${channelMember.channelId} = ${channel.id}
         and ${channelMember.staffId} = ${actorId}::uuid)`,
  );

/** The column each sort orders by, with its name for the cursor's subquery. */
const SORT = {
  latest_activity: { column: thread.latestActivityAt, name: sql.raw('latest_activity_at') },
  date_started: { column: thread.createdAt, name: sql.raw('created_at') },
} as const;

/** Which Threads each Status shows. */
const STATUS = {
  open: isNull(thread.resolvedAt),
  resolved: isNotNull(thread.resolvedAt),
  all: undefined,
} as const;

/**
 * A page of the Threads shared with the actor, by Status and Channel, newest first (ties by
 * ID), with every Channel they could filter by. A Channel that isn't one of those counts as
 * all of them. `after` is the last Thread of the page before.
 */
export async function listSharedThreads(
  { tx, actor }: ActorTx,
  view: Pick<SharedThreadsView, 'status' | 'sort'> & {
    channelId?: string | undefined;
    after?: string | undefined;
  },
): Promise<SharedThreadPage> {
  const channels = await tx
    .selectDistinct({ id: channel.id, name: channel.name })
    .from(threadShare)
    .innerJoin(channel, eq(channel.id, threadShare.channelId))
    .where(sharedNow(actor.staffId))
    .orderBy(asc(channel.name), asc(channel.id));
  const inChannel = channels.find(({ id }) => id === view.channelId);
  const { column, name } = SORT[view.sort];
  const beyond = view.after
    ? sql`(${column}, ${thread.id}) < (
        select t.${name}, t.id from ${thread} t where t.id = ${view.after})`
    : undefined;
  const rows = await tx
    .select({ ...threadRowColumns(actor.staffId), channelName: channel.name })
    .from(threadShare)
    .innerJoin(
      thread,
      and(eq(thread.id, threadShare.threadId), eq(thread.channelId, threadShare.channelId)),
    )
    .innerJoin(channel, eq(channel.id, thread.channelId))
    .leftJoin(staffMember, eq(staffMember.id, thread.authorId))
    .leftJoin(user, eq(user.id, thread.authorId))
    .where(
      and(
        sharedNow(actor.staffId),
        STATUS[view.status],
        inChannel ? eq(channel.id, inChannel.id) : undefined,
        beyond,
      ),
    )
    .orderBy(desc(column), desc(thread.id))
    .limit(THREAD_PAGE_SIZE + 1);
  const page = rows.slice(0, THREAD_PAGE_SIZE);
  return {
    threads: page.map(({ channelName, ...columns }) => {
      // toThreadRow writes a System thread's title. The slim row has no reactions, so
      // whether the actor may react is moot.
      const row = toThreadRow(columns, false);
      return {
        id: row.id,
        channelId: row.channelId,
        channelName,
        title: row.title,
        createdAt: row.createdAt,
        latestActivityAt: row.latestActivityAt,
        resolvedAt: row.resolvedAt,
        responseCount: row.responseCount,
        pingCount: row.pingCount,
        mentionsYou: row.mentionsYou,
      };
    }),
    nextCursor: rows.length > THREAD_PAGE_SIZE ? (page.at(-1)?.id ?? null) : null,
    channels,
  };
}

/** How many Open Threads are shared with the actor. */
export async function summariseSharedThreads({ tx, actor }: ActorTx): Promise<SharedThreadSummary> {
  const [row] = await tx
    .select({ openCount: sql<number>`count(*)::int` })
    .from(threadShare)
    .innerJoin(
      thread,
      and(eq(thread.id, threadShare.threadId), eq(thread.channelId, threadShare.channelId)),
    )
    .innerJoin(channel, eq(channel.id, thread.channelId))
    .where(and(sharedNow(actor.staffId), STATUS.open));
  return { openCount: row?.openCount ?? 0 };
}
