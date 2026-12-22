// RLS suite: thread_share (Shared Threads, ADR 0014), as ping_app with raw SQL and no server
// code.
//
// A Staff member sees every share in the Channels they can read. In a Public channel they may
// add themself, or, when they can respond there (or are an Admin editing a post), someone
// else who isn't a member. They remove their own, those they added, those in a Thread they
// started, and as an Admin or Channel admin any. Nobody updates one.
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

const pingNewlyShared = async (query: Query, threadId: string) =>
  (await query<{ n: number }>('select public.ping_newly_shared($1) as n', [threadId])).rows[0]?.n;

const join = (channelId: string, staffId: string) =>
  asOwner((query) =>
    query('insert into channel_member (channel_id, staff_id) values ($1, $2)', [
      channelId,
      staffId,
    ]),
  );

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
  it('shows a Public channel’s shares to everyone', async () => {
    const { guest, member, thread } = await sharedThread();
    const outsider = await createStaffMember();
    for (const { id } of [guest, member, outsider]) {
      await asPingApp(id, async (query) => {
        expect(await seesShare(query, thread.id)).toBe(true);
      });
    }
  });

  it('shows a Private channel’s shares to its members', async () => {
    const { member, thread } = await sharedThread({ visibility: 'private' });
    await asPingApp(member.id, async (query) => {
      expect(await seesShare(query, thread.id)).toBe(true);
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
    const threadIds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const { thread } = await sharedThread();
      await insertThreadShare({ thread, staffId: guest.id });
      threadIds.push(thread.id);
    }
    await asPingApp(guest.id, async (query) => {
      const result = await query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
        `explain (analyze, verbose, format json)
           select thread_id from thread_share where thread_id = any($1)`,
        [threadIds],
      );
      const root = result.rows[0]?.['QUERY PLAN'][0]?.Plan;
      if (!root) throw new Error('no plan');
      expect(root['Actual Rows']).toBe(8);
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

  it('lets anyone add themself to any Thread there, one they started earlier included', async () => {
    const { outsider, member, channel } = await channelFor();
    for (const authorId of [outsider.id, member.id]) {
      const thread = await insertThread({ channelId: channel.id, authorId });
      await asPingApp(outsider.id, async (query) => {
        await share(query, { channelId: channel.id, threadId: thread.id, staffId: outsider.id });
        expect(await seesShare(query, thread.id)).toBe(true);
      });
    }
  });

  it('lets a member, and someone it’s shared with, add someone else', async () => {
    const { guest, member, channel, thread } = await sharedThread();
    const other = await createStaffMember();
    for (const actor of [member, guest]) {
      await asPingApp(actor.id, async (query) => {
        const result = await share(query, {
          channelId: channel.id,
          threadId: thread.id,
          staffId: other.id,
          sharedBy: actor.id,
        });
        expect(result.rowCount).toBe(1);
      });
    }
  });

  it('lets someone starting a Thread add others once it’s shared with them', async () => {
    const { outsider, channel } = await channelFor();
    const other = await createStaffMember();
    await asPingApp(outsider.id, async (query) => {
      const threadId = await startThread(query, channel.id);
      await share(query, { channelId: channel.id, threadId, staffId: outsider.id });
      const added = { channelId: channel.id, threadId, staffId: other.id, sharedBy: outsider.id };
      expect((await share(query, added)).rowCount).toBe(1);
    });
  });

  it.each(['member', 'admin'] as const)(
    'refuses a %s outside the Channel and Thread adding someone else',
    async (role) => {
      const { channel, thread } = await sharedThread();
      const [outsider, other] = [await createStaffMember({ role }), await createStaffMember()];
      await asPingApp(outsider.id, (query) =>
        expect(
          share(query, {
            channelId: channel.id,
            threadId: thread.id,
            staffId: other.id,
            sharedBy: outsider.id,
          }),
        ).rejects.toMatchObject({ code: '42501' }),
      );
    },
  );

  it('refuses someone it’s shared with adding people to the Channel’s other Threads', async () => {
    const { guest, member, channel } = await sharedThread();
    const other = await createStaffMember();
    const thread = await insertThread({ channelId: channel.id, authorId: member.id });
    await asPingApp(guest.id, (query) =>
      expect(
        share(query, {
          channelId: channel.id,
          threadId: thread.id,
          staffId: other.id,
          sharedBy: guest.id,
        }),
      ).rejects.toMatchObject({ code: '42501' }),
    );
  });

  describe('by an Admin outside the Channel and Thread', () => {
    /** Edits the Thread, or a Thread Response in it, as the acting Staff member. */
    const edit = (query: Query, table: 'thread' | 'thread_response', id: string) =>
      query(
        `update ${table} set edited_at = now(), edited_by = current_setting('app.staff_id')::uuid
          where id = $1`,
        [id],
      );

    async function adminEdit(role: 'admin' | 'member' = 'admin') {
      const { member, channel, thread } = await sharedThread();
      const [admin, other] = [await createStaffMember({ role }), await createStaffMember()];
      const response = await insertThreadResponse({
        threadId: thread.id,
        channelId: channel.id,
        authorId: member.id,
      });
      const added = {
        channelId: channel.id,
        threadId: thread.id,
        staffId: other.id,
        sharedBy: admin.id,
      };
      return { admin, member, channel, thread, response, added };
    }

    it('allows adding someone in the transaction that edits a post there', async () => {
      const { admin, thread, response, added } = await adminEdit();
      for (const [table, id] of [
        ['thread', thread.id],
        ['thread_response', response.id],
      ] as const) {
        await asPingApp(admin.id, async (query) => {
          await edit(query, table, id);
          expect((await share(query, added)).rowCount).toBe(1);
        });
      }
    });

    it('refuses it after an edit in another Thread, or an earlier one', async () => {
      const { admin, member, channel, thread, added } = await adminEdit();
      const other = await insertThread({ channelId: channel.id, authorId: member.id });
      await asPingApp(admin.id, async (query) => {
        await edit(query, 'thread', other.id);
        await expect(share(query, added)).rejects.toMatchObject({ code: '42501' });
      });
      await asOwner((query) =>
        query(`update thread set edited_at = now(), edited_by = $1 where id = $2`, [
          admin.id,
          thread.id,
        ]),
      );
      await asPingApp(admin.id, (query) =>
        expect(share(query, added)).rejects.toMatchObject({ code: '42501' }),
      );
    });

    it('refuses an author who isn’t an Admin, editing their own post', async () => {
      const { admin: author, channel, added } = await adminEdit('member');
      const own = await insertThread({ channelId: channel.id, authorId: author.id });
      await asPingApp(author.id, async (query) => {
        await edit(query, 'thread', own.id);
        await expect(share(query, { ...added, threadId: own.id })).rejects.toMatchObject({
          code: '42501',
        });
      });
    });
  });

  it('refuses to share in someone else’s name, or with another time', async () => {
    const { guest, member, channel, thread } = await sharedThread();
    const other = await createStaffMember();
    const added = { channelId: channel.id, threadId: thread.id, staffId: other.id };
    await asPingApp(guest.id, (query) =>
      expect(share(query, { ...added, sharedBy: member.id })).rejects.toMatchObject({
        code: '42501',
      }),
    );
    await asPingApp(guest.id, (query) =>
      expect(
        query(
          `insert into thread_share (thread_id, channel_id, staff_id, shared_by, shared_at)
           values ($1, $2, $3, $4, now() - interval '1 day')`,
          [thread.id, channel.id, other.id, guest.id],
        ),
      ).rejects.toMatchObject({ code: '42501' }),
    );
  });

  it.each([
    ['an Invited', { invited: true }],
    ['a Deactivated', { deactivated: true }],
  ] as const)('refuses %s person', async (_name, state) => {
    const { member, channel, thread } = await sharedThread();
    const target = await createStaffMember(state);
    await asPingApp(member.id, (query) =>
      expect(
        share(query, {
          channelId: channel.id,
          threadId: thread.id,
          staffId: target.id,
          sharedBy: member.id,
        }),
      ).rejects.toMatchObject({ code: '42501' }),
    );
  });

  it('refuses a Channel member: they need no share', async () => {
    const { guest, member, channel, thread } = await sharedThread();
    await asPingApp(guest.id, (query) =>
      expect(
        share(query, {
          channelId: channel.id,
          threadId: thread.id,
          staffId: member.id,
          sharedBy: guest.id,
        }),
      ).rejects.toMatchObject({ code: '42501' }),
    );
  });

  it('refuses a member adding someone else in a Private channel', async () => {
    const { outsider, member, channel } = await channelFor('private');
    const thread = await insertThread({ channelId: channel.id, authorId: member.id });
    await asPingApp(member.id, (query) =>
      expect(
        share(query, {
          channelId: channel.id,
          threadId: thread.id,
          staffId: outsider.id,
          sharedBy: member.id,
        }),
      ).rejects.toMatchObject({ code: '42501' }),
    );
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

  /**
   * A Thread by someone outside its Public channel, shared by a plain member with `guest`.
   * Everyone who may or may not remove that share.
   */
  async function removers(visibility: 'public' | 'private' = 'public') {
    const [channelAdmin, sharer, member, author, guest, outsider] = await Promise.all(
      Array.from({ length: 6 }, () => createStaffMember()),
    );
    const admin = await createStaffMember({ role: 'admin' });
    if (!channelAdmin || !sharer || !member || !author || !guest || !outsider) throw new Error();
    const channel = await insertChannel({
      visibility,
      members: [
        { staffId: channelAdmin.id, channelAdmin: true },
        { staffId: sharer.id },
        { staffId: member.id },
      ],
    });
    const thread = await insertThread({ channelId: channel.id, authorId: author.id });
    await insertThreadShare({ thread, staffId: guest.id, sharedBy: sharer.id });
    const removedBy = (staffId: string | null) =>
      asPingApp(
        staffId,
        async (query) =>
          (await query('delete from thread_share where thread_id = $1', [thread.id])).rowCount,
      );
    return { channelAdmin, sharer, member, author, guest, outsider, admin, removedBy };
  }

  it('lets an Admin, a Channel admin, who started the Thread and who shared it remove someone', async () => {
    const { admin, channelAdmin, author, sharer, removedBy } = await removers();
    for (const { id } of [admin, channelAdmin, author, sharer]) {
      expect(await removedBy(id)).toBe(1);
    }
  });

  it('removes nothing for another member, an outsider, or when app.staff_id is unset', async () => {
    const { member, outsider, removedBy } = await removers();
    for (const id of [member.id, outsider.id, null]) expect(await removedBy(id)).toBe(0);
  });

  it('removes nothing in a Private channel the Admin or the author isn’t in', async () => {
    const { admin, author, removedBy } = await removers('private');
    for (const { id } of [admin, author]) expect(await removedBy(id)).toBe(0);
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
    await join(channel.id, reactor.id);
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

describe('ping_newly_shared', () => {
  it('Pings the person just added, and counts a Ping they already have up', async () => {
    const { member, channel, thread } = await sharedThread();
    const other = await createStaffMember();
    await asPingApp(member.id, async (query) => {
      const responseId = await sendResponse(query, channel.id, thread.id);
      await fanOut(query, thread.id, responseId);
      await share(query, {
        channelId: channel.id,
        threadId: thread.id,
        staffId: other.id,
        sharedBy: member.id,
      });
      expect(await pingNewlyShared(query, thread.id)).toBe(1);
      expect(await pingNewlyShared(query, thread.id)).toBe(1);
      expect(await countOf(query, other.id, thread.id)).toBe(2);
    });
  });

  it('Pings nobody who adds themself, and nobody added earlier', async () => {
    const { guest, channel, thread } = await sharedThread();
    const outsider = await createStaffMember();
    await asPingApp(outsider.id, async (query) => {
      await share(query, { channelId: channel.id, threadId: thread.id, staffId: outsider.id });
      expect(await pingNewlyShared(query, thread.id)).toBe(0);
      expect(await countOf(query, guest.id, thread.id)).toBeUndefined();
    });
  });

  it('can’t be steered by someone who added nobody, nor when app.staff_id is unset', async () => {
    const { guest, member, channel, thread } = await sharedThread();
    const other = await createStaffMember();
    await asPingApp(member.id, async (query) => {
      await share(query, {
        channelId: channel.id,
        threadId: thread.id,
        staffId: other.id,
        sharedBy: member.id,
      });
      for (const staffId of [guest.id, null]) {
        await actAs(query, staffId);
        expect(await pingNewlyShared(query, thread.id)).toBe(0);
      }
    });
  });

  it('skips someone who joined the Channel, or was Deactivated, since', async () => {
    const { member, channel, thread } = await sharedThread();
    const [joined, gone] = [await createStaffMember(), await createStaffMember()];
    await asOwner(async (query) => {
      await query('begin');
      await actAs(query, member.id);
      for (const staffId of [joined.id, gone.id]) {
        await share(query, {
          channelId: channel.id,
          threadId: thread.id,
          staffId,
          sharedBy: member.id,
        });
      }
      await query('insert into channel_member (channel_id, staff_id) values ($1, $2)', [
        channel.id,
        joined.id,
      ]);
      await query(
        'update staff_member set deactivated_at = now(), deactivated_by = $2 where id = $1',
        [gone.id, member.id],
      );
      expect(await pingNewlyShared(query, thread.id)).toBe(0);
      await query('rollback');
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
