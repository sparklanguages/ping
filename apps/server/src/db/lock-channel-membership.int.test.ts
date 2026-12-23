import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, type Database } from './index';
import { lockChannelMembership } from './lock-channel-membership';
import { asPingApp, createStaffMember, insertChannel, testUrls } from './test-support';

describe('lockChannelMembership', () => {
  let db: Database;
  beforeAll(() => {
    db = createDatabase(testUrls().app);
  });
  afterAll(async () => {
    await db.close();
  });

  it.each([
    ['as stored', (id: string) => id],
    ['in capitals', (id: string) => id.toUpperCase()],
  ])('takes the Channel’s one lock for an ID %s', async (_name, written) => {
    const member = await createStaffMember();
    const channel = await insertChannel({ members: [{ staffId: member.id, channelAdmin: true }] });
    const free = await db.withStaffTx(member.id, async (tx) => {
      await lockChannelMembership(tx, written(channel.id));
      return asPingApp(member.id, async (query) => {
        const { rows } = await query<{ free: boolean }>(
          `select pg_try_advisory_xact_lock(
             hashtext('ping.channel_membership'), hashtext($1)) as free`,
          [channel.id],
        );
        return rows[0]?.free;
      });
    });
    expect(free).toBe(false);
  });
});
