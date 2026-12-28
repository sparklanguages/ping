import type { ChannelMemberName, ChannelViewChoice, PrivateChannel } from '@ping/shared';
import { sql } from 'drizzle-orm';
import type { Tx } from '../db';
import { NotFoundError } from '../lib/errors';
import type { Actor } from '../permissions/actor';

/** Which Private channel to open: by its own ID, or as the Channel an Attachment is in. */
type PrivateChannelOf = { channelId: string } | { attachmentId: string };

/**
 * Opens a Private channel the acting company Admin isn't in, until the request's transaction
 * ends, so row-level security lets it read the Channel and everything in it. It never lets it
 * write. The open_private_channel system function records it in the audit log unless this Admin
 * opened this Channel in the last 24 hours. Returns whether it's open.
 */
async function openPrivateChannel(tx: Tx, target: PrivateChannelOf): Promise<boolean> {
  const result = await tx.execute<{ opened: boolean }>(
    'channelId' in target
      ? sql`select public.open_private_channel(${target.channelId}) as opened`
      : sql`select public.open_private_channel_of_attachment(${target.attachmentId}) as opened`,
  );
  return result.rows[0]?.opened ?? false;
}

/**
 * Runs a request that may read a Private channel as the Admin view (ADR 0015). It's tried as
 * the actor's own first. Only when that's hidden, and the actor is a company Admin, does it open
 * the Channel and run again, with `isAdminView` true. So a Channel they're in, and a Thread
 * shared with them, never count as an Admin view and aren't recorded. `view` is what the
 * request asked for: `admin` skips the first try, for an Admin who wants the whole Channel
 * while one of its Threads is shared with them, and `own` never opens it.
 *
 * `run` decides with canViewPrivateChannel when `isAdminView` is true. If the second run finds
 * nothing either, its NotFoundError rolls the transaction back, and the record with it.
 *
 * For reading, and for "Make me Channel admin". Any other change must not go through it.
 */
export async function withAdminView<T>(
  { tx, actor }: { tx: Tx; actor: Actor },
  target: PrivateChannelOf,
  run: (isAdminView: boolean) => Promise<T>,
  view?: ChannelViewChoice,
): Promise<T> {
  if (actor.role !== 'admin' || view === 'own') return run(false);
  if (view === 'admin' && (await openPrivateChannel(tx, target))) return run(true);
  try {
    return await run(false);
  } catch (error) {
    if (!(error instanceof NotFoundError) || !(await openPrivateChannel(tx, target))) throw error;
    return run(true);
  }
}

/**
 * Every Private channel, by name, with its members, for a company Admin; none for anyone else.
 * It opens none of them and records nothing.
 */
export async function listPrivateChannels(tx: Tx): Promise<PrivateChannel[]> {
  const { rows } = await tx.execute<{
    id: string;
    name: string;
    is_archived: boolean;
    is_member: boolean;
    members: ChannelMemberName[];
  }>(sql`select id, name, is_archived, is_member, members from public.list_private_channels()`);
  return rows.map(({ is_archived, is_member, ...rest }) => ({
    ...rest,
    isArchived: is_archived,
    isMember: is_member,
  }));
}
