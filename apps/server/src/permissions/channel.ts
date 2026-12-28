// Channels (permissions.md › Channels). "Can read a Channel" means the Channel is Public,
// or the actor is a member of it. This is the same for everyone, Admins included. Seeing a
// Channel is wider: it adds a Private channel with a Thread shared with the actor, and gives
// none of its other Threads (ADR 0015).
//
// The one exception is a company Admin's read-only view of a Private channel they aren't in
// (canViewPrivateChannel). It's a decision of its own, never part of reading or seeing, so
// nothing that asks those lets an Admin write there.
import {
  type ChannelMembers,
  type ChannelView,
  type ChannelVisibility,
  SPARK_IS_PUBLIC_MESSAGE,
  type UpdateChannelBody,
} from '@ping/shared';
import type { Actor } from './actor';
import { allow, type Decision, deny, requireAllowed } from './decision';

/** What the decisions need to know about a Channel and the actor's place in it. */
export type ChannelAccess = { visibility: ChannelVisibility; isMember: boolean };

/** Joining also needs to know whether the Channel is Archived. */
type JoinAccess = ChannelAccess & { isArchived: boolean };

/** Why someone who isn't an Admin can't make a Channel a Spark channel, or stop it being one. */
export const ONLY_ADMINS_CHOOSE_SPARK_MESSAGE =
  'Only Admins choose which Channels are Spark channels.';

/**
 * Anyone can create a Channel, and becomes its Channel admin. Only an Admin can create it as a
 * Spark channel.
 */
export function canCreateChannel(actor: Actor, input: { isSparkChannel?: boolean }): Decision {
  if (input.isSparkChannel === true && actor.role !== 'admin') {
    return deny({ kind: 'refused', message: ONLY_ADMINS_CHOOSE_SPARK_MESSAGE });
  }
  return allow();
}

/** Anyone can list the Channels they are a member of (the sidebar). */
export function canListOwnChannels(_actor: Actor): Decision {
  return allow();
}

/**
 * Public, or a member. A Private channel is hidden from everyone else. Company Admins are
 * included: they view one through canViewPrivateChannel, which gives nothing else.
 */
export function canReadChannel(_actor: Actor, channel: ChannelAccess): Decision {
  if (channel.visibility === 'public' || channel.isMember) return allow();
  return deny({ kind: 'hidden' });
}

/** What seeing a Channel needs: `hasSharedThread` is whether any of its Threads is shared with the actor, as stored. */
export type SeeChannelAccess = ChannelAccess & { isArchived: boolean; hasSharedThread: boolean };

/**
 * See a Channel's name, description and members, and find its Threads: anyone who can read it,
 * and anyone with a Thread shared with them in a Private one, while it isn't Archived. It
 * decides nothing about any one Thread: canReadThread does.
 */
export function canSeeChannel(actor: Actor, channel: SeeChannelAccess): Decision {
  const read = canReadChannel(actor, channel);
  if (read.allow || !channel.hasSharedThread || channel.isArchived) return read;
  return allow();
}

/**
 * The Admin view: a company Admin reads a Private channel they aren't in, Archived or not, with
 * everything in it. Reading is all it allows. Routes ask this only for a Channel withAdminView
 * has opened, which records it, and then compute every control as for anyone it's hidden from.
 */
export function canViewPrivateChannel(actor: Actor, channel: ChannelAccess): Decision {
  if (actor.role === 'admin' && channel.visibility === 'private' && !channel.isMember) {
    return allow();
  }
  return deny({ kind: 'hidden' });
}

/** "See Private channels": company Admins list every Private channel, with its members. */
export function canListPrivateChannels(actor: Actor): Decision {
  if (actor.role === 'admin') return allow();
  return deny({ kind: 'refused', message: 'Only Admins can see every Private channel.' });
}

/**
 * Whether the actor's role as a company Admin counts for other people's content in this
 * Channel: one they can read. A Thread shared with them in a Private channel doesn't bring it.
 */
export function isAdminInChannel(actor: Actor, channel: ChannelAccess): boolean {
  return actor.role === 'admin' && canReadChannel(actor, channel).allow;
}

/** Anyone can browse Channels. Each list holds only the ones the actor may find there. */
export function canBrowseChannels(_actor: Actor): Decision {
  return allow();
}

/**
 * Anyone can join a Public channel; joining one they're already in changes nothing. Only
 * Channel admins add people to a Private channel, and nobody joins an Archived channel.
 */
