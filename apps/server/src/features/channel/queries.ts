// The Channel feature's queries. Each takes the request's ActorTx from withActorTx, so
// row-level security applies to every one and the actor always matches app.staff_id: a
// Private channel the actor isn't in, with no Thread shared with them, reads as missing.
import type {
  BrowseChannel,
  BrowseList,
  ChannelMemberView,
  ChannelView,
  MemberCandidate,
  ResolvePolicy,
  SidebarChannel,
} from '@ping/shared';
import { and, asc, desc, eq, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { ActorTx } from '../../auth/actor';
import { schema } from '../../db';
import type { AuditEventKind } from '../../db/schema';
import { type ChannelAdminTarget, channelActions } from '../../permissions/channel';

const { auditEvent, channel, channelMember, staffMember, threadShare, user } = schema;

/** A Channel's active members: "member" means an active member, so Deactivated ones don't count. */
const memberCount = sql<number>`(
  select count(*)::int from ${channelMember}
    join ${staffMember} on ${staffMember.id} = ${channelMember.staffId}
   where ${channelMember.channelId} = ${channel.id} and ${staffMember.deactivatedAt} is null)`;

/** A Channel as the actor sees it, or undefined when it's missing or hidden. */
export async function findChannel(
  { tx, actor }: ActorTx,
  channelId: string,
): Promise<ChannelView | undefined> {
  const rows = await tx
    .select({
      id: channel.id,
      name: channel.name,
      description: channel.description,
      visibility: channel.visibility,
      // False for a Private channel: the channel_communal_is_public check keeps it so.
      isSparkChannel: channel.isCommunal,
      resolvePolicy: channel.resolvePolicy,
      memberCount,
      isChannelAdmin: channelMember.isChannelAdmin,
      isArchived: sql<boolean>`${channel.archivedAt} is not null`,
    })
    .from(channel)
    .leftJoin(
      channelMember,
      and(eq(channelMember.channelId, channel.id), eq(channelMember.staffId, actor.staffId)),
    )
    .where(eq(channel.id, channelId));
  const row = rows[0];
  if (!row) return undefined;
  const { isChannelAdmin, ...rest } = row;
  // The left join finds the actor's own channel_member row, or nothing.
  const access = {
    ...rest,
    isMember: isChannelAdmin !== null,
    isChannelAdmin: isChannelAdmin ?? false,
  };
  // Every answer carries the Channel bar's controls, decided by the permissions module.
  // A route that opened it as the Admin view says so itself.
  return { ...access, isAdminView: false, can: channelActions(actor, access) };
}

/** Whether any of the Channel's Threads is shared with the actor, for seeing a Private one. */
export async function hasSharedThread({ tx, actor }: ActorTx, channelId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: threadShare.threadId })
    .from(threadShare)
    .where(and(eq(threadShare.channelId, channelId), eq(threadShare.staffId, actor.staffId)))
    .limit(1);
  return row !== undefined;
}

/**
 * Everyone who can open a Private channel: its members, company Admins, who can view it, and,
 * unless it's Archived, the people its Threads are shared with. Each is sent word that it was
 * deleted, because nobody can look it up afterwards. Read it before deleting.
 */
export async function listPrivateChannelAudience(
  { tx }: ActorTx,
  channelId: string,
): Promise<string[]> {
  const rows = await tx
    .select({ staffId: staffMember.id })
    .from(staffMember)
    .where(
      and(
        isNull(staffMember.deactivatedAt),
        sql`(${staffMember.role} = 'admin'
          or exists (select 1 from ${channelMember}
                      where ${channelMember.channelId} = ${channelId}
                        and ${channelMember.staffId} = ${staffMember.id})
          or exists (select 1 from ${threadShare}
                      where ${threadShare.channelId} = ${channelId}
                        and ${threadShare.staffId} = ${staffMember.id}
                        and not exists (select 1 from ${channel}
                                         where ${channel.id} = ${channelId}
                                           and ${channel.archivedAt} is not null)))`,
      ),
    );
  return rows.map(({ staffId }) => staffId);
}

/**
 * The sidebar: the Channels the actor is a member of, by name, except Archived ones.
 * Filtered on their own channel_member rows: row-level security alone would also return
 * every Public channel. An Archived channel keeps its Section placement, so unarchiving
 * puts it back where it was.
 */
export function listMemberChannels({ tx, actor }: ActorTx): Promise<SidebarChannel[]> {
  return tx
    .select({
      id: channel.id,
      name: channel.name,
      visibility: channel.visibility,
    })
    .from(channel)
    .innerJoin(channelMember, eq(channelMember.channelId, channel.id))
    .where(and(eq(channelMember.staffId, actor.staffId), isNull(channel.archivedAt)))
    .orderBy(asc(channel.name), asc(channel.id));
}

