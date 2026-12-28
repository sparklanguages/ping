// Live updates (product.md › Live updates). An event goes only to Staff members who can
// read what it is about: a Thread's events to those who can read the Thread, and a Channel's
// others to those who can see the Channel, decided at the moment it's sent, so losing access
// stops them at once.
import type { LiveEvent } from '@ping/shared';
import type { Actor } from './actor';
import { canSeeChannel, type SeeChannelAccess } from './channel';
import { allow, type Decision, deny, requireAllowed } from './decision';
import { canReadThread, type ThreadShareState } from './thread';

/** The event's Channel, and whether the Thread it names, if any, is shared with the actor. */
export type LiveChannelAccess = SeeChannelAccess & ThreadShareState;

/** Every active Staff member can open the stream; what reaches it is decided per event. */
export function canOpenLiveStream(_actor: Actor): Decision {
  return allow();
}

export function requireCanOpenLiveStream(actor: Actor): void {
  requireAllowed(canOpenLiveStream(actor));
}

/**
 * Whether `event` is word of a deleted Channel for someone other than `staffId`. One goes out
 * per person who could open a Private channel, so the stream drops the others before spending a
 * transaction on each.
 */
export function isDeletionForSomeoneElse(event: LiveEvent, staffId: string): boolean {
  return (
    event.kind === 'channel.deleted' && event.staffId !== undefined && event.staffId !== staffId
  );
}

/**
 * Whether `actor` may receive `event`. `channel` is the event's Channel as the actor's own
 * transaction sees it, or undefined when row-level security hid it. Someone with one Thread
 * shared with them in a Private channel hears nothing that names another.
 */
export function canReceiveLiveEvent(
  actor: Actor,
  event: LiveEvent,
  channel: LiveChannelAccess | undefined,
): Decision {
  // Every signed-in Staff member can read the Staff members list, and could read a Channel
  // that just turned Private: they must hear it to drop it.
  if (event.kind === 'staff.changed' || event.kind === 'channel.made_private') return allow();
  // Only the Staff member it's about: their memberships (naming no Channel), their own
  // Sidebar Sections, their own Saved list, or a Thread shared with them or unshared.
  if (
    event.kind === 'membership.changed' ||
    event.kind === 'section.changed' ||
    event.kind === 'attention.changed' ||
    event.kind === 'share.changed'
  ) {
    return event.staffId === actor.staffId ? allow() : deny({ kind: 'hidden' });
  }
  // The Channel is gone, so the event itself says who hears it.
  if (event.kind === 'channel.deleted') {
    return isDeletionForSomeoneElse(event, actor.staffId) ? deny({ kind: 'hidden' }) : allow();
  }
  if (!channel) return deny({ kind: 'hidden' });
  return 'threadId' in event && event.threadId
    ? canReadThread(actor, channel, channel)
    : canSeeChannel(actor, channel);
}
