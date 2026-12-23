// Who a Thread is shared with (ADR 0014), for every feature that decides what someone may do
// in one or adds people to it. Features don't share code, but all may use db/, like
// thread-row.ts. Row-level security shows every share in the Channels the actor can read, so
// a query about one person says whose it wants.
import type { ChannelVisibility } from '@ping/shared';
import { and, eq, isNull, type SQL, sql } from 'drizzle-orm';
import type { Tx } from './index';
import { auditEvent, channel, channelMember, thread, threadShare } from './schema';

/**
 * Whether the row's Thread is shared with the actor, as stored. The permissions module
 * decides when that counts (permissions/thread-share.ts).
 */
export const isSharedSql = (actorId: string): SQL<boolean> => sql<boolean>`exists (
  select 1 from ${threadShare}
   where ${threadShare.threadId} = ${thread.id} and ${threadShare.staffId} = ${actorId}::uuid)`;

/**
 * Whether any Thread of the row's Channel is shared with the actor, as stored, for a query that
 * reads `channel`. permissions/channel.ts decides when that lets them see the Channel.
 */
export const hasSharedThreadSql = (actorId: string): SQL<boolean> => sql<boolean>`exists (
  select 1 from ${threadShare}
   where ${threadShare.channelId} = ${channel.id} and ${threadShare.staffId} = ${actorId}::uuid)`;

/**
 * Whether a share in the row's Channel counts, for someone who isn't a member of it: not while
 * it's Archived. For a query that reads `channel`.
 */
export const shareCountsInChannelSql = () => isNull(channel.archivedAt);

/** A Thread, with its Channel's visibility: only a Private channel's shares are recorded. */
export type SharedWhere = { channelId: string; threadId: string; visibility: ChannelVisibility };

/**
 * Shares the Thread with people, in the actor's name, and returns those it wasn't shared with
 * already. Take the Channel's membership lock, then the Thread's, first. Row-level security
 * only lets the actor add others once they can respond there, so a non-member's own share
 * goes in with a call of its own, before the call that adds anyone else.
 */
export async function addShares(
  tx: Tx,
  actorId: string,
  where: SharedWhere,
  staffIds: readonly string[],
): Promise<string[]> {
  if (staffIds.length === 0) return [];
  const { channelId, threadId } = where;
  const rows = await tx
    .insert(threadShare)
    .values(staffIds.map((staffId) => ({ channelId, threadId, staffId, sharedBy: actorId })))
    .onConflictDoNothing()
    .returning({ staffId: threadShare.staffId });
  const added = rows.map(({ staffId }) => staffId);
  await recordShareChange(tx, actorId, 'thread_shared', where, added);
  return added;
}

/**
 * Records people being added to a Private channel's Thread, or removed from one, in audit_event
 * (product.md › Audit log). Sharing in a Public channel isn't recorded.
 */
export async function recordShareChange(
  tx: Tx,
  actorId: string,
  kind: 'thread_shared' | 'thread_unshared',
  { channelId, threadId, visibility }: SharedWhere,
  staffIds: readonly string[],
): Promise<void> {
  if (visibility !== 'private' || staffIds.length === 0) return;
  await tx
    .insert(auditEvent)
    .values(
      staffIds.map((targetStaffId) => ({ actorId, kind, channelId, threadId, targetStaffId })),
    );
}

/**
 * Everyone a Private channel's Thread, or any of its Threads, is shared with who isn't a member:
 * the people a change can put out of reach. Losing the share or the Thread, or the Channel being
 * Archived, hides its events from them, so each needs telling by name. Read it while the actor
 * and the rows can still be seen.
 */
export async function listOutsideShares(
  tx: Tx,
  where: { channelId: string; threadId?: string },
): Promise<string[]> {
  const rows = await tx
    .selectDistinct({ staffId: threadShare.staffId })
    .from(threadShare)
    .innerJoin(channel, eq(channel.id, threadShare.channelId))
    .leftJoin(
      channelMember,
      and(
        eq(channelMember.channelId, threadShare.channelId),
        eq(channelMember.staffId, threadShare.staffId),
      ),
    )
    .where(
      and(
        eq(threadShare.channelId, where.channelId),
        eq(channel.visibility, 'private'),
        where.threadId ? eq(threadShare.threadId, where.threadId) : undefined,
        isNull(channelMember.staffId),
      ),
    );
  return rows.map(({ staffId }) => staffId);
}