/**
 * Which Channels each of Browse channels' lists holds, for a query that left-joins the actor's
 * own channel_member row. Row-level security alone isn't enough: it returns the actor's Private
 * channels too, which would pass for other Public ones. The Archived list asks for membership
 * itself: row-level security hides an Archived Private channel from everyone else, but
 * being able to see a Channel doesn't put it in a list (ADR 0015). Every Private channel, for
 * company Admins, is a route of its own. With no list, every open
 * Public channel, which is what Browse channels asks for. The other open lists are for tabs
 * opened before it did.
 */
function onBrowseList(list: BrowseList | undefined) {
  const isPublic = eq(channel.visibility, 'public');
  const isOpen = isNull(channel.archivedAt);
  switch (list) {
    case undefined:
      return and(isPublic, isOpen);
    case 'spark':
      return and(isPublic, isOpen, eq(channel.isCommunal, true));
    case 'public':
      return and(isPublic, isOpen, eq(channel.isCommunal, false));
    case 'archived':
      return and(isNotNull(channel.archivedAt), or(isPublic, isNotNull(channelMember.staffId)));
  }
}

/** One of Browse channels' lists, by name, and whether the actor is in each Channel. */
export async function listBrowseChannels(
  { tx, actor }: ActorTx,
  list: BrowseList | undefined,
): Promise<BrowseChannel[]> {
  const rows = await tx
    .select({
      id: channel.id,
      name: channel.name,
      description: channel.description,
      visibility: channel.visibility,
      isSparkChannel: channel.isCommunal,
      memberCount,
      actorRow: channelMember.staffId,
    })
    .from(channel)
    .leftJoin(
      channelMember,
      and(eq(channelMember.channelId, channel.id), eq(channelMember.staffId, actor.staffId)),
    )
    .where(onBrowseList(list))
    .orderBy(asc(channel.name), asc(channel.id));
  return rows.map(({ actorRow, ...rest }) => ({ ...rest, isMember: actorRow !== null }));
}

/**
 * Adds the actor to a Channel as a plain member. joined_at is left to its default, the
 * transaction's time, which row-level security insists on. Someone already in it is left
 * as they were, joined_at included: it decides who is auto-promoted on a Deactivation.
 */
export async function joinChannel({ tx, actor }: ActorTx, channelId: string): Promise<void> {
  await tx
    .insert(channelMember)
    .values({ channelId, staffId: actor.staffId })
    .onConflictDoNothing();
}

/** Who else is in the Channel: its other active members and active Channel admins. */
export async function countOthersInChannel(
  { tx, actor }: ActorTx,
  channelId: string,
): Promise<{ otherActiveMembers: number; otherActiveChannelAdmins: number }> {
  const rows = await tx
    .select({
      otherActiveMembers: sql<number>`count(*)::int`,
      otherActiveChannelAdmins: sql<number>`(count(*) filter (where ${channelMember.isChannelAdmin}))::int`,
    })
    .from(channelMember)
    .innerJoin(staffMember, eq(staffMember.id, channelMember.staffId))
    .where(
      and(
        eq(channelMember.channelId, channelId),
        ne(channelMember.staffId, actor.staffId),
        isNull(staffMember.deactivatedAt),
      ),
    );
  return rows[0] ?? { otherActiveMembers: 0, otherActiveChannelAdmins: 0 };
}

/** Deletes the actor's own membership. */
export async function leaveChannel({ tx, actor }: ActorTx, channelId: string): Promise<void> {
  await tx
    .delete(channelMember)
    .where(and(eq(channelMember.channelId, channelId), eq(channelMember.staffId, actor.staffId)));
}

// Members and Channel admins (#37).

/**
 * A Channel's members for its Members tab: Channel admins first, then by name. Deactivated
 * members stay listed, flagged, so the tab can grey them. The caller has checked the actor
 * can read the Channel; row-level security would hide a Private one anyway.
 */
export async function listChannelMembers(
  { tx }: ActorTx,
  channelId: string,
): Promise<ChannelMemberView[]> {
  return tx
    .select({
      staffId: channelMember.staffId,
      name: user.name,
      isChannelAdmin: channelMember.isChannelAdmin,
      isDeactivated: sql<boolean>`${staffMember.deactivatedAt} is not null`,
    })
    .from(channelMember)
    .innerJoin(staffMember, eq(staffMember.id, channelMember.staffId))
    .innerJoin(user, eq(user.id, channelMember.staffId))
    .where(eq(channelMember.channelId, channelId))
    .orderBy(
      desc(channelMember.isChannelAdmin),
      sql`${staffMember.deactivatedAt} is not null`,
      asc(user.name),
      asc(channelMember.staffId),
    );
}

/**
 * Who the add-members picker offers, by name: active Staff members (not Invited, not
 * Deactivated) who aren't in the Channel.
 */
export async function listMemberCandidates(
  { tx }: ActorTx,
  channelId: string,
): Promise<MemberCandidate[]> {
  return tx
    .select({ staffId: staffMember.id, name: user.name })
    .from(staffMember)
    .innerJoin(user, eq(user.id, staffMember.id))
    .leftJoin(
      channelMember,
      and(eq(channelMember.channelId, channelId), eq(channelMember.staffId, staffMember.id)),
    )
    .where(
      and(
        isNotNull(staffMember.joinedAt),
        isNull(staffMember.deactivatedAt),
        isNull(channelMember.staffId),
      ),
    )
    .orderBy(asc(user.name), asc(staffMember.id));
}

