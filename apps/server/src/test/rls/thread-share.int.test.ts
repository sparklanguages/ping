// RLS suite: thread_share (Shared Threads, ADR 0014), as ping_app with raw SQL and no server
// code.
//
// A Staff member sees and removes only their own shares, in Channels they can read. The only
// one ping_app may add is the actor's own, on a Thread they're starting in a Public channel
// they aren't in. Nobody updates one. Other people's rows go only through
// clean_up_lost_access, when the Channel turns Private.
import { describe, expect, it } from 'vitest';
import {
  asOwner,
  asPingApp,
  asPingReader,
  createStaffMember,
  insertChannel,
  insertReaction,
  insertThread,
  insertThreadResponse,
  insertThreadShare,
  type Query,
} from '../../db/test-support';

type PlanNode = {
  'Parent Relationship'?: string;
  'Actual Loops': number;
  'Actual Rows': number;
  Plans?: PlanNode[];
};
const planNodes = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(planNodes)];

const emptyDoc = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] });

const actAs = (query: Query, staffId: string | null) =>
  query(`select set_config('app.staff_id', $1, true)`, [staffId ?? '']);

/** Starts a Thread as the acting Staff member, in this case's transaction. */
const startThread = async (query: Query, channelId: string): Promise<string> => {
  const result = await query<{ id: string }>(
    `insert into thread (channel_id, author_id, title, body, body_text)
     values ($1, current_setting('app.staff_id')::uuid, 'Hello', $2, 'hi') returning id`,
    [channelId, emptyDoc],
  );
  const row = result.rows[0];
  if (!row) throw new Error('no thread');
  return row.id;
};

const sendResponse = async (query: Query, channelId: string, threadId: string) => {
  const result = await query<{ id: string }>(
    `insert into thread_response (thread_id, channel_id, author_id, body, body_text)
     values ($1, $2, current_setting('app.staff_id')::uuid, $3, 'hi') returning id`,
    [threadId, channelId, emptyDoc],
  );
  const row = result.rows[0];
  if (!row) throw new Error('no thread response');
  return row.id;
};

const share = (
  query: Query,
  row: { channelId: string; threadId: string; staffId: string; sharedBy?: string },
) =>
  query(
    'insert into thread_share (thread_id, channel_id, staff_id, shared_by) values ($1, $2, $3, $4)',
    [row.threadId, row.channelId, row.staffId, row.sharedBy ?? row.staffId],
  );

const react = (
  query: Query,
  target: { channelId: string; threadId?: string; responseId?: string },
) =>
  query(
    `insert into reaction (channel_id, thread_id, thread_response_id, staff_id, emoji)
     values ($1, $2, $3, current_setting('app.staff_id')::uuid, '👍')`,
    [target.channelId, target.threadId ?? null, target.responseId ?? null],
  );

const fanOut = async (query: Query, threadId: string, responseId?: string) =>
  (
    await query<{ n: number }>('select public.fan_out_pings($1, $2) as n', [
      threadId,
      responseId ?? null,
    ])
  ).rows[0]?.n;

/** `staffId`'s Ping count on the Thread, or undefined with no Ping. Switches the actor to them. */
const countOf = async (query: Query, staffId: string, threadId: string) => {
  await actAs(query, staffId);
  const { rows } = await query<{ count: number }>('select count from ping where thread_id = $1', [
    threadId,
  ]);
  return rows[0]?.count;
};

const seesShare = async (query: Query, threadId: string) =>
  (await query('select 1 from thread_share where thread_id = $1', [threadId])).rowCount === 1;

/** Whether the Staff member's share is still stored, whoever can see it. */
const isStored = (staffId: string, threadId: string) =>
  asOwner(
    async (query) =>
      (
        await query('select 1 from thread_share where staff_id = $1 and thread_id = $2', [
          staffId,
          threadId,
        ])
      ).rowCount === 1,
  );

/**
 * A Channel with a member who started a Thread in it, and `guest`, who isn't a member
 * unless the case says so and has the Thread shared with them.
 */
