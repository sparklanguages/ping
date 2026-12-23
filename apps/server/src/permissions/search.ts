// Search (product.md › Search). Anyone may search: the queries and row-level security limit what
// they find to Public channels, the Private channels they're in and the Threads shared with
// them, the same for everyone, Admins included. The In chip names one Channel, so it takes
// being able to see that Channel; any other Private channel is hidden (404).
import type { Actor } from './actor';
import { canSeeChannel, type SeeChannelAccess } from './channel';
import { allow, type Decision, requireAllowed } from './decision';

/** Search, and list the people the From chip offers: anyone. */
export function canSearch(_actor: Actor): Decision {
  return allow();
}

export function requireCanSearch(actor: Actor): void {
  requireAllowed(canSearch(actor));
}

/** Search In: one Channel: anyone who can see it. */
export function canSearchInChannel(actor: Actor, channel: SeeChannelAccess): Decision {
  return canSeeChannel(actor, channel);
}

export function requireCanSearchInChannel(actor: Actor, channel: SeeChannelAccess): void {
  requireAllowed(canSearchInChannel(actor, channel));
}
