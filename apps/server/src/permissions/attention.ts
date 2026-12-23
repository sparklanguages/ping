// Saved (permissions.md › Personal). Everyone lists their own Saved Threads: row-level
// security means they only ever see, and remove, their own. Saving a Thread takes only
// being able to read it, so it follows `canReadThread`: a Public channel's non-members may, and
// so may someone a Private channel's Thread is shared with.
import type { Actor } from './actor';
import { allow, type Decision, requireAllowed } from './decision';
import { canReadThread, type ThreadChannelAccess, type ThreadShareState } from './thread';

/** The Thread's Channel, and whether the Thread is shared with the actor. */
type SavedThreadAccess = ThreadChannelAccess & ThreadShareState;

/** Anyone lists their own Saved Threads. */
export function canListOwnSaved(_actor: Actor): Decision {
  return allow();
}

export function requireCanListOwnSaved(actor: Actor): void {
  requireAllowed(canListOwnSaved(actor));
}

/** Save a Thread: anyone who can read it. */
export function canSaveThread(actor: Actor, thread: SavedThreadAccess): Decision {
  return canReadThread(actor, thread, thread);
}

export function requireCanSaveThread(actor: Actor, thread: SavedThreadAccess): void {
  requireAllowed(canSaveThread(actor, thread));
}

/**
 * Remove a Thread from Saved: its owner. Row-level security makes every Saved row the
 * actor can touch their own, and the clean-up drops a Saved Thread once they can't read
 * it, so the owner of one is always someone who can read the Thread; a hidden one is 404.
 */
export function canRemoveSavedThread(actor: Actor, thread: SavedThreadAccess): Decision {
  return canReadThread(actor, thread, thread);
}

export function requireCanRemoveSavedThread(actor: Actor, thread: SavedThreadAccess): void {
  requireAllowed(canRemoveSavedThread(actor, thread));
}