export function canJoinChannel(actor: Actor, channel: JoinAccess): Decision {
  const read = canReadChannel(actor, channel);
  if (!read.allow) return read;
  if (channel.visibility === 'private') {
    return deny({
      kind: 'refused',
      message: 'Only Public channels can be joined. A Channel admin adds people to this one.',
    });
  }
  if (channel.isArchived) {
    return deny({ kind: 'refused', message: 'This Channel is archived, so nobody can join it.' });
  }
  return allow();
}

/** Why the last active Channel admin can't leave, while other members stay. */
export const LAST_CHANNEL_ADMIN_MESSAGE =
  'You’re the last Channel admin here. Make another member Channel admin before you leave.';

/** Why the last active Channel admin can't leave when they're the only member. */
export const ONLY_MEMBER_MESSAGE =
  'You’re the only member of this Channel. Archive it instead, or add someone, make them Channel admin, then leave.';

/** The same, in an Archived channel, which is already as archived as it gets. */
export const ONLY_MEMBER_ARCHIVED_MESSAGE =
  'You’re the only member of this Channel. Add someone and make them Channel admin, then leave.';

/**
 * What leaving needs to know: the actor's place in the Channel, and who else is there.
 * "Other" counts leave out the actor and Deactivated Staff members.
 */
type LeaveAccess = ChannelAccess & {
  isArchived: boolean;
  isChannelAdmin: boolean;
  otherActiveChannelAdmins: number;
  otherActiveMembers: number;
};

/**
 * Any member can leave, except the last active Channel admin: a Channel always has one
 * (product.md › Members and Channel admins). Leaving an Archived channel is allowed.
 */
export function canLeaveChannel(actor: Actor, channel: LeaveAccess): Decision {
  const read = canReadChannel(actor, channel);
  if (!read.allow) return read;
  if (!channel.isMember) {
    return deny({
      kind: 'refused',
      message: 'You’re not a member of this Channel, so there’s nothing to leave.',
    });
  }
  if (channel.isChannelAdmin && channel.otherActiveChannelAdmins === 0) {
    return deny({
      kind: 'refused',
      message:
        channel.otherActiveMembers > 0
          ? LAST_CHANNEL_ADMIN_MESSAGE
          : channel.isArchived
            ? ONLY_MEMBER_ARCHIVED_MESSAGE
            : ONLY_MEMBER_MESSAGE,
    });
  }
  return allow();
}

// Members and Channel admins (product.md › Members and Channel admins, › What company
// Admins can do to a Channel). From "Channel members and Channel admins" (#37).

/** The actor's place in a Channel, for changing its members. */
type MembershipAccess = ChannelAccess & { isArchived: boolean; isChannelAdmin: boolean };

const ARCHIVED_MEMBERS_MESSAGE =
  'This Channel is archived, so its members can’t change. Unarchive it first.';
const NOT_A_MEMBER_MESSAGE = 'They’re not a member of this Channel.';

/** Can read it, and it isn't Archived: what every membership change needs first. */
function canChangeMembers(actor: Actor, channel: MembershipAccess): Decision {
  const read = canReadChannel(actor, channel);
  if (!read.allow) return read;
  if (channel.isArchived) return deny({ kind: 'refused', message: ARCHIVED_MEMBERS_MESSAGE });
  return allow();
}

/**
 * Any member adds people to a Public channel; only Channel admins add them to a Private
 * one. Company Admins get no exception. Also gates the add-members picker.
 */
function canAddMembers(actor: Actor, channel: MembershipAccess): Decision {
  const base = canChangeMembers(actor, channel);
  if (!base.allow) return base;
  if (channel.visibility === 'private' && !channel.isChannelAdmin) {
    return deny({
      kind: 'refused',
      message: 'Only Channel admins add people to a Private channel.',
    });
  }
  if (!channel.isMember) {
    return deny({ kind: 'refused', message: 'Join this Channel before you add people to it.' });
  }
  return allow();
}

/** Adding one person: as canAddMembers, and only active Staff members can be added. */
export function canAddChannelMember(
  actor: Actor,
  channel: MembershipAccess,
  target: { isActiveStaff: boolean },
): Decision {
  const base = canAddMembers(actor, channel);
  if (!base.allow) return base;
  if (!target.isActiveStaff) {
    return deny({
      kind: 'refused',
      message: 'Only active Staff members can be added. Invited and Deactivated people can’t.',
    });
  }
  return allow();
}

