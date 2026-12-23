// Locking a Thread's Pings while a change depends on who gets them. Like lock-thread.ts, it
// runs in the request's transaction as ping_app.
import { sql } from 'drizzle-orm';
import type { Tx } from './index';

/**
 * Takes the lock that fan_out_pings and ping_newly_shared take on a Thread, for the rest of
 * the transaction. A post or reaction already Pinging finishes first, so its Pings can be
 * seen, and a later one waits and sees this change. Take it after lockThread, as posting does.
 */
export async function lockPingFanOut(tx: Tx, threadId: string): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext('ping.fan_out'), hashtext(${threadId}))`,
  );
}