async function sharedThread(
  options: {
    visibility?: 'public' | 'private';
    guestIsMember?: boolean;
    guestDeactivated?: boolean;
    guestRole?: 'admin' | 'member';
  } = {},
) {
  const guest = await createStaffMember({
    deactivated: options.guestDeactivated,
    role: options.guestRole,
  });
  const member = await createStaffMember();
  const channel = await insertChannel({
    visibility: options.visibility ?? 'public',
    members: [
      { staffId: member.id, channelAdmin: true },
      ...(options.guestIsMember ? [{ staffId: guest.id }] : []),
    ],
  });
  const thread = await insertThread({ channelId: channel.id, authorId: member.id });
  await insertThreadShare({ thread, staffId: guest.id, sharedBy: member.id });
  return { guest, member, channel, thread };
}

describe('thread_share SELECT', () => {
  it('shows a Staff member their own share and nobody else’s', async () => {
    const { guest, member, thread } = await sharedThread();
    await asPingApp(guest.id, async (query) => {
      expect(await seesShare(query, thread.id)).toBe(true);
    });
    await asPingApp(member.id, async (query) => {
      expect(await seesShare(query, thread.id)).toBe(false);
    });
  });

  it.each(['member', 'admin'] as const)(
    'hides a Private channel’s share from a %s who isn’t in it',
    async (guestRole) => {
      const { guest, thread } = await sharedThread({ visibility: 'private', guestRole });
      await asPingApp(guest.id, async (query) => {
        expect(await seesShare(query, thread.id)).toBe(false);
      });
    },
  );

  it('shows nothing to a Deactivated Staff member, or when app.staff_id is unset', async () => {
    const { guest, thread } = await sharedThread({ guestDeactivated: true });
    for (const staffId of [guest.id, null]) {
      await asPingApp(staffId, async (query) => {
        expect(await seesShare(query, thread.id)).toBe(false);
      });
    }
  });

  it('evaluates the membership helper once per statement, not once per row', async () => {
    const guest = await createStaffMember();
    for (let i = 0; i < 4; i++) {
      const { thread } = await sharedThread();
      await insertThreadShare({ thread, staffId: guest.id });
    }
    await asPingApp(guest.id, async (query) => {
      const result = await query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
        'explain (analyze, verbose, format json) select thread_id from thread_share',
      );
      const root = result.rows[0]?.['QUERY PLAN'][0]?.Plan;
      if (!root) throw new Error('no plan');
      expect(root['Actual Rows']).toBe(4);
      const mentionsHelper = (node: PlanNode) =>
        JSON.stringify({ ...node, Plans: undefined }).includes('current_staff_channel_ids');
      const initPlans = planNodes(root).filter((n) => n['Parent Relationship'] === 'InitPlan');
      const helperPlans = initPlans.filter((n) => planNodes(n).some(mentionsHelper));
      expect(helperPlans.length).toBeGreaterThan(0);
      for (const node of helperPlans.flatMap(planNodes)) {
        expect(node['Actual Loops']).toBe(1);
      }
      const outside = planNodes(root).filter(
        (n) => !initPlans.some((p) => planNodes(p).includes(n)),
      );
      expect(outside.some(mentionsHelper)).toBe(false);
    });
  });

  it('is never granted to ping_reader', async () => {
    const { guest } = await sharedThread();
    await asPingReader(guest.id, (query) =>
      expect(query('select 1 from thread_share')).rejects.toMatchObject({ code: '42501' }),
    );
  });
});

