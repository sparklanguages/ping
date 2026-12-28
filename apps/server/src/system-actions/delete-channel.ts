import { sql } from 'drizzle-orm';
import type { Tx } from '../db';

/**
 * Calls the delete_channel system function in the request's transaction: it deletes the Channel
 * with everything in it, queues its files for the file-deletion sweeper and records the
 * deletion in the audit log. The server has already authorised the request. Returns whether it
 * deleted the Channel: false when someone else just did.
 */
export async function deleteChannel(tx: Tx, channelId: string): Promise<boolean> {
  const result = await tx.execute<{ deleted: boolean }>(
    sql`select public.delete_channel(${channelId}) as deleted`,
  );
  return result.rows[0]?.deleted ?? false;
}
