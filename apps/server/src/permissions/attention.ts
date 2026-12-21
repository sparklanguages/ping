// Saved (permissions.md › Personal). Everyone lists their own Saved Threads: row-level
// security means they only ever see, and remove, their own. Saving a Thread takes only
// being able to read it, so it follows `canReadThreads`: a Public channel's non-members
// may, and a Private channel they aren't in is hidden.
import type { Actor } from './actor';
import { allow, type Decision, requireAllowed } from './decision';
import { canReadThreads, type ThreadChannelAccess } from './thread';

/** Anyone lists their own Saved Threads. */
export function canListOwnSaved(_actor: Actor): Decision {
  return allow();
}

export function requireCanListOwnSaved(actor: Actor): void {
  requireAllowed(canListOwnSaved(actor));
}

/** Save a Thread: anyone who can read it. */
export function canSaveThread(actor: Actor, channel: ThreadChannelAccess): Decision {
  return canReadThreads(actor, channel);
}

export function requireCanSaveThread(actor: Actor, channel: ThreadChannelAccess): void {
  requireAllowed(canSaveThread(actor, channel));
}

/**
 * Remove a Thread from Saved: its owner. Row-level security makes every Saved row the
 * actor can touch their own, and the clean-up drops a Saved Thread once they can't read
 * it, so the owner of one is always someone who can read the Thread; a hidden one is 404.
 */
export function canRemoveSavedThread(actor: Actor, channel: ThreadChannelAccess): Decision {
  return canReadThreads(actor, channel);
}

export function requireCanRemoveSavedThread(actor: Actor, channel: ThreadChannelAccess): void {
  requireAllowed(canRemoveSavedThread(actor, channel));
}
