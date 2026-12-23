// Threads (permissions.md › Threads, Thread Responses and Attachments). Reading follows the
// Channel: anyone who can read it reads its Threads, and starts one. In a Private channel,
// someone a Thread is shared with reads that Thread too, and only that one.
import type { ChannelVisibility, ResolvePolicy } from '@ping/shared';
import type { Actor } from './actor';
import { canReadChannel, canSeeChannel, type SeeChannelAccess } from './channel';
import { canDeleteContent, canEditContent } from './content';
import { allow, type Decision, deny, requireAllowed } from './decision';
import { isSharedWithActor } from './thread-share';

/** What the decisions need to know about the Thread's Channel and the actor's place in it. */
export type ThreadChannelAccess = {
  visibility: ChannelVisibility;
  isMember: boolean;
  isArchived: boolean;
};

/**
 * List a Channel's Threads: anyone who can see the Channel. In a Private channel they aren't a
 * member of, the query lists only the Threads shared with them.
 */
export function canListThreads(actor: Actor, channel: SeeChannelAccess): Decision {
  return canSeeChannel(actor, channel);
}

/**
 * Read one Thread, with everything on it. Anyone who can read the Channel reads its Threads,
 * Archived or not. In a Private channel, so does anyone it's shared with, unless Archived. To
 * anyone else it's hidden.
 */
export function canReadThread(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadShareState,
): Decision {
  const read = canReadChannel(actor, channel);
  if (read.allow || !isSharedWithActor(channel, thread)) return read;
  return allow();
}

/**
 * Anyone who can read the Channel: its members, and in a Public channel anyone, without
 * joining (the Thread is then shared with them). Nobody starts one in an Archived channel.
 */
export function canStartThread(actor: Actor, channel: ThreadChannelAccess): Decision {
  const read = canReadChannel(actor, channel);
  if (!read.allow) return read;
  if (channel.isArchived) {
    return deny({
      kind: 'refused',
      message: 'This Channel is archived, so nobody can start Threads in it.',
    });
  }
  return allow();
}

/** Whether the Thread is Resolved: locked until someone reopens it. */
export type ThreadState = { isResolved: boolean };

/**
 * Whether the Thread is shared with the actor, as stored. thread-share.ts says when that
 * counts.
 */
export type ThreadShareState = { isShared: boolean };

/** Who started the Thread: null for a System thread, which Ping started. */
export type ThreadAuthorship = { authorId: string | null };

/**
 * Its author, or a company Admin in a Channel they can read; never in an Archived
 * channel. A System thread has no author, so only Admins edit it.
 */
export function canEditThread(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadAuthorship & ThreadShareState,
): Decision {
  return canEditContent(actor, channel, thread, 'Thread');
}

/** How many new Mentions and Attachments an edit would add. */
export type EditAdditions = { mentions: number; attachments: number };

/**
 * What an edit to a Thread or one of its Thread Responses may add, once the actor may edit
 * it: on a Resolved thread, no new Mentions or Attachments, company Admins included,
 * because that would continue the conversation. Those already there stay.
 */
export function canAddInEdit(thread: ThreadState, added: EditAdditions): Decision {
  if (!thread.isResolved) return allow();
  if (added.mentions > 0) {
    return deny({
      kind: 'refused',
      message:
        'This Thread is Resolved, so an edit can’t add a Mention. Remove it, or reopen the Thread first.',
    });
  }
  if (added.attachments > 0) {
    return deny({
      kind: 'refused',
      message:
        'This Thread is Resolved, so an edit can’t add an Attachment. Remove it, or reopen the Thread first.',
    });
  }
  return allow();
}

/**
 * Its author, or a company Admin in a Channel they can read. In an Archived channel, and
 * for a System thread, only Admins.
 */
export function canDeleteThread(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadAuthorship & ThreadShareState,
): Decision {
  return canDeleteContent(actor, channel, thread, 'Thread');
}

/** What resolving needs beyond reading: the actor's role and the Channel's setting. */
export type ResolveAccess = ThreadChannelAccess & {
  isChannelAdmin: boolean;
  resolvePolicy: ResolvePolicy;
};

/**
 * Resolve, and reopen, by the Channel's "Who can resolve threads?" setting: any member, or
 * only the Thread's author and Channel admins. Anyone the Thread is shared with may too,
 * whatever the setting; an author who isn't a member gets nothing beyond that. Company Admins
 * get no exception, and nobody does it in an Archived channel. A Deactivated author's Threads
 * are like anyone else's.
 */
export function canResolveThread(
  actor: Actor,
  channel: ResolveAccess,
  thread: ThreadAuthorship & ThreadShareState,
): Decision {
  const read = canReadThread(actor, channel, thread);
  if (!read.allow) return read;
  if (channel.isArchived) {
    return deny({
      kind: 'refused',
      message: 'This Channel is archived, so nobody can resolve or reopen its Threads.',
    });
  }
  if (isSharedWithActor(channel, thread)) return allow();
  if (!channel.isMember) {
    return deny({
      kind: 'refused',
      message: 'Join this Channel to resolve or reopen its Threads.',
    });
  }
  const isAuthor = thread.authorId !== null && thread.authorId === actor.staffId;
  if (
    channel.resolvePolicy === 'author_and_channel_admins' &&
    !isAuthor &&
    !channel.isChannelAdmin
  ) {
    return deny({
      kind: 'refused',
      message: 'Only the Thread’s author or a Channel admin can resolve or reopen it here.',
    });
  }
  return allow();
}

export function requireCanResolveThread(
  actor: Actor,
  channel: ResolveAccess,
  thread: ThreadAuthorship & ThreadShareState,
): void {
  requireAllowed(canResolveThread(actor, channel, thread));
}

export function requireCanEditThread(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadAuthorship & ThreadShareState,
): void {
  requireAllowed(canEditThread(actor, channel, thread));
}

export function requireCanAddInEdit(thread: ThreadState, added: EditAdditions): void {
  requireAllowed(canAddInEdit(thread, added));
}

export function requireCanDeleteThread(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadAuthorship & ThreadShareState,
): void {
  requireAllowed(canDeleteThread(actor, channel, thread));
}

export function requireCanListThreads(actor: Actor, channel: SeeChannelAccess): void {
  requireAllowed(canListThreads(actor, channel));
}

export function requireCanReadThread(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadShareState,
): void {
  requireAllowed(canReadThread(actor, channel, thread));
}

export function requireCanStartThread(actor: Actor, channel: ThreadChannelAccess): void {
  requireAllowed(canStartThread(actor, channel));
}
