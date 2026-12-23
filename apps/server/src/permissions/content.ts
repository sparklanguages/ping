// Editing and deleting posted content: Threads and Thread Responses follow the same rules
// (permissions.md › Threads, Thread Responses and Attachments, product.md › Editing and
// › Deleting). Its author, while they can read the Thread, or a company Admin in a Channel
// they can read: one a Thread is shared with in a Private channel is there as anyone else is.
// Channel admins get nothing extra. In an Archived channel nothing is edited, and only Admins delete.
import type { Actor } from './actor';
import { isAdminInChannel } from './channel';
import { allow, type Decision, deny } from './decision';
import { canReadThread, type ThreadChannelAccess, type ThreadShareState } from './thread';

/** What is being changed, for the refusal's wording. */
export type ContentNoun = 'Thread' | 'Thread Response';

/** Who wrote it (null for a System thread), and whether its Thread is shared with the actor. */
type Content = ThreadShareState & { authorId: string | null };

const isAuthorOrAdmin = (actor: Actor, channel: ThreadChannelAccess, { authorId }: Content) =>
  isAdminInChannel(actor, channel) || (authorId !== null && authorId === actor.staffId);

export function canEditContent(
  actor: Actor,
  channel: ThreadChannelAccess,
  content: Content,
  noun: ContentNoun,
): Decision {
  const read = canReadThread(actor, channel, content);
  if (!read.allow) return read;
  if (channel.isArchived) {
    return deny({
      kind: 'refused',
      message: 'This Channel is archived, so nothing in it can be edited.',
    });
  }
  if (!isAuthorOrAdmin(actor, channel, content)) {
    return deny({
      kind: 'refused',
      message: `Only its author or a company Admin can edit this ${noun}.`,
    });
  }
  return allow();
}

export function canDeleteContent(
  actor: Actor,
  channel: ThreadChannelAccess,
  content: Content,
  noun: ContentNoun,
): Decision {
  const read = canReadThread(actor, channel, content);
  if (!read.allow) return read;
  if (channel.isArchived && actor.role !== 'admin') {
    return deny({
      kind: 'refused',
      message: 'This Channel is archived, so only a company Admin can delete in it.',
    });
  }
  if (!isAuthorOrAdmin(actor, channel, content)) {
    return deny({
      kind: 'refused',
      message: `Only its author or a company Admin can delete this ${noun}.`,
    });
  }
  return allow();
}