/**
 * Only Channel admins remove members, company Admins included. Removing yourself is
 * leaving, which has its own rule about the last Channel admin, so it goes through Leave.
 * The remover stays, so the Channel keeps an active Channel admin.
 */
export function canRemoveChannelMember(
  actor: Actor,
  channel: MembershipAccess,
  target: { staffId: string; isMember: boolean },
): Decision {
  const base = canRemoveMembers(actor, channel);
  if (!base.allow) return base;
  if (target.staffId === actor.staffId) {
    return deny({ kind: 'refused', message: 'To leave this Channel yourself, use Leave.' });
  }
  if (!target.isMember) return deny({ kind: 'refused', message: NOT_A_MEMBER_MESSAGE });
  return allow();
}

/** Only Channel admins remove members, company Admins included. */
function canRemoveMembers(actor: Actor, channel: MembershipAccess): Decision {
  const base = canChangeMembers(actor, channel);
  if (!base.allow) return base;
  if (!channel.isChannelAdmin) {
    return deny({ kind: 'refused', message: 'Only Channel admins remove members.' });
  }
  return allow();
}

/** Who a Channel admin change is about. `otherActiveChannelAdmins` leaves them out. */
export type ChannelAdminTarget = {
  staffId: string;
  isActiveStaff: boolean;
  isMember: boolean;
  isChannelAdmin: boolean;
  otherActiveChannelAdmins: number;
};

/** A company Admin's powers over a Public channel: its Channel admins, and the Spark setting. */
function actsAsCompanyAdmin(actor: Actor, channel: ChannelAccess): boolean {
  return actor.role === 'admin' && channel.visibility === 'public';
}

/**
 * "Make me Channel admin" in a Private channel: a company Admin who isn't Channel admin there,
 * for themself only. It works in an Archived one too, so they can then unarchive it.
 */
function stepsIntoPrivateChannel(actor: Actor, channel: MembershipAccess): boolean {
  return actor.role === 'admin' && channel.visibility === 'private' && !channel.isChannelAdmin;
}

/** Channel admins of the Channel, and company Admins on a Public one. */
function canSetChannelAdmins(actor: Actor, channel: MembershipAccess): Decision {
  const base = canChangeMembers(actor, channel);
  if (!base.allow) return base;
  if (!channel.isChannelAdmin && !actsAsCompanyAdmin(actor, channel)) {
    return deny({
      kind: 'refused',
      message: 'Only Channel admins appoint or remove Channel admins.',
    });
  }
  return allow();
}

/**
 * For an allowed Channel admin change: whether it takes a company Admin's power, which
 * only the admin_set_channel_admin system function has. A Channel admin changing a
 * member's row uses the ordinary policy; anything else allowed is the company Admin's.
 */
export function needsCompanyAdminPower(
  channel: MembershipAccess,
  target: Pick<ChannelAdminTarget, 'isMember'>,
): boolean {
  return !(channel.isChannelAdmin && target.isMember);
}

/**
 * Channel admins appoint members as Channel admins and remove the role. A company Admin
 * does both on a Public channel, for anyone including themself, member or not; in a Private
 * one they may only appoint themself. A Channel always keeps an active Channel admin.
 */
export function canSetChannelAdmin(
  actor: Actor,
  channel: MembershipAccess,
  target: ChannelAdminTarget,
  makeChannelAdmin: boolean,
): Decision {
  const isSelf = target.staffId === actor.staffId;
  if (makeChannelAdmin && isSelf && stepsIntoPrivateChannel(actor, channel)) return allow();
  const base = canSetChannelAdmins(actor, channel);
  if (!base.allow) return base;
  const asCompanyAdmin = actsAsCompanyAdmin(actor, channel);
  if (makeChannelAdmin) {
    if (!target.isActiveStaff) {
      return deny({ kind: 'refused', message: 'Only active Staff members can be Channel admins.' });
    }
    if (!target.isMember && !asCompanyAdmin) {
      return deny({
        kind: 'refused',
        message: 'Add them to the Channel before you make them Channel admin.',
      });
    }
    return allow();
  }
  if (!target.isMember) return deny({ kind: 'refused', message: NOT_A_MEMBER_MESSAGE });
  if (target.isChannelAdmin && target.isActiveStaff && target.otherActiveChannelAdmins === 0) {
    return deny({
      kind: 'refused',
      message: 'A Channel needs an active Channel admin. Make someone else Channel admin first.',
    });
  }
  return allow();
}

