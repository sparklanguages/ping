import { sql } from 'drizzle-orm';
import type { Tx } from '../db';

/**
 * Calls the drop_deleted_thread_response_saves system function in the request's transaction,
 * after a Thread Response is marked deleted: it leaves everyone's Saved list, whoever Saved
 * it. It works only for whoever just deleted it. Returns how many it dropped.
 */
export async function dropDeletedThreadResponseSaves(
  tx: Tx,
  threadResponseId: string,
): Promise<number> {
  const result = await tx.execute<{ dropped: number }>(
    sql`select public.drop_deleted_thread_response_saves(${threadResponseId}) as dropped`,
  );
  return result.rows[0]?.dropped ?? 0;
}
