// RLS suite: Thread numbers (#217, ADR 0013), as ping_app with raw SQL and no server code.
//
// The thread_assign_number trigger gives every new Thread the next number in its Channel by
// bumping channel.last_thread_number. ping_app can't choose a number, change one, or move
// the counter. Committed starts, the gap a deleted Thread leaves and concurrent starts are in
// features/thread/routes.int.test.ts, since each case here is rolled back.
import { describe, expect, it } from 'vitest';
import {
  asPingApp,
  createStaffMember,
  insertChannel,
  insertThread,
  type Query,
} from '../../db/test-support';

const BODY = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] });

const start = async (query: Query, channelId: string, authorId: string) =>
  (
    await query<{ number: number }>(
      `insert into thread (channel_id, author_id, title, body, body_text)
       values ($1, $2, 'Hello', $3, '') returning number`,
      [channelId, authorId, BODY],
    )
  ).rows[0]?.number;

async function memberChannel() {
  const member = await createStaffMember();
  const channel = await insertChannel({ members: [{ staffId: member.id, channelAdmin: true }] });
  return { member, channel };
}

describe('thread number on INSERT', () => {
  it('numbers each Channel’s Threads 1, 2, 3…, separately from other Channels', async () => {
    const { member, channel } = await memberChannel();
    const other = await insertChannel({ members: [{ staffId: member.id }] });
    await asPingApp(member.id, async (query) => {
      expect(await start(query, channel.id, member.id)).toBe(1);
      expect(await start(query, channel.id, member.id)).toBe(2);
      expect(await start(query, other.id, member.id)).toBe(1);
      expect(await start(query, channel.id, member.id)).toBe(3);
    });
  });

  it('carries on from Threads already in the Channel', async () => {
    const { member, channel } = await memberChannel();
    await insertThread({ channelId: channel.id, authorId: member.id });
    await insertThread({ channelId: channel.id, authorId: member.id });
    await asPingApp(member.id, async (query) => {
      expect(await start(query, channel.id, member.id)).toBe(3);
    });
  });

  it('ignores a number the insert supplies: the database always chooses it', async () => {
    const { member, channel } = await memberChannel();
    await asPingApp(member.id, async (query) => {
      const result = await query<{ number: number }>(
        `insert into thread (channel_id, author_id, title, body, body_text, number)
         values ($1, $2, 'Hello', $3, '', 999) returning number`,
        [channel.id, member.id, BODY],
      );
      expect(result.rows[0]?.number).toBe(1);
    });
  });

  it('numbers System threads too', async () => {
    const { member, channel } = await memberChannel();
    await insertThread({ channelId: channel.id, authorId: member.id });
    await asPingApp(member.id, async (query) => {
      const numberOf = async (systemThread: Promise<{ rows: { id: string | null }[] }>) => {
        const id = (await systemThread).rows[0]?.id;
        return (await query<{ number: number }>('select number from thread where id = $1', [id]))
          .rows[0]?.number;
      };
      expect(
        await numberOf(
          query<{ id: string | null }>('select public.archive_channel($1) as id', [channel.id]),
        ),
      ).toBe(2);
      expect(
        await numberOf(
          query<{ id: string | null }>('select public.unarchive_channel($1) as id', [channel.id]),
        ),
      ).toBe(3);
    });
  });

  it('leaves no gap when the insert is refused and rolled back', async () => {
    const { member, channel } = await memberChannel();
    await asPingApp(member.id, async (query) => {
      await query('savepoint refused');
      await expect(
        query(
          `insert into thread (channel_id, author_id, is_system, system_kind, system_payload, title, body, body_text)
           values ($1, null, true, 'channel_archived', '{}', 'Archived', $2, '')`,
          [channel.id, BODY],
        ),
      ).rejects.toThrow(/row-level security/);
      await query('rollback to savepoint refused');
      expect(await start(query, channel.id, member.id)).toBe(1);
    });
  });
});

describe('thread number on UPDATE', () => {
  it('refuses changing a Thread’s number, even on a Thread the Staff member may edit', async () => {
    const { member, channel } = await memberChannel();
    const thread = await insertThread({ channelId: channel.id, authorId: member.id });
    await asPingApp(member.id, async (query) => {
      await expect(
        query('update thread set number = 7 where id = $1', [thread.id]),
      ).rejects.toThrow(/permission denied/);
    });
  });

  it('refuses moving a Channel’s counter', async () => {
    const { member, channel } = await memberChannel();
    await asPingApp(member.id, async (query) => {
      await expect(
        query('update channel set last_thread_number = 0 where id = $1', [channel.id]),
      ).rejects.toThrow(/permission denied/);
    });
  });

  it('refuses calling the trigger function directly', async () => {
    const { member } = await memberChannel();
    await asPingApp(member.id, async (query) => {
      await expect(query('select public.thread_assign_number()')).rejects.toThrow(
        /permission denied|trigger functions can only be called as triggers/,
      );
    });
  });
});
