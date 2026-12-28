// RLS suite: a company Admin reading a Private channel they aren't in (ADR 0015), as ping_app
// with raw SQL and no server code.
//
// open_private_channel records the opening and opens that one Channel for the transaction. So
// these cases ask: does an Admin read nothing before it, only that Channel after it, and
// nothing in the next transaction? Can anyone else use it? And does it ever let a write through?
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  asOwner,
  asPingApp,
  asPingReader,
  createStaffMember,
  insertAttachment,
  insertChannel,
  insertMention,
  insertReaction,
  insertThread,
  insertThreadResponse,
  insertThreadShare,
  type Query,
} from '../../db/test-support';

const RLS = { code: '42501' };
const emptyDoc = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] });

type PlanNode = {
  'Parent Relationship'?: string;
  'Actual Loops': number;
  'Actual Rows': number;
  Plans?: PlanNode[];
};
const planNodes = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(planNodes)];

/** A Private channel with one of everything in it, and an Admin who isn't a member. */
async function privateChannel(options: { archived?: boolean; author?: string } = {}) {
  const admin = await createStaffMember({ role: 'admin' });
  const member = await createStaffMember();
  const outsider = await createStaffMember();
  const channel = await insertChannel({
    visibility: 'private',
    archived: options.archived ?? false,
    members: [{ staffId: member.id, channelAdmin: true }],
  });
  const authorId = options.author ?? member.id;
  const thread = await insertThread({ channelId: channel.id, authorId });
  const on = { channelId: channel.id, threadId: thread.id };
  const response = await insertThreadResponse({ ...on, authorId });
  await insertReaction({ ...on, staffId: member.id });
  await insertMention({ ...on, staffId: member.id });
  const file = await insertAttachment({ ...on, uploaderId: authorId });
  await insertThreadShare({ thread, staffId: outsider.id, sharedBy: member.id });
  await asOwner((query) =>
    query(`insert into ping (staff_id, thread_id, channel_id) values ($1, $2, $3)`, [
      member.id,
      thread.id,
      channel.id,
    ]),
  );
  // Rows of the Admin's own there, which losing access normally clears.
  await asOwner(async (query) => {
    const own = [admin.id, channel.id];
    await query('insert into ping (staff_id, channel_id, thread_id) values ($1, $2, $3)', [
      ...own,
      thread.id,
    ]);
    await query('insert into saved_thread (staff_id, channel_id, thread_id) values ($1, $2, $3)', [
      ...own,
      thread.id,
    ]);
    await query(
      'insert into saved_thread_response (staff_id, channel_id, thread_response_id) values ($1, $2, $3)',
      [...own, response.id],
    );
  });
  return { admin, member, outsider, channel, thread, response, file };
}

const TABLES = [
  'channel_member',
  'thread',
  'thread_response',
  'reaction',
  'mention',
  'attachment',
  'thread_share',
  'ping',
  'saved_thread',
  'saved_thread_response',
] as const;

/** How many of the Channel's rows the acting Staff member sees, by table. */
async function visible(query: Query, channelId: string) {
  const counts: Record<string, number | null> = {
    channel: (await query('select 1 from channel where id = $1', [channelId])).rowCount,
  };
  for (const table of TABLES) {
    counts[table] = (
      await query(`select 1 from ${table} where channel_id = $1`, [channelId])
    ).rowCount;
  }
  return counts;
}

const NOTHING = Object.fromEntries(['channel', ...TABLES].map((table) => [table, 0]));
const EVERYTHING_BUT_PINGS = {
  ...Object.fromEntries(['channel', ...TABLES].map((table) => [table, 1])),
  ping: 0,
  saved_thread: 0,
  saved_thread_response: 0,
};

const open = async (query: Query, channelId: string) =>
  (
    await query<{ opened: boolean }>('select public.open_private_channel($1) as opened', [
      channelId,
    ])
  ).rows[0]?.opened;

const setOpened = (query: Query, channelId: string) =>
  query(`select set_config('app.opened_channel_id', $1, true)`, [channelId]);

/** Every opening recorded for the Channel, read as the owner. */
const openings = async (channelId: string) =>
  (
    await asOwner((query) =>
      query<{ actor_id: string }>(
        `select actor_id from audit_event
          where kind = 'admin_opened_private_channel' and channel_id = $1`,
        [channelId],
      ),
    )
  ).rows.map((row) => row.actor_id);

