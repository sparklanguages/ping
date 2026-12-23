// The Mention feature's queries: the @ picker's list. Each takes the request's ActorTx from
// withActorTx, so row-level security applies: a Private channel the actor isn't in, with no
// Thread shared with them, reads as missing. (Saving Mentions with a post lives in db/mention.ts, which the Thread and
// Thread Response features share.)
import type { MentionCandidate } from '@ping/shared';
import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { ActorTx } from '../../auth/actor';
import { schema } from '../../db';
import { hasSharedThreadSql } from '../../db/thread-share';
import type { SeeChannelAccess } from '../../permissions/channel';

const { channel, channelMember, staffMember, user } = schema;

/** The Channel as the permissions module needs it, or undefined when missing or hidden. */
export async function findMentionChannel(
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
 * Every active Staff member, by name, and whether they're in the Channel. In a Private channel
 * too: someone outside it can be added to the Thread as they're Mentioned. Invited and
 * Deactivated people never appear.
 */
export async function listMentionCandidates(
  { tx }: ActorTx,
  channelId: string,
): Promise<MentionCandidate[]> {
  return tx
    .select({
      staffId: staffMember.id,
      name: user.name,
      isMember: sql<boolean>`${channelMember.staffId} is not null`,
    })
    .from(staffMember)
    .innerJoin(user, eq(user.id, staffMember.id))
    .leftJoin(
      channelMember,
      and(eq(channelMember.staffId, staffMember.id), eq(channelMember.channelId, channelId)),
    )
    .where(and(isNotNull(staffMember.joinedAt), isNull(staffMember.deactivatedAt)))
    .orderBy(asc(user.name), asc(staffMember.id));
}