describe('thread_share INSERT', () => {
  /** An outsider and a member of a Channel, with an older Thread of the outsider's in it. */
  async function channelFor(visibility: 'public' | 'private' = 'public') {
    const outsider = await createStaffMember();
    const member = await createStaffMember();
    const channel = await insertChannel({
      visibility,
      members: [{ staffId: member.id, channelAdmin: true }],
    });
    return { outsider, member, channel };
  }

  it('lets someone who isn’t a member share the Thread they’re starting with themself', async () => {
    const { outsider, channel } = await channelFor();
    await asPingApp(outsider.id, async (query) => {
      const threadId = await startThread(query, channel.id);
      await share(query, { channelId: channel.id, threadId, staffId: outsider.id });
      expect(await seesShare(query, threadId)).toBe(true);
    });
  });

  it('refuses a member’s own Thread: a member needs no share', async () => {
    const { member, channel } = await channelFor();
    await asPingApp(member.id, async (query) => {
      const threadId = await startThread(query, channel.id);
      await expect(
        share(query, { channelId: channel.id, threadId, staffId: member.id }),
      ).rejects.toMatchObject({ code: '42501' });
    });
  });

  it('refuses a Thread they started earlier, so removing yourself sticks', async () => {
    const { outsider, channel } = await channelFor();
    const thread = await insertThread({ channelId: channel.id, authorId: outsider.id });
    await asPingApp(outsider.id, (query) =>
      expect(
        share(query, { channelId: channel.id, threadId: thread.id, staffId: outsider.id }),
      ).rejects.toMatchObject({ code: '42501' }),
    );
  });

  it('refuses someone else’s Thread', async () => {
    const { outsider, member, channel } = await channelFor();
    const thread = await insertThread({ channelId: channel.id, authorId: member.id });
    await asPingApp(outsider.id, (query) =>
      expect(
        share(query, { channelId: channel.id, threadId: thread.id, staffId: outsider.id }),
      ).rejects.toMatchObject({ code: '42501' }),
    );
  });

  it('refuses to share with someone else, or in someone else’s name', async () => {
    const { outsider, member, channel } = await channelFor();
    const other = await createStaffMember();
    for (const people of [
      { staffId: other.id, sharedBy: outsider.id },
      { staffId: outsider.id, sharedBy: member.id },
    ]) {
      await asPingApp(outsider.id, async (query) => {
        const threadId = await startThread(query, channel.id);
        await expect(
          share(query, { channelId: channel.id, threadId, ...people }),
        ).rejects.toMatchObject({ code: '42501' });
      });
    }
  });

  it('refuses a Private channel, and an unset app.staff_id', async () => {
    const { outsider, member, channel } = await channelFor('private');
    const thread = await insertThread({ channelId: channel.id, authorId: member.id });
    for (const staffId of [outsider.id, member.id, null]) {
      await asPingApp(staffId, (query) =>
        expect(
          share(query, {
            channelId: channel.id,
            threadId: thread.id,
            staffId: staffId ?? outsider.id,
          }),
        ).rejects.toMatchObject({ code: '42501' }),
      );
    }
  });
});

describe('thread_share UPDATE and DELETE', () => {
  it('refuses to update a share, even your own', async () => {
    const { guest, thread } = await sharedThread();
    await asPingApp(guest.id, (query) =>
      expect(
        query('update thread_share set shared_at = now() where thread_id = $1', [thread.id]),
      ).rejects.toMatchObject({ code: '42501' }),
    );
  });

  it('removes the Staff member’s own share', async () => {
    const { guest, thread } = await sharedThread();
    await asPingApp(guest.id, async (query) => {
      const result = await query('delete from thread_share where thread_id = $1', [thread.id]);
      expect(result.rowCount).toBe(1);
    });
  });

  it('removes nobody else’s, and nothing when app.staff_id is unset', async () => {
    const { member, thread } = await sharedThread();
    const admin = await createStaffMember({ role: 'admin' });
    for (const staffId of [member.id, admin.id, null]) {
      await asPingApp(staffId, async (query) => {
        const result = await query('delete from thread_share where thread_id = $1', [thread.id]);
        expect(result.rowCount).toBe(0);
      });
    }
  });

  it('goes with its Thread when the Thread is deleted', async () => {
    const { guest, thread } = await sharedThread();
    await asOwner((query) => query('delete from thread where id = $1', [thread.id]));
    expect(await isStored(guest.id, thread.id)).toBe(false);
  });
});