/** Opens the Channel as `staffId` and commits, as a request does. */
const openAndCommit = (staffId: string, channelId: string) =>
  asPingApp(staffId, async (query) => {
    const opened = await open(query, channelId);
    await query('commit');
    return opened;
  });

/** Records an opening some time ago, as the owner. */
const recordOpening = (staffId: string, channelId: string, ago: string) =>
  asOwner((query) =>
    query(
      `insert into audit_event (actor_id, kind, channel_id, created_at)
       values ($1, 'admin_opened_private_channel', $2, now() - $3::interval)`,
      [staffId, channelId, ago],
    ),
  );

describe('open_private_channel', () => {
  it.each([false, true])(
    'lets an Admin read nothing before it, and that Channel after it (Archived: %s)',
    async (archived) => {
      const { admin, channel } = await privateChannel({ archived });
      const other = await privateChannel();
      await asPingApp(admin.id, async (query) => {
        expect(await visible(query, channel.id)).toEqual(NOTHING);
        expect(await open(query, channel.id)).toBe(true);
        expect(await visible(query, channel.id)).toEqual(EVERYTHING_BUT_PINGS);
        expect(await visible(query, other.channel.id)).toEqual(NOTHING);
      });
    },
  );

  it('opens it for that transaction only', async () => {
    const { admin, channel } = await privateChannel();
    await asPingApp(admin.id, async (query) => {
      expect(await open(query, channel.id)).toBe(true);
      await query('commit');
      await query('begin');
      await query(`select set_config('app.staff_id', $1, true)`, [admin.id]);
      expect(await visible(query, channel.id)).toEqual(NOTHING);
    });
  });

  it('records it once per Admin and Channel in 24 hours', async () => {
    const { admin, channel } = await privateChannel();
    const otherAdmin = await createStaffMember({ role: 'admin' });
    await openAndCommit(admin.id, channel.id);
    await openAndCommit(admin.id, channel.id);
    expect(await openings(channel.id)).toEqual([admin.id]);
    await openAndCommit(otherAdmin.id, channel.id);
    expect((await openings(channel.id)).sort()).toEqual([admin.id, otherAdmin.id].sort());
  });

  it('records it once when a page asks for everything at the same time', async () => {
    const { admin, channel } = await privateChannel();
    const opened = await Promise.all(
      Array.from({ length: 6 }, () => openAndCommit(admin.id, channel.id)),
    );
    expect(opened).toEqual(Array.from({ length: 6 }, () => true));
    expect(await openings(channel.id)).toEqual([admin.id]);
  });

  it('records it again after 24 hours', async () => {
    const { admin, channel } = await privateChannel();
    await recordOpening(admin.id, channel.id, '25 hours');
    await openAndCommit(admin.id, channel.id);
    expect(await openings(channel.id)).toHaveLength(2);
  });

  it('gives a Member, a Deactivated Admin and nobody nothing, and records nothing', async () => {
    const { channel, outsider } = await privateChannel();
    const stranger = await createStaffMember();
    const deactivated = await createStaffMember({ role: 'admin', deactivated: true });
    for (const staffId of [stranger.id, deactivated.id, randomUUID(), null]) {
      await asPingApp(staffId, async (query) => {
        expect(await open(query, channel.id)).toBe(false);
        expect(await visible(query, channel.id)).toEqual(NOTHING);
        await query('commit');
      });
    }
    // Someone with a Shared Thread there keeps that, and gets no more.
    await asPingApp(outsider.id, async (query) => {
      expect(await open(query, channel.id)).toBe(false);
    });
    expect(await openings(channel.id)).toEqual([]);
  });

  it('does nothing for a member, a Public channel or an unknown one', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const own = await insertChannel({ visibility: 'private', members: [{ staffId: admin.id }] });
    const open_ = await insertChannel();
    for (const channelId of [own.id, open_.id, randomUUID()]) {
      expect(await openAndCommit(admin.id, channelId)).toBe(false);
      expect(await openings(channelId)).toEqual([]);
    }
  });
});

