// What the live-update check reads, in the receiving Staff member's own short transaction:
// row-level security applies, so a Private channel they can't see reads as missing.
import { and, eq, sql } from 'drizzle-orm';
import type { ActorTx } from '../../auth/actor';
import { schema } from '../../db';
import { hasSharedThreadSql } from '../../db/thread-share';
import type { LiveChannelAccess } from '../../permissions/live';

const { channel, channelMember, threadShare } = schema;

/**
 * The event's Channel as the permissions module needs it, and whether the Thread it names, if
 * any, is shared with the actor. Undefined when the Channel is hidden.
 */
export async function findLiveChannelAccess(
  { tx, actor }: ActorTx,
  channelId: string,
  threadId: string | undefined,
): Promise<LiveChannelAccess | undefined> {
  const [row] = await tx
    .select({
      visibility: channel.visibility,
      isMember: sql<boolean>`${channelMember.staffId} is not null`,
      isArchived: sql<boolean>`${channel.archivedAt} is not null`,
      hasSharedThread: hasSharedThreadSql(actor.staffId),
      isShared: threadId
        ? sql<boolean>`exists (
            select 1 from ${threadShare}
             where ${threadShare.threadId} = ${threadId}
               and ${threadShare.channelId} = ${channel.id}
               and ${threadShare.staffId} = ${actor.staffId}::uuid)`
        : sql<boolean>`false`,
    })
    .from(channel)
    .leftJoin(
      channelMember,
      and(eq(channelMember.channelId, channel.id), eq(channelMember.staffId, actor.staffId)),
    )
    .where(eq(channel.id, channelId));
  return row;
}