describe('reactions in a Shared Thread', () => {
  it('lets the person it’s shared with react to it and to its Thread Responses', async () => {
    const { guest, member, channel, thread } = await sharedThread();
    const response = await insertThreadResponse({
      threadId: thread.id,
      channelId: channel.id,
      authorId: member.id,
    });
    await asPingApp(guest.id, async (query) => {
      const onThread = await react(query, { channelId: channel.id, threadId: thread.id });
      const onResponse = await react(query, { channelId: channel.id, responseId: response.id });
      expect([onThread.rowCount, onResponse.rowCount]).toEqual([1, 1]);
    });
  });

  it('refuses the Channel’s other Threads and their Thread Responses', async () => {
    const { guest, member, channel } = await sharedThread();
    const other = await insertThread({ channelId: channel.id, authorId: member.id });
    const response = await insertThreadResponse({
      threadId: other.id,
      channelId: channel.id,
      authorId: member.id,
    });
    for (const target of [{ threadId: other.id }, { responseId: response.id }]) {
      await asPingApp(guest.id, (query) =>
        expect(react(query, { channelId: channel.id, ...target })).rejects.toMatchObject({
          code: '42501',
        }),
      );
    }
  });

  it('refuses a share left in a Private channel', async () => {
    const { guest, channel, thread } = await sharedThread({ visibility: 'private' });
    await asPingApp(guest.id, (query) =>
      expect(react(query, { channelId: channel.id, threadId: thread.id })).rejects.toMatchObject({
        code: '42501',
      }),
    );
  });

  it('Pings the author for a reaction by the person it’s shared with', async () => {
    const { guest, member, channel, thread } = await sharedThread();
    await asPingApp(guest.id, async (query) => {
      await react(query, { channelId: channel.id, threadId: thread.id });
      expect(await fanOut(query, thread.id)).toBe(1);
      expect(await countOf(query, member.id, thread.id)).toBe(1);
    });
  });

  it('does not Ping the people it’s shared with for a reaction', async () => {
    const { guest, channel, thread } = await sharedThread();
    const reactor = await createStaffMember();
    await asOwner((query) =>
      query('insert into channel_member (channel_id, staff_id) values ($1, $2)', [
        channel.id,
        reactor.id,
      ]),
    );
    await asPingApp(reactor.id, async (query) => {
      await react(query, { channelId: channel.id, threadId: thread.id });
      expect(await fanOut(query, thread.id)).toBe(1);
      expect(await countOf(query, guest.id, thread.id)).toBeUndefined();
    });
  });

  it('Pings no one for an unshared person’s old reaction', async () => {
    const { guest, channel, thread } = await sharedThread();
    await insertReaction({ channelId: channel.id, threadId: thread.id, staffId: guest.id });
    await asPingApp(guest.id, async (query) => {
      expect(await fanOut(query, thread.id)).toBe(0);
    });
  });
});

