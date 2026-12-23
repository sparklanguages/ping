// Attachments (permissions.md › Threads, Thread Responses and Attachments). Adding a file
// follows posting: whoever may post or edit in the Channel. Downloading follows reading
// the Thread. A pending Attachment belongs to its uploader alone; row-level security hides
// everyone else's, so a save can only attach the actor's own.
import { ATTACHMENT_MESSAGES, ATTACHMENTS_PER_POST_MAX } from '@ping/shared';
import type { Actor } from './actor';
import { canSeeChannel, isAdminInChannel, type SeeChannelAccess } from './channel';
import { allow, type Decision, deny, requireAllowed } from './decision';
import { canReadThread, type ThreadChannelAccess, type ThreadShareState } from './thread';
import { isSharedWithActor } from './thread-share';

const ARCHIVED = deny({
  kind: 'refused',
  message: 'This Channel is archived, so nobody can attach files in it.',
});

/**
 * "Whoever is posting": anyone who can see the Channel, because they may start a Thread there,
 * or respond in one shared with them. The file is pending, seen by nobody else, until a post is
 * saved, and saving it checks the Thread. Nobody posts or edits in an Archived channel.
 */
export function canAddAttachment(actor: Actor, channel: SeeChannelAccess): Decision {
  const see = canSeeChannel(actor, channel);
  if (!see.allow) return see;
  return channel.isArchived ? ARCHIVED : allow();
}

/**
 * An Attachment as opening it needs: its Channel once attached, with whether its Thread is
 * shared with the actor, or null while pending, and who added it.
 */
export type DownloadAccess = {
  channel: (ThreadChannelAccess & ThreadShareState) | null;
  uploaderId: string;
};

/**
 * Attached: anyone who can read the Thread, including in Archived channels and Resolved
 * threads. Pending: only its uploader; to anyone else it doesn't exist.
 */
export function canDownloadAttachment(actor: Actor, attachment: DownloadAccess): Decision {
  if (attachment.channel) return canReadThread(actor, attachment.channel, attachment.channel);
  return attachment.uploaderId === actor.staffId ? allow() : deny({ kind: 'hidden' });
}

/**
 * What a save asks to attach: how many IDs it sent, how many of those are the actor's own
 * pending Attachments, and how many the post already has.
 */
export type AttachRequest = { requested: number; available: number; alreadyAttached: number };

/** Only the actor's own pending Attachments, and no more than 5 on one post. */
export function canAttach(request: AttachRequest): Decision {
  if (request.available < request.requested) {
    return deny({ kind: 'refused', message: ATTACHMENT_MESSAGES.unavailable });
  }
  if (request.alreadyAttached + request.requested > ATTACHMENTS_PER_POST_MAX) {
    return deny({ kind: 'refused', message: ATTACHMENT_MESSAGES.tooMany });
  }
  return allow();
}

/**
 * Adding Attachments while editing a Thread or one of its Thread Responses, once the actor
 * may edit it: a member, anyone the Thread is shared with, and company Admins in a Channel
 * they can read. An author who is none of these, having left or removed themself, only edits the text.
 */
export function canAttachInEdit(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadShareState,
): Decision {
  const read = canReadThread(actor, channel, thread);
  if (!read.allow) return read;
  if (channel.isArchived) return ARCHIVED;
  if (channel.isMember || isAdminInChannel(actor, channel) || isSharedWithActor(channel, thread)) {
    return allow();
  }
  return deny({ kind: 'refused', message: 'Join this Channel to attach files in it.' });
}

/**
 * An attached Attachment as removing it needs: its Channel, with whether the actor is one
 * of its Channel admins, and who added it. A pending or already removed one, or one on a
 * deleted Thread Response, is missing, so it never gets here.
 */
export type RemoveAccess = { channel: RemovalChannelAccess; uploaderId: string };

/** The Channel as removing needs it: reading the Thread, plus whether the actor is a Channel admin. */
export type RemovalChannelAccess = ThreadChannelAccess &
  ThreadShareState & { isChannelAdmin: boolean };

/**
 * Its uploader while they can read the Thread, the Channel's admins, and company Admins in a
 * Channel they can read.
 * Archived channels included, so wrongly shared personal data can always come down.
 */
export function canRemoveAttachment(actor: Actor, attachment: RemoveAccess): Decision {
  const read = canReadThread(actor, attachment.channel, attachment.channel);
  if (!read.allow) return read;
  if (
    attachment.uploaderId === actor.staffId ||
    attachment.channel.isChannelAdmin ||
    isAdminInChannel(actor, attachment.channel)
  ) {
    return allow();
  }
  return deny({
    kind: 'refused',
    message:
      'Only the person who added this file, the Channel’s admins and company Admins can remove it.',
  });
}

/**
 * A post's Attachments as the Thread view shows them: each says whether the actor may
 * remove it, and who uploaded it stays on the server.
 */
export function withRemoveActions<T extends { uploaderId: string }>(
  actor: Actor,
  channel: RemovalChannelAccess,
  attachments: readonly T[],
): (Omit<T, 'uploaderId'> & { canRemove: boolean })[] {
  return attachments.map(({ uploaderId, ...rest }) => ({
    ...rest,
    canRemove: canRemoveAttachment(actor, { channel, uploaderId }).allow,
  }));
}

export function requireCanAddAttachment(actor: Actor, channel: SeeChannelAccess): void {
  requireAllowed(canAddAttachment(actor, channel));
}

export function requireCanDownloadAttachment(actor: Actor, attachment: DownloadAccess): void {
  requireAllowed(canDownloadAttachment(actor, attachment));
}

export function requireCanAttachInEdit(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadShareState,
): void {
  requireAllowed(canAttachInEdit(actor, channel, thread));
}

export function requireCanAttach(request: AttachRequest): void {
  requireAllowed(canAttach(request));
}

export function requireCanRemoveAttachment(actor: Actor, attachment: RemoveAccess): void {
  requireAllowed(canRemoveAttachment(actor, attachment));
}