// Channel settings and visibility (product.md › Channels). From #42.

/** Why a Private channel can't be made Public, by anyone. */
export const PRIVATE_STAYS_PRIVATE_MESSAGE =
  'A Private channel can’t be made Public. Its members wrote in it expecting privacy. Create a new Public channel instead.';

/** Whether a change is to the Spark setting and nothing else. */
function changesOnlySparkChannel({ isSparkChannel, ...others }: UpdateChannelBody): boolean {
  return (
    isSparkChannel !== undefined && Object.values(others).every((value) => value === undefined)
  );
}

/**
 * Only Channel admins change a Channel's name, description, "Who can resolve threads?" and
 * visibility; company Admins get no exception (they make themselves Channel admin first).
 * Only company Admins choose whether a Public channel is a Spark channel (#277): Channel
 * admins who aren't are refused, with whatever else they sent. An Admin who isn't Channel
 * admin changes that one setting and nothing with it. Nothing changes in an Archived channel,
 * nobody makes a Private channel Public, and a Private channel is never a Spark channel.
 */
export function canChangeChannelSettings(
  actor: Actor,
  channel: MembershipAccess,
  change: UpdateChannelBody,
): Decision {
  const read = canReadChannel(actor, channel);
  if (!read.allow) return read;
  if (channel.isArchived) {
    return deny({
      kind: 'refused',
      message: 'This Channel is archived, so its settings can’t change. Unarchive it first.',
    });
  }
  if (channel.visibility === 'private' && change.visibility === 'public') {
    return deny({ kind: 'refused', message: PRIVATE_STAYS_PRIVATE_MESSAGE });
  }
  if (channel.visibility === 'private' && change.isSparkChannel !== undefined) {
    return deny({ kind: 'refused', message: SPARK_IS_PUBLIC_MESSAGE });
  }
  if (change.isSparkChannel !== undefined && actor.role !== 'admin') {
    return deny({ kind: 'refused', message: ONLY_ADMINS_CHOOSE_SPARK_MESSAGE });
  }
  if (channel.isChannelAdmin) return allow();
  if (changesOnlySparkChannel(change) && actsAsCompanyAdmin(actor, channel)) return allow();
  return deny({ kind: 'refused', message: 'Only Channel admins change this Channel’s settings.' });
}

export function requireCanChangeChannelSettings(
  actor: Actor,
  channel: MembershipAccess,
  change: UpdateChannelBody,
): void {
  requireAllowed(canChangeChannelSettings(actor, channel, change));
}

// Archive and unarchive (product.md › Archive, › What company Admins can do to a Channel).
// From #43.

/** Why someone other than a Channel admin or company Admin can't archive or unarchive. */
export const ARCHIVE_REFUSED_MESSAGE =
  'Only Channel admins and company Admins can archive or unarchive this Channel.';

/**
 * Channel admins of the Channel, and company Admins on a Public channel or a Private one
 * they're a member of. A Private channel they aren't in stays hidden, company Admins
 * included.
 */
function canSetArchived(actor: Actor, channel: MembershipAccess): Decision {
  const read = canReadChannel(actor, channel);
  if (!read.allow) return read;
  // Reading a Private channel means being in it, so a company Admin who can read one may.
  if (!channel.isChannelAdmin && actor.role !== 'admin') {
    return deny({ kind: 'refused', message: ARCHIVE_REFUSED_MESSAGE });
  }
  return allow();
}

/** Archive a Channel. An Archived channel can only be unarchived, so archiving it is refused. */
export function canArchiveChannel(actor: Actor, channel: MembershipAccess): Decision {
  const base = canSetArchived(actor, channel);
  if (!base.allow) return base;
  if (channel.isArchived) {
    return deny({ kind: 'refused', message: 'This Channel is already archived.' });
  }
  return allow();
}

/**
 * Unarchive a Channel: allowed in an Archived channel (permissions.md ✱). Unarchiving one
 * that isn't Archived changes nothing, like reopening an open Thread.
 */
export function canUnarchiveChannel(actor: Actor, channel: MembershipAccess): Decision {
  return canSetArchived(actor, channel);
}

// Deleting a Channel (product.md › Deleting a Channel). From #223.