describe('fan_out_pings and Shared Threads', () => {
  it('Pings every member for a Thread started by someone who isn’t one', async () => {
    const { member, channel } = await sharedThread();
    const outsider = await createStaffMember();
    await asPingApp(outsider.id, async (query) => {
      const threadId = await startThread(query, channel.id);
      await share(query, { channelId: channel.id, threadId, staffId: outsider.id });
      expect(await fanOut(query, threadId)).toBe(1);
      expect(await countOf(query, member.id, threadId)).toBe(1);
    });
  });

  it('Pings the members and everyone it’s shared with for each Thread Response, but not its sender', async () => {
    const { guest, member, channel, thread } = await sharedThread();
    const sender = await createStaffMember();
    await insertThreadShare({ thread, staffId: sender.id, sharedBy: member.id });
    await asPingApp(sender.id, async (query) => {
      const responseId = await sendResponse(query, channel.id, thread.id);
      expect(await fanOut(query, thread.id, responseId)).toBe(2);
      expect(await countOf(query, guest.id, thread.id)).toBe(1);
      expect(await countOf(query, member.id, thread.id)).toBe(1);
      expect(await countOf(query, sender.id, thread.id)).toBeUndefined();
    });
  });

  it('Pings a member with a share left from before they joined once', async () => {
    const { guest, member, channel, thread } = await sharedThread({ guestIsMember: true });
    await asPingApp(member.id, async (query) => {
      const responseId = await sendResponse(query, channel.id, thread.id);
      expect(await fanOut(query, thread.id, responseId)).toBe(1);
      expect(await countOf(query, guest.id, thread.id)).toBe(1);
    });
  });

  it('Pings no one it’s shared with about the Channel’s other Threads', async () => {
    const { guest, member, channel } = await sharedThread();
    await asPingApp(member.id, async (query) => {
      const threadId = await startThread(query, channel.id);
      const responseId = await sendResponse(query, channel.id, threadId);
      expect(await fanOut(query, threadId)).toBe(0);
      expect(await fanOut(query, threadId, responseId)).toBe(0);
      expect(await countOf(query, guest.id, threadId)).toBeUndefined();
    });
  });

  it.each([
    ['Deactivated', { guestDeactivated: true }],
    ['left with a share in a Private channel', { visibility: 'private' }],
  ] as const)('skips someone %s', async (_name, options) => {
    const { member, channel, thread } = await sharedThread(options);
    await asPingApp(member.id, async (query) => {
      const responseId = await sendResponse(query, channel.id, thread.id);
      expect(await fanOut(query, thread.id, responseId)).toBe(0);
    });
  });

  it('does nothing for a Thread Response by someone who isn’t a member and has no share', async () => {
    const { channel, thread } = await sharedThread();
    const outsider = await createStaffMember();
    await asPingApp(outsider.id, async (query) => {
      const responseId = await sendResponse(query, channel.id, thread.id);
      expect(await fanOut(query, thread.id, responseId)).toBe(0);
    });
  });
});

describe('what happens to a share when access changes', () => {
  const cleanUpAs = (
    actorId: string,
    channelId: string,
    change: (query: Query) => Promise<unknown>,
  ) =>
    asOwner(async (query) => {
      await query('begin');
      await actAs(query, actorId);
      await change(query);
      await query('select public.clean_up_lost_access($1)', [channelId]);
      await query('commit');
    });

  it('goes when the Channel turns Private, except for its members', async () => {
    const { guest, member, channel, thread } = await sharedThread();
    const joined = await createStaffMember();
    await insertThreadShare({ thread, staffId: joined.id, sharedBy: member.id });
    await cleanUpAs(member.id, channel.id, async (query) => {
      await query('insert into channel_member (channel_id, staff_id) values ($1, $2)', [
        channel.id,
        joined.id,
      ]);
      await query(`update channel set visibility = 'private' where id = $1`, [channel.id]);
    });
    expect(await isStored(guest.id, thread.id)).toBe(false);
    expect(await isStored(joined.id, thread.id)).toBe(true);
  });

  it('stays when someone leaves a Public channel, theirs included', async () => {
    const { guest, channel, thread } = await sharedThread({ guestIsMember: true });
    await cleanUpAs(guest.id, channel.id, (query) =>
      query('delete from channel_member where channel_id = $1 and staff_id = $2', [
        channel.id,
        guest.id,
      ]),
    );
    expect(await isStored(guest.id, thread.id)).toBe(true);
  });

  it('stays through Deactivation', async () => {
    const { guest, thread } = await sharedThread();
    const admin = await createStaffMember({ role: 'admin' });
    await asOwner(async (query) => {
      await query('begin');
      await actAs(query, admin.id);
      await query(
        'update staff_member set deactivated_at = now(), deactivated_by = $2 where id = $1',
        [guest.id, admin.id],
      );
      await query('select * from public.deactivate_staff_member($1)', [guest.id]);
      await query('commit');
    });
    expect(await isStored(guest.id, thread.id)).toBe(true);
  });
});
