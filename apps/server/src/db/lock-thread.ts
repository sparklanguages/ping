// Locking a Thread while something is added to it, as both the Thread and the Thread
// Response features do it. Features don't share code, but both may use db/, like
// mention.ts. Runs in the request's transaction as ping_app, so row-level security applies.
import { eq, sql } from 'drizzle-orm';
import type { Tx } from './index';
import { thread } from './schema';

/**
 * Whether the Thread is Resolved, holding it that way until the transaction ends, so a
 * Thread Response or an edit can't slip in while someone else resolves it. Undefined when
 * it's missing or hidden. Take it before writing anything else: resolving locks the Thread
 * first too. It's the lock an update takes, so posting, which updates the Thread
 * afterwards, never has to upgrade it and deadlock with another post.
 */
export async function lockThread(
  tx: Tx,
  threadId: string,
): Promise<{ isResolved: boolean } | undefined> {
  const [row] = await tx
    .select({ isResolved: sql<boolean>`${thread.resolvedAt} is not null` })
    .from(thread)
    .where(eq(thread.id, threadId))
    .for('no key update');
  return row;
}