describe('app.opened_channel_id set by hand', () => {
  it('gives an Admin nothing without a record of the last 24 hours', async () => {
    const { admin, channel } = await privateChannel();
    await recordOpening(admin.id, channel.id, '25 hours');
    await recordOpening((await createStaffMember({ role: 'admin' })).id, channel.id, '1 hour');
    await asPingApp(admin.id, async (query) => {
      await setOpened(query, channel.id);
      expect(await visible(query, channel.id)).toEqual(NOTHING);
    });
  });

  it('lets nobody write that record themselves', async () => {
    const { admin, channel } = await privateChannel();
    for (const actorId of [admin.id, null]) {
      await expect(
        asPingApp(admin.id, (query) =>
          query(
            `insert into audit_event (actor_id, kind, channel_id)
             values ($1, 'admin_opened_private_channel', $2)`,
            [actorId, channel.id],
          ),
        ),
      ).rejects.toMatchObject(RLS);
    }
    // Any other record is still theirs to write.
    await asPingApp(admin.id, (query) =>
      query(`insert into audit_event (actor_id, kind) values ($1, 'channel_left')`, [admin.id]),
    );
  });

  it('gives a Member nothing, even with a record from when they were an Admin', async () => {
    const { channel } = await privateChannel();
    const formerAdmin = await createStaffMember({ adminUntil: new Date() });
    await recordOpening(formerAdmin.id, channel.id, '1 hour');
    await asPingApp(formerAdmin.id, async (query) => {
      await setOpened(query, channel.id);
      expect(await visible(query, channel.id)).toEqual(NOTHING);
    });
  });

  it('gives ping_reader nothing, and it can call none of the functions', async () => {
    const { admin, channel, thread, response, file } = await privateChannel();
    await recordOpening(admin.id, channel.id, '1 hour');
    await asPingReader(admin.id, async (query) => {
      await setOpened(query, channel.id);
      for (const [table, id] of [
        ['channel', channel.id],
        ['thread', thread.id],
        ['thread_response', response.id],
        ['attachment', file.id],
      ] as const) {
        expect((await query(`select 1 from ${table} where id = $1`, [id])).rowCount).toBe(0);
      }
    });
    for (const call of [
      `public.open_private_channel('${channel.id}')`,
      `public.open_private_channel_of_attachment('${file.id}')`,
      'public.list_private_channels()',
      'public.current_staff_opened_channel_ids()',
    ]) {
      await expect(
        asPingReader(admin.id, (query) => query(`select ${call}`)),
        call,
      ).rejects.toThrow(/permission denied/);
    }
  });

  it('asks which Channel is open once per statement', async () => {
    const { admin, channel } = await privateChannel();
    for (let i = 0; i < 3; i++) {
      await insertThread({ channelId: channel.id, authorId: admin.id });
    }
    await asPingApp(admin.id, async (query) => {
      await open(query, channel.id);
      const { rows } = await query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
        'explain (analyze, verbose, format json) select id from thread',
      );
      const root = rows[0]?.['QUERY PLAN'][0]?.Plan;
      if (!root) throw new Error('no plan');
      expect(root['Actual Rows']).toBeGreaterThan(1);
      const mentionsHelper = (node: PlanNode) =>
        JSON.stringify({ ...node, Plans: undefined }).includes('current_staff_opened_channel_ids');
      // The helper runs inside InitPlans, once each: one for thread_admin_view, and one for
      // channel_admin_view, because thread's visibility rule reads channel. It's never in a
      // scan's per-row filter.
      const initPlans = planNodes(root).filter((n) => n['Parent Relationship'] === 'InitPlan');
      const helperPlans = initPlans.filter((n) => planNodes(n).some(mentionsHelper));
      expect(helperPlans).toHaveLength(2);
      for (const plan of helperPlans) {
        for (const node of planNodes(plan)) expect(node['Actual Loops']).toBe(1);
      }
      const inInitPlans = new Set(initPlans.flatMap((n) => planNodes(n)));
      const outside = planNodes(root).filter((n) => !inInitPlans.has(n));
      expect(outside.some(mentionsHelper)).toBe(false);
    });
  });
});

