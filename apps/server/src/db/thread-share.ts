// Whether a Thread is shared with a Staff member (ADR 0014), for every feature that decides
// what someone may do in one. Features don't share code, but all may use db/, like
// thread-row.ts. Row-level security shows the actor only their own shares.
import { sql } from 'drizzle-orm';
import { thread, threadShare } from './schema';

/**
 * Whether the row's Thread is shared with the actor, as stored. The permissions module
 * decides when that counts (permissions/thread-share.ts).
 */
export const isSharedSql = (actorId: string) => sql<boolean>`exists (
  select 1 from ${threadShare}
   where ${threadShare.threadId} = ${thread.id} and ${threadShare.staffId} = ${actorId}::uuid)`;
