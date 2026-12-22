// Shared Threads (permissions.md › Threads, Thread Responses and Attachments, ADR 0014). A
// share lets one Staff member who isn't in a Public channel take part in one Thread of it:
// send Thread Responses, react, attach files, resolve and reopen, and add other people. It
// gives nothing in the Channel's other Threads. Private channels' Threads aren't shared
// (#221).
import type { Actor } from './actor';
import { canReadChannel } from './channel';
import { allow, type Decision, deny, requireAllowed } from './decision';
import type { ThreadChannelAccess, ThreadShareState } from './thread';

/**
 * Whether a stored share counts now. It does nothing while its Staff member is a member (it
 * works again if they leave), or if the Channel isn't Public. In an Archived channel nobody
 * takes part, which each action decides for everyone.
 */
export function isSharedWithActor(
  channel: Pick<ThreadChannelAccess, 'visibility' | 'isMember'>,
  thread: ThreadShareState,
): boolean {
  return thread.isShared && !channel.isMember && channel.visibility === 'public';
}

/** Anyone lists the Threads shared with them. The query reads only the actor's own shares. */
export function canListSharedWithSelf(_actor: Actor): Decision {
  return allow();
}

export function requireCanListSharedWithSelf(actor: Actor): void {
  requireAllowed(canListSharedWithSelf(actor));
}

/**
 * Every change to who a Thread is shared with, on a Resolved thread too: only by someone who
 * can read it, and never in an Archived channel, which keeps its shares as they are.
 */
function canChangeShares(actor: Actor, channel: ThreadChannelAccess): Decision {
  const read = canReadChannel(actor, channel);
  if (!read.allow) return read;
  if (channel.isArchived) {
    return deny({
      kind: 'refused',
      message: 'This Channel is archived, so who its Threads are shared with can’t change.',
    });
  }
  return allow();
}

/** Stop a Thread being shared with yourself. */
export function canRemoveSelfFromThread(actor: Actor, channel: ThreadChannelAccess): Decision {
  return canChangeShares(actor, channel);
}

/** As canChangeShares, and only a Public channel's Threads are shared with anyone new. */
function canAddShares(actor: Actor, channel: ThreadChannelAccess): Decision {
  const change = canChangeShares(actor, channel);
  if (!change.allow) return change;
  if (channel.visibility !== 'public') {
    return deny({
      kind: 'refused',
      message: 'A Private channel’s Threads can’t be shared with people outside it.',
    });
  }
  return allow();
}

/**
 * Add yourself to a Thread: anyone who can read it, even after being unshared. A member, or
 * someone it's shared with, has nothing to add, so it changes nothing for them.
 */
export function canAddSelfToThread(actor: Actor, channel: ThreadChannelAccess): Decision {
  return canAddShares(actor, channel);
}

/**
 * Add other people to a Thread: whoever takes part in it, so members and anyone it's shared
 * with. Company Admins get no exception, except for the people they Mention in an edit.
 */
export function canShareThread(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadShareState,
): Decision {
  const add = canAddShares(actor, channel);
  if (!add.allow) return add;
  if (channel.isMember || isSharedWithActor(channel, thread)) return allow();
  return deny({
    kind: 'refused',
    message: 'Add yourself to this Thread before you add other people.',
  });
}

/** Adding one person: as canShareThread, and only active Staff members can be added. */
export function canAddToThread(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadShareState,
  target: { isActiveStaff: boolean },
): Decision {
  const share = canShareThread(actor, channel, thread);
  if (!share.allow) return share;
  if (!target.isActiveStaff) {
    return deny({
      kind: 'refused',
      message: 'Only active Staff members can be added. Invited and Deactivated people can’t.',
    });
  }
  return allow();
}

/** A share as removing it needs it. `sharedBy` is null when there's no such share. */
export type ShareToRemove = {
  staffId: string;
  sharedBy: string | null;
  threadAuthorId: string | null;
};

/**
 * Unshare a Thread with someone: themself, whoever shared it with them, who started the
 * Thread, the Channel's admins, and company Admins in a Channel they can read.
 */
export function canUnshareThread(
  actor: Actor,
  channel: ThreadChannelAccess & { isChannelAdmin: boolean },
  share: ShareToRemove,
): Decision {
  const change = canChangeShares(actor, channel);
  if (!change.allow) return change;
  if (
    [share.staffId, share.sharedBy, share.threadAuthorId].includes(actor.staffId) ||
    channel.isChannelAdmin ||
    actor.role === 'admin'
  ) {
    return allow();
  }
  return deny({
    kind: 'refused',
    message:
      'Only the person who added them, who started the Thread, the Channel’s admins and company Admins can remove them.',
  });
}

export function requireCanAddSelfToThread(actor: Actor, channel: ThreadChannelAccess): void {
  requireAllowed(canAddSelfToThread(actor, channel));
}

export function requireCanAddToThread(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadShareState,
  target: { isActiveStaff: boolean },
): void {
  requireAllowed(canAddToThread(actor, channel, thread, target));
}

export function requireCanUnshareThread(
  actor: Actor,
  channel: ThreadChannelAccess & { isChannelAdmin: boolean },
  share: ShareToRemove,
): void {
  requireAllowed(canUnshareThread(actor, channel, share));
}

export function requireCanRemoveSelfFromThread(actor: Actor, channel: ThreadChannelAccess): void {
  requireAllowed(canRemoveSelfFromThread(actor, channel));
}
