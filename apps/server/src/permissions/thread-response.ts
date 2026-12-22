// Thread Responses (permissions.md › Threads, Thread Responses and Attachments). Reading
// follows the Thread's Channel. Sending takes membership or the Thread shared with you,
// outside an Archived channel and on an open Thread.
// Editing and deleting follow the content rules in content.ts.
import type { Actor } from './actor';
import { canReadChannel } from './channel';
import { canDeleteContent, canEditContent } from './content';
import { allow, type Decision, deny, requireAllowed } from './decision';
import type { ThreadChannelAccess, ThreadShareState, ThreadState } from './thread';
import { isSharedWithActor } from './thread-share';

/** Who sent the Thread Response. */
export type ThreadResponseAuthorship = { authorId: string };

/**
 * Channel members, and anyone the Thread is shared with, send Thread Responses; company
 * Admins get no exception. Nobody sends one in an Archived channel, or on
 * a Resolved thread until it's reopened. (Resolving and reopening post theirs under
 * canResolveThread.)
 */
export function canSendThreadResponse(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadState & ThreadShareState,
): Decision {
  const read = canReadChannel(actor, channel);
  if (!read.allow) return read;
  if (channel.isArchived) {
    return deny({
      kind: 'refused',
      message: 'This Channel is archived, so nobody can send Thread Responses in it.',
    });
  }
  if (!channel.isMember && !isSharedWithActor(channel, thread)) {
    return deny({ kind: 'refused', message: 'Join this Channel to send a Thread Response.' });
  }
  if (thread.isResolved) {
    return deny({
      kind: 'refused',
      message:
        'This Thread is Resolved, so nobody can send Thread Responses in it until it’s reopened.',
    });
  }
  return allow();
}

export function canEditThreadResponse(
  actor: Actor,
  channel: ThreadChannelAccess,
  response: ThreadResponseAuthorship,
): Decision {
  return canEditContent(actor, channel, response.authorId, 'Thread Response');
}

export function canDeleteThreadResponse(
  actor: Actor,
  channel: ThreadChannelAccess,
  response: ThreadResponseAuthorship,
): Decision {
  return canDeleteContent(actor, channel, response.authorId, 'Thread Response');
}

export function requireCanSendThreadResponse(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadState & ThreadShareState,
): void {
  requireAllowed(canSendThreadResponse(actor, channel, thread));
}

export function requireCanEditThreadResponse(
  actor: Actor,
  channel: ThreadChannelAccess,
  response: ThreadResponseAuthorship,
): void {
  requireAllowed(canEditThreadResponse(actor, channel, response));
}

export function requireCanDeleteThreadResponse(
  actor: Actor,
  channel: ThreadChannelAccess,
  response: ThreadResponseAuthorship,
): void {
  requireAllowed(canDeleteThreadResponse(actor, channel, response));
}