/**
 * Someone a membership change is about: whether they're an active Staff member (an unknown
 * ID isn't), and their place in the Channel. `otherActiveChannelAdmins` counts the
 * Channel's active Channel admins apart from them.
 */
export async function findMemberTarget(
  { tx }: ActorTx,
  channelId: string,
  staffId: string,
): Promise<ChannelAdminTarget> {
  const [person] = await tx
    .select({
      isActiveStaff: sql<boolean>`${staffMember.joinedAt} is not null and ${staffMember.deactivatedAt} is null`,
    })
    .from(staffMember)
    .where(eq(staffMember.id, staffId));
  const [membership] = await tx
    .select({ isChannelAdmin: channelMember.isChannelAdmin })
    .from(channelMember)
    .where(and(eq(channelMember.channelId, channelId), eq(channelMember.staffId, staffId)));
  const [admins] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(channelMember)
    .innerJoin(staffMember, eq(staffMember.id, channelMember.staffId))
    .where(
      and(
        eq(channelMember.channelId, channelId),
        ne(channelMember.staffId, staffId),
        eq(channelMember.isChannelAdmin, true),
        isNull(staffMember.deactivatedAt),
      ),
    );
  return {
    staffId,
    isActiveStaff: person?.isActiveStaff ?? false,
    isMember: membership !== undefined,
    isChannelAdmin: membership?.isChannelAdmin ?? false,
    otherActiveChannelAdmins: admins?.count ?? 0,
  };
}

/**
 * Adds someone as a plain member, at the transaction's time (row-level security insists).
 * Someone already in it is left as they were. Returns whether they were added.
 */
export async function addChannelMember(
  { tx }: ActorTx,
  channelId: string,
  staffId: string,
): Promise<boolean> {
  const added = await tx
    .insert(channelMember)
    .values({ channelId, staffId })
    .onConflictDoNothing()
    .returning({ staffId: channelMember.staffId });
  return added.length > 0;
}

/** Deletes someone's membership. */
export async function removeChannelMember(
  { tx }: ActorTx,
  channelId: string,
  staffId: string,
): Promise<void> {
  await tx
    .delete(channelMember)
    .where(and(eq(channelMember.channelId, channelId), eq(channelMember.staffId, staffId)));
}

/**
 * Appoints a member as Channel admin or removes the role, as the Channel's Channel admin.
 * Returns whether it changed anything.
 */
export async function setChannelAdminRole(
  { tx }: ActorTx,
  channelId: string,
  staffId: string,
  isChannelAdmin: boolean,
): Promise<boolean> {
  const changed = await tx
    .update(channelMember)
    .set({ isChannelAdmin })
    .where(
      and(
        eq(channelMember.channelId, channelId),
        eq(channelMember.staffId, staffId),
        ne(channelMember.isChannelAdmin, isChannelAdmin),
      ),
    )
    .returning({ staffId: channelMember.staffId });
  return changed.length > 0;
}

/** Records a membership change in audit_event, as the actor. */
export async function recordMembershipChange(
  { tx, actor }: ActorTx,
  kind: Extract<AuditEventKind, `channel_${string}`>,
  channelId: string,
  targetStaffId: string,
): Promise<void> {
  await tx.insert(auditEvent).values({ actorId: actor.staffId, kind, channelId, targetStaffId });
}

// Channel settings (#42).

/**
 * Changes a Channel's name, description and "Who can resolve threads?", whichever are
 * given, as its Channel admin. Never its visibility or the Spark setting: makeChannelPrivate
 * and setSparkChannel do those.
 */
export async function updateChannelSettings(
  { tx }: ActorTx,
  channelId: string,
  settings: { name?: string; description?: string; resolvePolicy?: ResolvePolicy },
): Promise<void> {
  const { name, description, resolvePolicy } = settings;
  if (name === undefined && description === undefined && resolvePolicy === undefined) return;
  // Drizzle leaves out the ones that are undefined.
  await tx
    .update(channel)
    .set({ name, description, resolvePolicy })
    .where(eq(channel.id, channelId));
}

/** Records a Channel turning Private in audit_event, as the actor. */
export async function recordChannelMadePrivate(
  { tx, actor }: ActorTx,
  channelId: string,
): Promise<void> {
  await tx
    .insert(auditEvent)
    .values({ actorId: actor.staffId, kind: 'channel_made_private', channelId });
}

/** Records a Public channel becoming a Spark channel, or stopping, in audit_event, as the actor. */
export async function recordSparkChannelChange(
  { tx, actor }: ActorTx,
  channelId: string,
  isSparkChannel: boolean,
): Promise<void> {
  await tx.insert(auditEvent).values({
    actorId: actor.staffId,
    kind: isSparkChannel ? 'channel_made_spark' : 'channel_unmade_spark',
    channelId,
  });
}
