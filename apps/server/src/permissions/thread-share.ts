// Shared Threads (permissions.md › Threads, Thread Responses and Attachments, ADR 0014). A
// share lets one Staff member who isn't in a Public channel take part in one Thread of it:
// send Thread Responses, react, attach files, resolve and reopen. It gives nothing in the
// Channel's other Threads.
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

/** Anyone lists the Threads shared with them: row-level security shows them only their own. */
export function canListSharedWithSelf(_actor: Actor): Decision {
  return allow();
}

export function requireCanListSharedWithSelf(actor: Actor): void {
  requireAllowed(canListSharedWithSelf(actor));
}

/**
 * Stop a Thread being shared with yourself, on a Resolved thread too. Row-level security
 * makes every share the actor can touch their own. An Archived channel keeps its shares.
 */
export function canRemoveSelfFromThread(actor: Actor, channel: ThreadChannelAccess): Decision {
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

export function requireCanRemoveSelfFromThread(actor: Actor, channel: ThreadChannelAccess): void {
  requireAllowed(canRemoveSelfFromThread(actor, channel));
}