describe('writing through the Admin view', () => {
  /** Runs one write in the open Channel, as the Admin, and rolls it back. */
  const writing = (staffId: string, channelId: string, sql: string, values: unknown[]) =>
    asPingApp(staffId, async (query) => {
      expect(await open(query, channelId)).toBe(true);
      return query(sql, values);
    });

  it('refuses every insert', async () => {
    const { admin, member, channel, thread, response, file } = await privateChannel();
    const third = await createStaffMember();
    const inserts: Record<string, [string, unknown[]]> = {
      channel_member: [
        'insert into channel_member (channel_id, staff_id, is_channel_admin) values ($1, $2, true)',
        [channel.id, admin.id],
      ],
      thread: [
        `insert into thread (channel_id, author_id, title, body, body_text)
         values ($1, $2, 'Hello', $3, 'hi')`,
        [channel.id, admin.id, emptyDoc],
      ],
      thread_response: [
        `insert into thread_response (thread_id, channel_id, author_id, body, body_text)
         values ($1, $2, $3, $4, 'hi')`,
        [thread.id, channel.id, admin.id, emptyDoc],
      ],
      reaction: [
        `insert into reaction (channel_id, thread_id, staff_id, emoji) values ($1, $2, $3, '🎉')`,
        [channel.id, thread.id, admin.id],
      ],
      mention: [
        'insert into mention (channel_id, thread_response_id, staff_id) values ($1, $2, $3)',
        [channel.id, response.id, member.id],
      ],
      saved_thread: [
        'insert into saved_thread (staff_id, thread_id, channel_id) values ($1, $2, $3)',
        [admin.id, thread.id, channel.id],
      ],
      saved_thread_response: [
        'insert into saved_thread_response (staff_id, thread_response_id, channel_id) values ($1, $2, $3)',
        [admin.id, response.id, channel.id],
      ],
      'thread_share with themself': [
        'insert into thread_share (thread_id, channel_id, staff_id, shared_by) values ($1, $2, $3, $3)',
        [thread.id, channel.id, admin.id],
      ],
      'thread_share with someone else': [
        'insert into thread_share (thread_id, channel_id, staff_id, shared_by) values ($1, $2, $3, $4)',
        [thread.id, channel.id, third.id, admin.id],
      ],
      pending_file_deletion: [
        'insert into pending_file_deletion (object_key) values ($1)',
        [file.objectKey],
      ],
    };
    for (const [name, [sql, values]] of Object.entries(inserts)) {
      await expect(writing(admin.id, channel.id, sql, values), name).rejects.toMatchObject(RLS);
    }
  });

  it('changes and deletes nothing', async () => {
    const { admin, channel } = await privateChannel();
    const statements = [
      `update channel set name = 'Mine now' where id = $1`,
      'update channel_member set is_channel_admin = false where channel_id = $1',
      `update thread set title = 'Mine now' where channel_id = $1`,
      `update thread_response set body_text = 'Mine now' where channel_id = $1`,
      'update attachment set removed_at = now(), removed_by = current_staff_id() where channel_id = $1',
      'delete from channel_member where channel_id = $1',
      'delete from thread where channel_id = $1',
      'delete from reaction where channel_id = $1',
      'delete from mention where channel_id = $1',
      'delete from thread_share where channel_id = $1',
      'delete from ping where channel_id = $1',
      'delete from saved_thread where channel_id = $1',
      'delete from saved_thread_response where channel_id = $1',
    ];
    for (const sql of statements) {
      expect((await writing(admin.id, channel.id, sql, [channel.id])).rowCount, sql).toBe(0);
    }
  });

  it('attaches no pending file to a post there', async () => {
    const { admin, channel, thread } = await privateChannel();
    const pending = await insertAttachment({ uploaderId: admin.id });
    await expect(
      writing(
        admin.id,
        channel.id,
        'update attachment set channel_id = $1, thread_id = $2 where id = $3',
        [channel.id, thread.id, pending.id],
      ),
    ).rejects.toMatchObject(RLS);
  });

  // They can see their old Threads again, which the policies that ask "is it yours?" rely on.
  it('gives an Admin who once wrote there no way to change or remove their own posts', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const { channel, file, thread } = await privateChannel({ author: admin.id });
    await expect(
      writing(admin.id, channel.id, 'insert into pending_file_deletion (object_key) values ($1)', [
        file.objectKey,
      ]),
    ).rejects.toMatchObject(RLS);
    for (const sql of [
      `update thread set title = 'x' where id = $1`,
      'delete from thread where id = $1',
      'update attachment set removed_at = now(), removed_by = current_staff_id() where thread_id = $1',
      'delete from thread_share where thread_id = $1',
      'delete from mention where thread_id = $1',
    ]) {
      expect((await writing(admin.id, channel.id, sql, [thread.id])).rowCount, sql).toBe(0);
    }
  });
});

