// Reactions (permissions.md › Threads, Thread Responses and Attachments). Adding and
// removing one take the same thing: Channel membership, or the Thread shared with you,
// outside an Archived channel. A Thread the actor can't read is hidden.
import type { Actor } from './actor';
import { allow, type Decision, deny, requireAllowed } from './decision';
import { canReadThread, type ThreadChannelAccess, type ThreadShareState } from './thread';
import { isSharedWithActor } from './thread-share';

export function canReact(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadShareState,
): Decision {
  const read = canReadThread(actor, channel, thread);
  if (!read.allow) return read;
  if (channel.isArchived) {
    return deny({
      kind: 'refused',
      message: 'This Channel is archived, so nobody can react in it.',
    });
  }
  if (!channel.isMember && !isSharedWithActor(channel, thread)) {
    return deny({ kind: 'refused', message: 'Join this Channel to react.' });
  }
  return allow();
}

export function requireCanReact(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadShareState,
): void {
  requireAllowed(canReact(actor, channel, thread));
}
