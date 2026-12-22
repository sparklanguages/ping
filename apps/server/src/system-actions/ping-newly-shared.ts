import { sql } from 'drizzle-orm';
import type { Tx } from '../db';

/**
 * Calls the ping_newly_shared system function in the request's transaction, after someone is
 * added to a Thread from its header or a Mention in it: it Pings the people the actor added
 * in this very transaction, and never the actor. Adding people while posting needs no call,
 * because fan_out_pings Pings them for their Mention. Returns how many Pings it created or
 * bumped. Nothing here can tell it who to Ping.
 */
export async function pingNewlyShared(tx: Tx, threadId: string): Promise<number> {
  const result = await tx.execute<{ pinged: number }>(
    sql`select public.ping_newly_shared(${threadId}) as pinged`,
  );
  return result.rows[0]?.pinged ?? 0;
}