describe('open_private_channel_of_attachment', () => {
  const openByFile = async (query: Query, attachmentId: string) =>
    (
      await query<{ opened: boolean }>(
        'select public.open_private_channel_of_attachment($1) as opened',
        [attachmentId],
      )
    ).rows[0]?.opened;

  it('opens, and records, the Private channel a file is in', async () => {
    const { admin, channel, response, member, file } = await privateChannel();
    const onResponse = await insertAttachment({
      channelId: channel.id,
      threadResponseId: response.id,
      uploaderId: member.id,
    });
    for (const { id } of [file, onResponse]) {
      await asPingApp(admin.id, async (query) => {
        expect(await openByFile(query, id)).toBe(true);
        expect((await query('select 1 from attachment where id = $1', [id])).rowCount).toBe(1);
        await query('commit');
      });
    }
    expect(await openings(channel.id)).toEqual([admin.id]);
  });

  it('tells a Member nothing', async () => {
    const { file, channel } = await privateChannel();
    const stranger = await createStaffMember();
    await asPingApp(stranger.id, async (query) => {
      // The same answer for a file that exists and one that doesn't.
      expect(await openByFile(query, file.id)).toBe(false);
      expect(await openByFile(query, randomUUID())).toBe(false);
      expect(await visible(query, channel.id)).toEqual(NOTHING);
    });
  });

  it('opens nothing when app.staff_id is unset', async () => {
    const { file, channel } = await privateChannel();
    await asPingApp(null, async (query) => {
      expect(await openByFile(query, file.id)).toBe(false);
      expect(await visible(query, channel.id)).toEqual(NOTHING);
    });
    expect(await openings(channel.id)).toEqual([]);
  });

  it('records nothing for a file nobody can open', async () => {
    const { admin, channel, file, member, response } = await privateChannel();
    const pending = await insertAttachment({ uploaderId: member.id });
    const onDeleted = await insertAttachment({
      channelId: channel.id,
      threadResponseId: response.id,
      uploaderId: member.id,
    });
    await asOwner(async (query) => {
      await query('update attachment set removed_at = now(), removed_by = $2 where id = $1', [
        file.id,
        member.id,
      ]);
      await query(
        `update thread_response set body = null, body_text = null, deleted_at = now(),
                deleted_by = $2 where id = $1`,
        [response.id, member.id],
      );
    });
    for (const id of [file.id, pending.id, onDeleted.id, randomUUID()]) {
      await asPingApp(admin.id, async (query) => {
        expect(await openByFile(query, id)).toBe(false);
        await query('commit');
      });
    }
    expect(await openings(channel.id)).toEqual([]);
  });
});

describe('list_private_channels', () => {
  type Listed = {
    id: string;
    name: string;
    is_archived: boolean;
    is_member: boolean;
    members: { staffId: string; name: string; isDeactivated: boolean }[];
  };
  const list = async (staffId: string | null) =>
    asPingApp(
      staffId,
      async (query) => (await query<Listed>('select * from public.list_private_channels()')).rows,
    );

  it('gives an Admin every Private channel with its members, and opens none', async () => {
    const { admin, member, channel } = await privateChannel();
    const archived = await privateChannel({ archived: true });
    const gone = await createStaffMember({ deactivated: true });
    const own = await insertChannel({
      visibility: 'private',
      members: [{ staffId: admin.id }, { staffId: gone.id }],
    });
    const publicChannel = await insertChannel();
    const rows = await list(admin.id);
    const byId = (id: string) => rows.find((row) => row.id === id);
    expect(byId(channel.id)).toEqual({
      id: channel.id,
      name: channel.name,
      is_archived: false,
      is_member: false,
      members: [{ staffId: member.id, name: member.name, isDeactivated: false }],
    });
    expect(byId(archived.channel.id)).toMatchObject({ is_archived: true, is_member: false });
    // Deactivated members come last.
    expect(byId(own.id)).toMatchObject({
      is_member: true,
      members: [
        { staffId: admin.id, isDeactivated: false },
        { staffId: gone.id, isDeactivated: true },
      ],
    });
    expect(byId(publicChannel.id)).toBeUndefined();
    await asPingApp(admin.id, async (query) => {
      await query('select * from public.list_private_channels()');
      expect(await visible(query, channel.id)).toEqual(NOTHING);
    });
    expect(await openings(channel.id)).toEqual([]);
  });

  it('gives anyone else no rows', async () => {
    const { member } = await privateChannel();
    const deactivated = await createStaffMember({ role: 'admin', deactivated: true });
    for (const staffId of [member.id, deactivated.id, null]) {
      expect(await list(staffId)).toEqual([]);
    }
  });
});
