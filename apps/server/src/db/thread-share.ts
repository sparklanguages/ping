// Who a Thread is shared with (ADR 0014), for every feature that decides what someone may do
// in one or adds people to it. Features don't share code, but all may use db/, like
// thread-row.ts. Row-level security shows every share in the Channels the actor can read, so
// a query about one person says whose it wants.
import { type SQL, sql } from 'drizzle-orm';
import type { Tx } from './index';
import { thread, threadShare } from './schema';

/**
 * Whether the row's Thread is shared with the actor, as stored. The permissions module
 * decides when that counts (permissions/thread-share.ts).
 */
export const isSharedSql = (actorId: string): SQL<boolean> => sql<boolean>`exists (
  select 1 from ${threadShare}
   where ${threadShare.threadId} = ${thread.id} and ${threadShare.staffId} = ${actorId}::uuid)`;

/**
 * Shares the Thread with people, in the actor's name, and returns those it wasn't shared with
 * already. Take the Channel's membership lock, then the Thread's, first. Row-level security
 * only lets the actor add others once they can respond there, so a non-member's own share
 * goes in with a call of its own, before the call that adds anyone else.
 */
export async function addShares(
  tx: Tx,
  actorId: string,
  where: { channelId: string; threadId: string },
  staffIds: readonly string[],
): Promise<string[]> {
  if (staffIds.length === 0) return [];
  const added = await tx
    .insert(threadShare)
    .values(staffIds.map((staffId) => ({ ...where, staffId, sharedBy: actorId })))
    .onConflictDoNothing()
    .returning({ staffId: threadShare.staffId });
  return added.map(({ staffId }) => staffId);
}