/**
 * Only company Admins delete a Channel, Archived or not: a Public one, or a Private one they're
 * a member of. Being its Channel admin isn't enough. A Private channel an Admin only views
 * stays hidden here, as for every other change: they make themself its Channel admin first.
 */
export function canDeleteChannel(actor: Actor, channel: ChannelAccess): Decision {
  const read = canReadChannel(actor, channel);
  if (!read.allow) return read;
  if (actor.role !== 'admin') {
    return deny({ kind: 'refused', message: 'Only Admins can delete a Channel.' });
  }
  return allow();
}

export function requireCanDeleteChannel(actor: Actor, channel: ChannelAccess): void {
  requireAllowed(canDeleteChannel(actor, channel));
}

/**
 * Which Channel controls the actor gets, so the SPA hides the ones the server would
 * refuse. The server still decides each request.
 */
export function channelActions(actor: Actor, channel: MembershipAccess): ChannelView['can'] {
  return {
    archive: canArchiveChannel(actor, channel).allow,
    unarchive: canUnarchiveChannel(actor, channel).allow,
    // The answer is the same for on and off.
    setSparkChannel: canChangeChannelSettings(actor, channel, { isSparkChannel: true }).allow,
    viewAsAdmin: canViewPrivateChannel(actor, channel).allow,
    delete: canDeleteChannel(actor, channel).allow,
  };
}

export function requireCanArchiveChannel(actor: Actor, channel: MembershipAccess): void {
  requireAllowed(canArchiveChannel(actor, channel));
}

export function requireCanUnarchiveChannel(actor: Actor, channel: MembershipAccess): void {
  requireAllowed(canUnarchiveChannel(actor, channel));
}

/**
 * Which member controls the Members tab shows, so the SPA hides the ones the server would
 * refuse. The server still decides each change, about its target.
 */
export function channelMemberActions(
  actor: Actor,
  channel: MembershipAccess,
): ChannelMembers['can'] {
  return {
    add: canAddMembers(actor, channel).allow,
    remove: canRemoveMembers(actor, channel).allow,
    setChannelAdmin: canSetChannelAdmins(actor, channel).allow,
    makeSelfChannelAdmin:
      stepsIntoPrivateChannel(actor, channel) ||
      (!channel.isChannelAdmin && canSetChannelAdmins(actor, channel).allow),
  };
}

export function requireCanAddMembers(actor: Actor, channel: MembershipAccess): void {
  requireAllowed(canAddMembers(actor, channel));
}

export function requireCanAddChannelMember(
  actor: Actor,
  channel: MembershipAccess,
  target: { isActiveStaff: boolean },
): void {
  requireAllowed(canAddChannelMember(actor, channel, target));
}

export function requireCanRemoveChannelMember(
  actor: Actor,
  channel: MembershipAccess,
  target: { staffId: string; isMember: boolean },
): void {
  requireAllowed(canRemoveChannelMember(actor, channel, target));
}

export function requireCanSetChannelAdmin(
  actor: Actor,
  channel: MembershipAccess,
  target: ChannelAdminTarget,
  makeChannelAdmin: boolean,
): void {
  requireAllowed(canSetChannelAdmin(actor, channel, target, makeChannelAdmin));
}

export function requireCanBrowseChannels(actor: Actor): void {
  requireAllowed(canBrowseChannels(actor));
}

export function requireCanJoinChannel(actor: Actor, channel: JoinAccess): void {
  requireAllowed(canJoinChannel(actor, channel));
}

export function requireCanLeaveChannel(actor: Actor, channel: LeaveAccess): void {
  requireAllowed(canLeaveChannel(actor, channel));
}

export function requireCanCreateChannel(actor: Actor, input: { isSparkChannel?: boolean }): void {
  requireAllowed(canCreateChannel(actor, input));
}

export function requireCanListOwnChannels(actor: Actor): void {
  requireAllowed(canListOwnChannels(actor));
}

export function requireCanSeeChannel(actor: Actor, channel: SeeChannelAccess): void {
  requireAllowed(canSeeChannel(actor, channel));
}

export function requireCanViewPrivateChannel(actor: Actor, channel: ChannelAccess): void {
  requireAllowed(canViewPrivateChannel(actor, channel));
}

export function requireCanListPrivateChannels(actor: Actor): void {
  requireAllowed(canListPrivateChannels(actor));
}
