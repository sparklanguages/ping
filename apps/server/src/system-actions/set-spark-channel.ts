import { sql } from 'drizzle-orm';
import type { Tx } from '../db';

/**
 * Calls the set_channel_communal system function in the request's transaction: a Public
 * channel becomes a Spark channel, or stops being one. The server has already authorised the
 * request, which only an Admin passes. Returns whether it changed: false when the Channel
 * already had that setting.
 */
export async function setSparkChannel(
  tx: Tx,
  channelId: string,
  isSparkChannel: boolean,
): Promise<boolean> {
  const result = await tx.execute<{ changed: boolean }>(
    sql`select public.set_channel_communal(${channelId}, ${isSparkChannel}) as changed`,
  );
  return result.rows[0]?.changed ?? false;
}
