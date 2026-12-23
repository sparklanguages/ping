import type { PublicKind } from '@ping/shared';
import { sql } from 'drizzle-orm';
import type { Tx } from '../db';

/**
 * Calls the set_channel_communal system function in the request's transaction: a Channel
 * admin, or a company Admin, makes a Public channel Communal or Local. The server has already
 * authorised the request. Returns whether it changed: false when the Channel was already that
 * kind.
 */
export async function setPublicKind(
  tx: Tx,
  channelId: string,
  publicKind: PublicKind,
): Promise<boolean> {
  const result = await tx.execute<{ changed: boolean }>(
    sql`select public.set_channel_communal(${channelId}, ${publicKind === 'communal'}) as changed`,
  );
  return result.rows[0]?.changed ?? false;
}
