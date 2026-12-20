// Posting a Thread Response, as both the Thread Response feature (sending one) and the
// Thread feature (resolving and reopening, which post one) do it. Features don't share
// code, but both may use db/, like mention.ts. Runs in the request's transaction as
// ping_app, so row-level security applies.
import { extractBodyText, type RichTextDoc } from '@ping/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from './index';
import { ping, thread, threadResponse } from './schema';

/**
 * Posts a Thread Response by `authorId`, and moves its Thread's Latest activity forward to
 * it, never back. Returns the new Thread Response's ID.
 */
export async function postThreadResponse(
  tx: Tx,
  authorId: string,
  where: { channelId: string; threadId: string },
  body: RichTextDoc,
): Promise<string> {
  const [row] = await tx
    .insert(threadResponse)
    .values({
      threadId: where.threadId,
      channelId: where.channelId,
      authorId,
      body,
      bodyText: extractBodyText(body),
    })
    .returning({ id: threadResponse.id, createdAt: threadResponse.createdAt });
  if (!row) throw new Error('A posted Thread Response did not insert');
  await tx
    .update(thread)
    .set({ latestActivityAt: sql`greatest(${thread.latestActivityAt}, ${row.createdAt})` })
    .where(eq(thread.id, where.threadId));
  return row.id;
}

/**
 * Acknowledges `staffId`'s Ping on the Thread by deleting it, if they have one, as posting
 * a Thread Response does. Row-level security limits the delete to the actor's own.
 */
export async function acknowledgeOwnPing(tx: Tx, staffId: string, threadId: string): Promise<void> {
  await tx.delete(ping).where(and(eq(ping.threadId, threadId), eq(ping.staffId, staffId)));
}
