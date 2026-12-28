// Locking who is in a Channel while something depends on it, as both the Channel and the
// Thread features do it. Features don't share code, but both may use db/, like
// lock-thread.ts. Runs in the request's transaction as ping_app.
import { sql } from 'drizzle-orm';
import type { Tx } from './index';

/**
 * Takes the Channel's membership lock for the rest of the transaction. Every change that
 * could leave a Channel without an active Channel admin (leaving, removing members and
 * Channel admin roles) takes it before reading who is Channel admin, so two such changes at
 * once can't both see the other's Channel admin still there.
 * Joining, adding a member, sharing a Thread (before its own lock, lock-thread.ts), turning a
 * Channel Private and deleting one take it too, so nobody joins a Channel, or has a Thread of it
 * shared with them, while it turns Private or goes. Changing its settings, starting a Thread
 * and placing it in a Section take it for the same reason: what they write needs the Channel
 * still there. deactivate_staff_member takes it in SQL, for each of the person's Channels.
 * The ID goes through uuid, so however it's written it takes the same lock.
 */
export async function lockChannelMembership(tx: Tx, channelId: string): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext('ping.channel_membership'), hashtext(${channelId}::uuid::text))`,
  );
}
