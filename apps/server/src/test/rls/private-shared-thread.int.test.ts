// RLS suite: a Shared Thread in a Private channel (ADR 0015), as ping_app with raw SQL and no
// server code.
//
// A share is the only way into a Private channel from outside, so these cases ask of every
// table: does it give that one Thread, and nothing of the Channel's others? Then when it stops
// giving anything, who may add and remove people, and who gets a Ping.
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
  type ThreadFixture,
} from '../../db/test-support';

const emptyDoc = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] });
const RLS = { code: '42501' };

const actAs = (query: Query, staffId: string | null) =>
  query(`select set_config('app.staff_id', $1, true)`, [staffId ?? '']);

/** A Thread with one of everything on it, and on a Thread Response in it. */
async function threadWithContent(channelId: string, authorId: string) {
  const thread = await insertThread({ channelId, authorId });
  const on = { channelId, threadId: thread.id };
  const response = await insertThreadResponse({ ...on, authorId });
  const onResponse = { channelId, threadResponseId: response.id };
  const file = await insertAttachment({ ...on, uploaderId: authorId });
  const responseFile = await insertAttachment({ ...onResponse, uploaderId: authorId });
  return {
    thread,
    response,
    file,
    responseFile,
    reactions: [
      await insertReaction({ ...on, staffId: authorId }),
      await insertReaction({ ...onResponse, staffId: authorId }),
    ],
    mentions: [
      await insertMention({ ...on, staffId: authorId }),
      await insertMention({ ...onResponse, staffId: authorId }),
    ],
    attachments: [file.id, responseFile.id],
  };
}

/** Gives someone a Ping and a Saved row on a Thread, as the owner. */
const insertAttention = (staffId: string, thread: ThreadFixture) =>
  asOwner(async (query) => {
    for (const table of ['ping', 'saved_thread']) {
      await query(`insert into ${table} (staff_id, thread_id, channel_id) values ($1, $2, $3)`, [
        staffId,
        thread.id,
        thread.channelId,
      ]);
    }
  });

/**
 * A Private channel with two Threads in it. `sharee` isn't a member: `shared` is shared with
 * them, by a plain member, and `other` with someone else. The sharee has a Ping and a Saved row
 * on both, though only a bug could leave them one on `other`.
 */
async function privateChannel(options: { shareeRole?: 'admin' | 'member' } = {}) {
  const sharee = await createStaffMember({ role: options.shareeRole });
  const otherSharee = await createStaffMember();
  const channelAdmin = await createStaffMember();
  const member = await createStaffMember();
  const channel = await insertChannel({
    visibility: 'private',
    members: [{ staffId: channelAdmin.id, channelAdmin: true }, { staffId: member.id }],
  });
  const shared = await threadWithContent(channel.id, channelAdmin.id);
  const other = await threadWithContent(channel.id, channelAdmin.id);
  await insertThreadShare({ thread: shared.thread, staffId: sharee.id, sharedBy: member.id });
  await insertThreadShare({ thread: other.thread, staffId: otherSharee.id, sharedBy: member.id });
  await insertAttention(sharee.id, shared.thread);
  await insertAttention(sharee.id, other.thread);
  return { sharee, otherSharee, channelAdmin, member, channel, shared, other };
}
type World = Awaited<ReturnType<typeof privateChannel>>;

/** How many of the Channel's rows the acting Staff member sees, by table. */
async function visible(query: Query, channelId: string) {
  const count = async (table: string, column = 'channel_id') =>
    (await query(`select 1 from ${table} where ${column} = $1`, [channelId])).rowCount;
  return {
    channel: await count('channel', 'id'),
    channel_member: await count('channel_member'),
    thread: await count('thread'),
    thread_response: await count('thread_response'),
    reaction: await count('reaction'),
    mention: await count('mention'),
    attachment: await count('attachment'),
    ping: await count('ping'),
    saved_thread: await count('saved_thread'),
    thread_share: await count('thread_share'),
  };
}

const NOTHING = {
  channel: 0,
  channel_member: 0,
  thread: 0,
  thread_response: 0,
  reaction: 0,
  mention: 0,
  attachment: 0,
  ping: 0,
  saved_thread: 0,
  thread_share: 0,
};

/** The Channel and its members, and one Thread's worth of everything else. */
const THE_SHARED_THREAD = {
  channel: 1,
  channel_member: 2,
  thread: 1,
  thread_response: 1,
  reaction: 2,
  mention: 2,
  attachment: 2,
  ping: 1,
  saved_thread: 1,
  thread_share: 1,
};

const seenBy = (staffId: string | null, channelId: string) =>
  asPingApp(staffId, (query) => visible(query, channelId));

const share = (
  query: Query,
  { thread, staffId, sharedBy }: { thread: ThreadFixture; staffId: string; sharedBy: string },
) =>
  query(
    'insert into thread_share (thread_id, channel_id, staff_id, shared_by) values ($1, $2, $3, $4)',
    [thread.id, thread.channelId, staffId, sharedBy],
  );

const startThread = (query: Query, channelId: string) =>
  query(
    `insert into thread (channel_id, author_id, title, body, body_text)
     values ($1, current_setting('app.staff_id')::uuid, 'Hello', $2, 'hi')`,
    [channelId, emptyDoc],
  );

const respond = async (query: Query, thread: ThreadFixture, channelId = thread.channelId) => {
  const { rows } = await query<{ id: string }>(
    `insert into thread_response (thread_id, channel_id, author_id, body, body_text)
     values ($1, $2, current_setting('app.staff_id')::uuid, $3, 'hi') returning id`,
    [thread.id, channelId, emptyDoc],
  );
  if (!rows[0]) throw new Error('no Thread Response');
  return rows[0].id;
};

type Target = { channelId: string; threadId?: string; threadResponseId?: string };
/** The statement and values that add a reaction, or a Mention, to a post. */
const onPost = (
  table: 'reaction' | 'mention',
  target: Target,
  staffId: string,
): [string, unknown[]] => [
  `insert into ${table} (channel_id, thread_id, thread_response_id, staff_id${table === 'reaction' ? ', emoji' : ''})
     values ($1, $2, $3, $4${table === 'reaction' ? `, '🎉'` : ''})`,
  [target.channelId, target.threadId ?? null, target.threadResponseId ?? null, staffId],
];

const fanOut = async (query: Query, threadId: string, responseId?: string) =>
  (
    await query<{ n: number }>('select public.fan_out_pings($1, $2) as n', [
      threadId,
      responseId ?? null,
    ])
  ).rows[0]?.n;

/** `staffId`'s Ping count on the Thread, or undefined with no Ping. Leaves the actor as it was. */
const pingCount = async (query: Query, staffId: string, threadId: string) => {
  const actor = (await query<{ id: string }>(`select current_setting('app.staff_id') as id`))
    .rows[0]?.id;
  await actAs(query, staffId);
  const { rows } = await query<{ count: number }>('select count from ping where thread_id = $1', [
    threadId,
  ]);
  await actAs(query, actor ?? null);
  return rows[0]?.count;
};

/** Changes something as the owner, with `actorId` acting, and commits. */
const commitAs = (actorId: string, change: (query: Query) => Promise<unknown>) =>
  asOwner(async (query) => {
    await query('begin');
    await actAs(query, actorId);
    await change(query);
    await query('commit');
  });

const setArchived = (world: World, archived: boolean) =>
  asOwner((query) =>
    query(
      `update channel set archived_at = ${archived ? 'now()' : 'null'}, archived_by = $2
        where id = $1`,
      [world.channel.id, archived ? world.channelAdmin.id : null],
    ),
  );

describe('reading through a share in a Private channel', () => {
  it.each(['member', 'admin'] as const)(
    'gives a %s the Channel, its members and that Thread, and nothing of the other Threads',
    async (shareeRole) => {
      const { sharee, channel, shared, other } = await privateChannel({ shareeRole });
      expect(await seenBy(sharee.id, channel.id)).toEqual(THE_SHARED_THREAD);
      await asPingApp(sharee.id, async (query) => {
        const { rows } = await query<{ id: string }>('select id from thread where id = any($1)', [
          [shared.thread.id, other.thread.id],
        ]);
        expect(rows).toEqual([{ id: shared.thread.id }]);
        for (const [table, ids] of [
          ['thread_response', [other.response.id]],
          ['reaction', other.reactions],
          ['mention', other.mentions],
          ['attachment', other.attachments],
        ] as const) {
          expect((await query(`select 1 from ${table} where id = any($1)`, [ids])).rowCount).toBe(
            0,
          );
        }
      });
    },
  );

  it.each(['member', 'admin'] as const)(
    'gives a %s with no share there nothing, even with one in another Private channel',
    async (role) => {
      const { channel } = await privateChannel();
      const { shared } = await privateChannel();
      const outsider = await createStaffMember({ role });
      await insertThreadShare({ thread: shared.thread, staffId: outsider.id });
      expect(await seenBy(outsider.id, channel.id)).toEqual(NOTHING);
    },
  );

  it('gives nothing when app.staff_id is unset', async () => {
    const { channel } = await privateChannel();
    expect(await seenBy(null, channel.id)).toEqual(NOTHING);
  });

  it('gives ping_reader nothing', async () => {
    const { sharee, channel, shared } = await privateChannel();
    await asPingReader(sharee.id, async (query) => {
      for (const [table, id] of [
        ['channel', channel.id],
        ['thread', shared.thread.id],
        ['thread_response', shared.response.id],
        ['attachment', shared.file.id],
      ] as const) {
        expect((await query(`select 1 from ${table} where id = $1`, [id])).rowCount).toBe(0);
      }
    });
    for (const helper of [
      'current_staff_private_shared_thread_ids',
      'current_staff_private_shared_channel_ids',
    ]) {
      await asPingReader(sharee.id, (query) =>
        expect(query(`select public.${helper}()`)).rejects.toMatchObject(RLS),
      );
    }
  });

  it('runs the helpers a fixed number of times, however many rows there are', async () => {
    const { sharee, channel, channelAdmin, shared } = await privateChannel();
    for (let i = 0; i < 5; i++) {
      await insertReaction({
        channelId: channel.id,
        threadId: shared.thread.id,
        staffId: channelAdmin.id,
        emoji: `emoji-${i}`,
      });
    }
    await asPingApp(sharee.id, async (query) => {
      const { rows } = await query<{ 'QUERY PLAN': string }>(
        'explain (analyze, verbose, costs off, timing off) select id from reaction where channel_id = $1',
        [channel.id],
      );
      const calls = rows
        .map((row) => row['QUERY PLAN'])
        .filter((line) => line.includes('loops=') && line.includes('actual'));
      const looped = calls.filter((line) => Number(/loops=(\d+)/.exec(line)?.[1] ?? 0) > 1);
      expect(looped).toEqual([]);
    });
  });
});

describe('when a share stops giving access', () => {
  it('is removed', async () => {
    const { sharee, channel, shared } = await privateChannel();
    await asOwner((query) =>
      query('delete from thread_share where thread_id = $1', [shared.thread.id]),
    );
    expect(await seenBy(sharee.id, channel.id)).toEqual(NOTHING);
  });

  it('the Channel is Archived, until it’s unarchived', async () => {
    const world = await privateChannel();
    await setArchived(world, true);
    expect(await seenBy(world.sharee.id, world.channel.id)).toEqual(NOTHING);
    await asPingApp(world.sharee.id, (query) =>
      expect(respond(query, world.shared.thread)).rejects.toMatchObject(RLS),
    );
    await setArchived(world, false);
    expect(await seenBy(world.sharee.id, world.channel.id)).toEqual(THE_SHARED_THREAD);
  });

  it('they’re Deactivated, until they’re reactivated', async () => {
    const { sharee, channelAdmin, channel } = await privateChannel();
    const setDeactivated = (by: string | null) =>
      asOwner((query) =>
        query(
          `update staff_member set deactivated_at = case when $2::uuid is null then null else now() end,
                                   deactivated_by = $2 where id = $1`,
          [sharee.id, by],
        ),
      );
    await setDeactivated(channelAdmin.id);
    expect(await seenBy(sharee.id, channel.id)).toEqual(NOTHING);
    await setDeactivated(null);
    expect(await seenBy(sharee.id, channel.id)).toEqual(THE_SHARED_THREAD);
  });
});

describe('writing through a share in a Private channel', () => {
  it('never starts a Thread, joins, or changes the Channel or its members', async () => {
    const { sharee, member, channel } = await privateChannel({ shareeRole: 'admin' });
    await asPingApp(sharee.id, (query) =>
      expect(startThread(query, channel.id)).rejects.toMatchObject(RLS),
    );
    await asPingApp(sharee.id, (query) =>
      expect(
        query('insert into channel_member (channel_id, staff_id) values ($1, $2)', [
          channel.id,
          sharee.id,
        ]),
      ).rejects.toMatchObject(RLS),
    );
    await asPingApp(sharee.id, async (query) => {
      const results = [
        await query(`update channel set name = 'Mine' where id = $1`, [channel.id]),
        await query('update channel_member set is_channel_admin = true where channel_id = $1', [
          channel.id,
        ]),
        await query('delete from channel_member where channel_id = $1 and staff_id = $2', [
          channel.id,
          member.id,
        ]),
      ];
      expect(results.map(({ rowCount }) => rowCount)).toEqual([0, 0, 0]);
    });
  });

  it('responds in the Thread, and in no other', async () => {
    const { sharee, shared, other } = await privateChannel();
    await asPingApp(sharee.id, async (query) => {
      const id = await respond(query, shared.thread);
      const edited = await query(`update thread_response set body_text = 'x' where id = $1`, [id]);
      expect(edited.rowCount).toBe(1);
    });
    await asPingApp(sharee.id, (query) =>
      expect(respond(query, other.thread)).rejects.toMatchObject(RLS),
    );
  });

  it('can’t write a row that names the shared Thread and another Channel', async () => {
    const { sharee, shared } = await privateChannel();
    const elsewhere = await insertChannel();
    await asPingApp(sharee.id, (query) =>
      // The composite foreign key, not a policy.
      expect(respond(query, shared.thread, elsewhere.id)).rejects.toMatchObject({ code: '23503' }),
    );
  });

  it('resolves the Thread and moves its Latest activity, and touches no other', async () => {
    const { sharee, shared, other } = await privateChannel();
    await asPingApp(sharee.id, async (query) => {
      const update = `update thread set resolved_at = now(), resolved_by = $2,
                                        latest_activity_at = now() where id = $1`;
      expect((await query(update, [shared.thread.id, sharee.id])).rowCount).toBe(1);
      expect((await query(update, [other.thread.id, sharee.id])).rowCount).toBe(0);
    });
  });

  it('deletes the Thread only as its author', async () => {
    const { sharee, member, channel, shared } = await privateChannel({ shareeRole: 'admin' });
    const own = await insertThread({ channelId: channel.id, authorId: sharee.id });
    const ownUnshared = await insertThread({ channelId: channel.id, authorId: sharee.id });
    await insertThreadShare({ thread: own, staffId: sharee.id, sharedBy: member.id });
    await asPingApp(sharee.id, async (query) => {
      const remove = async (id: string) =>
        (await query('delete from thread where id = $1', [id])).rowCount;
      expect(await remove(shared.thread.id)).toBe(0);
      expect(await remove(ownUnshared.id)).toBe(0);
      expect(await remove(own.id)).toBe(1);
    });
  });

  it('changes nobody else’s Thread Response, even as a company Admin', async () => {
    const { sharee, shared } = await privateChannel({ shareeRole: 'admin' });
    await asPingApp(sharee.id, async (query) => {
      const edited = await query(`update thread_response set body_text = 'x' where id = $1`, [
        shared.response.id,
      ]);
      expect(edited.rowCount).toBe(0);
    });
  });

  it('reacts to the Thread and its Thread Responses, and to nothing else', async () => {
    const { sharee, channel, shared, other } = await privateChannel();
    const channelId = channel.id;
    for (const target of [
      { channelId, threadId: shared.thread.id },
      { channelId, threadResponseId: shared.response.id },
    ]) {
      await asPingApp(sharee.id, async (query) => {
        expect((await query(...onPost('reaction', target, sharee.id))).rowCount).toBe(1);
        const taken = await query('delete from reaction where staff_id = $1', [sharee.id]);
        expect(taken.rowCount).toBe(1);
      });
    }
    for (const target of [
      { channelId, threadId: other.thread.id },
      { channelId, threadResponseId: other.response.id },
    ]) {
      await asPingApp(sharee.id, (query) =>
        expect(query(...onPost('reaction', target, sharee.id))).rejects.toMatchObject(RLS),
      );
    }
  });

  it('takes back only their own reaction, and clears a Thread Response’s once it’s deleted', async () => {
    const { sharee, channelAdmin, channel, shared } = await privateChannel();
    await asPingApp(sharee.id, async (query) => {
      const others = await query('delete from reaction where id = any($1)', [shared.reactions]);
      expect(others.rowCount).toBe(0);
    });
    const response = await insertThreadResponse({
      threadId: shared.thread.id,
      channelId: channel.id,
      authorId: sharee.id,
    });
    await insertReaction({
      channelId: channel.id,
      threadResponseId: response.id,
      staffId: channelAdmin.id,
    });
    await asPingApp(sharee.id, async (query) => {
      await query(
        `update thread_response set body = null, body_text = null, deleted_at = now(), deleted_by = $2
          where id = $1`,
        [response.id, sharee.id],
      );
      const cleared = await query('delete from reaction where thread_response_id = $1', [
        response.id,
      ]);
      expect(cleared.rowCount).toBe(1);
    });
  });

  it.each(['member', 'admin'] as const)(
    'lets a %s Mention people only in their own posts',
    async (shareeRole) => {
      const { sharee, member, channel, shared, other } = await privateChannel({ shareeRole });
      const channelId = channel.id;
      await asPingApp(sharee.id, async (query) => {
        const threadResponseId = await respond(query, shared.thread);
        const mention = onPost('mention', { channelId, threadResponseId }, member.id);
        expect((await query(...mention)).rowCount).toBe(1);
        const removed = await query('delete from mention where thread_response_id = $1', [
          threadResponseId,
        ]);
        expect(removed.rowCount).toBe(1);
        const theirs = await query('delete from mention where id = any($1)', [shared.mentions]);
        expect(theirs.rowCount).toBe(0);
      });
      for (const target of [
        { channelId, threadId: shared.thread.id },
        { channelId, threadResponseId: shared.response.id },
        { channelId, threadId: other.thread.id },
      ]) {
        await asPingApp(sharee.id, (query) =>
          expect(query(...onPost('mention', target, member.id))).rejects.toMatchObject(RLS),
        );
      }
    },
  );

  const attach = (query: Query, id: string, target: Target) =>
    query(
      `update attachment set channel_id = $2, thread_id = $3, thread_response_id = $4
        where id = $1`,
      [id, target.channelId, target.threadId ?? null, target.threadResponseId ?? null],
    );

  it.each(['member', 'admin'] as const)(
    'lets a %s attach their own file to their own post, and to no other',
    async (shareeRole) => {
      const { sharee, channel, shared, other } = await privateChannel({ shareeRole });
      const channelId = channel.id;
      const pending = await insertAttachment({ uploaderId: sharee.id });
      await asPingApp(sharee.id, async (query) => {
        const threadResponseId = await respond(query, shared.thread);
        const attached = await attach(query, pending.id, { channelId, threadResponseId });
        expect(attached.rowCount).toBe(1);
      });
      for (const target of [
        { channelId, threadId: shared.thread.id },
        { channelId, threadResponseId: shared.response.id },
        { channelId, threadId: other.thread.id },
        { channelId, threadResponseId: other.response.id },
      ]) {
        await asPingApp(sharee.id, (query) =>
          expect(attach(query, pending.id, target)).rejects.toMatchObject(RLS),
        );
      }
    },
  );

  it('attaches nobody else’s pending file, and sees none', async () => {
    const { sharee, member, channel, shared } = await privateChannel();
    const theirs = await insertAttachment({ uploaderId: member.id });
    await asPingApp(sharee.id, async (query) => {
      const threadResponseId = await respond(query, shared.thread);
      const attached = await attach(query, theirs.id, { channelId: channel.id, threadResponseId });
      expect(attached.rowCount).toBe(0);
    });
  });

  it.each(['member', 'admin'] as const)(
    'lets a %s remove only a file they added',
    async (shareeRole) => {
      const { sharee, channel, shared, other } = await privateChannel({ shareeRole });
      const onShared = { channelId: channel.id, threadId: shared.thread.id };
      const own = await insertAttachment({ ...onShared, uploaderId: sharee.id });
      const ownElsewhere = await insertAttachment({
        channelId: channel.id,
        threadId: other.thread.id,
        uploaderId: sharee.id,
      });
      await asPingApp(sharee.id, async (query) => {
        const remove = async (id: string) =>
          (
            await query('update attachment set removed_at = now(), removed_by = $2 where id = $1', [
              id,
              sharee.id,
            ])
          ).rowCount;
        expect(await remove(own.id)).toBe(1);
        expect(await remove(shared.file.id)).toBe(0);
        expect(await remove(shared.responseFile.id)).toBe(0);
        expect(await remove(ownElsewhere.id)).toBe(0);
      });
    },
  );

  it.each(['member', 'admin'] as const)(
    'lets a %s queue only a file they’re removing for deletion',
    async (shareeRole) => {
      const { sharee, channel, shared, other } = await privateChannel({ shareeRole });
      const queue = 'insert into pending_file_deletion (object_key) values ($1)';
      for (const file of [shared.file, shared.responseFile, other.file]) {
        await asPingApp(sharee.id, (query) =>
          expect(query(queue, [file.objectKey])).rejects.toMatchObject(RLS),
        );
      }
      const own = await insertAttachment({
        channelId: channel.id,
        threadId: shared.thread.id,
        uploaderId: sharee.id,
      });
      await asPingApp(sharee.id, async (query) => {
        await query('update attachment set removed_at = now(), removed_by = $2 where id = $1', [
          own.id,
          sharee.id,
        ]);
        expect((await query(queue, [own.objectKey])).rowCount).toBe(1);
      });
    },
  );

  it('Saves the Thread and Acknowledges its Ping, and no other’s', async () => {
    const { sharee, member, channel, shared, other } = await privateChannel();
    await asPingApp(sharee.id, async (query) => {
      const cleared = await query('delete from ping where channel_id = $1', [channel.id]);
      expect(cleared.rowCount).toBe(1);
      const unsaved = await query('delete from saved_thread where channel_id = $1', [channel.id]);
      expect(unsaved.rowCount).toBe(1);
      const saved = await query(
        'insert into saved_thread (staff_id, thread_id, channel_id) values ($1, $2, $3)',
        [sharee.id, shared.thread.id, channel.id],
      );
      expect(saved.rowCount).toBe(1);
    });
    for (const [staffId, threadId] of [
      [sharee.id, other.thread.id],
      [member.id, shared.thread.id],
    ]) {
      await asPingApp(sharee.id, (query) =>
        expect(
          query('insert into saved_thread (staff_id, thread_id, channel_id) values ($1, $2, $3)', [
            staffId,
            threadId,
            channel.id,
          ]),
        ).rejects.toMatchObject(RLS),
      );
    }
  });
});

describe('sharing a Private channel’s Thread', () => {
  it('lets a member, and someone it’s shared with, add a person outside the Channel', async () => {
    const { sharee, member, shared } = await privateChannel();
    const person = await createStaffMember();
    for (const { id } of [member, sharee]) {
      await asPingApp(id, async (query) => {
        const added = { thread: shared.thread, staffId: person.id, sharedBy: id };
        expect((await share(query, added)).rowCount).toBe(1);
      });
    }
  });

  it.each(['member', 'admin'] as const)(
    'refuses a %s outside it adding themself or anyone else',
    async (role) => {
      const { shared } = await privateChannel();
      const [outsider, person] = [await createStaffMember({ role }), await createStaffMember()];
      for (const staffId of [outsider.id, person.id]) {
        await asPingApp(outsider.id, (query) =>
          expect(
            share(query, { thread: shared.thread, staffId, sharedBy: outsider.id }),
          ).rejects.toMatchObject(RLS),
        );
      }
    },
  );

  it('refuses the sharee adding themself, or anyone, to another Thread', async () => {
    const { sharee, other } = await privateChannel({ shareeRole: 'admin' });
    const person = await createStaffMember();
    for (const staffId of [sharee.id, person.id]) {
      await asPingApp(sharee.id, (query) =>
        expect(
          share(query, { thread: other.thread, staffId, sharedBy: sharee.id }),
        ).rejects.toMatchObject(RLS),
      );
    }
  });

  it('refuses a member, an Invited or a Deactivated person, someone else’s name, and another time', async () => {
    const { sharee, member, channelAdmin, channel, shared } = await privateChannel();
    const { thread } = shared;
    const person = await createStaffMember();
    const invited = await createStaffMember({ invited: true });
    const gone = await createStaffMember({ deactivated: true });
    for (const row of [
      { staffId: channelAdmin.id, sharedBy: member.id },
      { staffId: invited.id, sharedBy: member.id },
      { staffId: gone.id, sharedBy: member.id },
      { staffId: person.id, sharedBy: sharee.id },
    ]) {
      await asPingApp(member.id, (query) =>
        expect(share(query, { thread, ...row })).rejects.toMatchObject(RLS),
      );
    }
    await asPingApp(member.id, (query) =>
      expect(
        query(
          `insert into thread_share (thread_id, channel_id, staff_id, shared_by, shared_at)
           values ($1, $2, $3, $4, now() - interval '1 day')`,
          [thread.id, channel.id, person.id, member.id],
        ),
      ).rejects.toMatchObject(RLS),
    );
  });

  it('refuses an Archived channel, members included', async () => {
    const world = await privateChannel();
    await setArchived(world, true);
    const person = await createStaffMember();
    await asPingApp(world.member.id, (query) =>
      expect(
        share(query, {
          thread: world.shared.thread,
          staffId: person.id,
          sharedBy: world.member.id,
        }),
      ).rejects.toMatchObject(RLS),
    );
  });

  it.each(['member', 'admin'] as const)(
    'lets a %s it’s shared with remove themself and those they added, but nobody else',
    async (shareeRole) => {
      const { sharee, member, shared } = await privateChannel({ shareeRole });
      const [added, theirs] = [await createStaffMember(), await createStaffMember()];
      const { thread } = shared;
      await insertThreadShare({ thread, staffId: added.id, sharedBy: sharee.id });
      await insertThreadShare({ thread, staffId: theirs.id, sharedBy: member.id });
      await asPingApp(sharee.id, async (query) => {
        const remove = async (staffId: string) =>
          (await query('delete from thread_share where staff_id = $1', [staffId])).rowCount;
        expect(await remove(theirs.id)).toBe(0);
        expect(await remove(added.id)).toBe(1);
        expect(await remove(sharee.id)).toBe(1);
        // Their own share was the way in.
        expect(await visible(query, thread.channelId)).toEqual(NOTHING);
      });
    },
  );

  it('lets whoever started the Thread, once it’s shared with them, remove anyone', async () => {
    const { sharee, member, channel } = await privateChannel();
    const person = await createStaffMember();
    const thread = await insertThread({ channelId: channel.id, authorId: sharee.id });
    await insertThreadShare({ thread, staffId: person.id, sharedBy: member.id });
    const remove = () =>
      asPingApp(
        sharee.id,
        async (query) =>
          (await query('delete from thread_share where staff_id = $1', [person.id])).rowCount,
      );
    expect(await remove()).toBe(0);
    await insertThreadShare({ thread, staffId: sharee.id, sharedBy: member.id });
    expect(await remove()).toBe(1);
  });
});

describe('losing access to a Private channel', () => {
  const leave = (query: Query, channelId: string, staffId: string) =>
    query('delete from channel_member where channel_id = $1 and staff_id = $2', [
      channelId,
      staffId,
    ]);
  const cleanUp = (query: Query, channelId: string) =>
    query('select public.clean_up_lost_access($1)', [channelId]);

  it('one member leaving leaves other people’s shares, Pings and Saved Threads alone', async () => {
    const { sharee, member, channel, shared } = await privateChannel();
    await insertAttention(member.id, shared.thread);
    await commitAs(member.id, async (query) => {
      await leave(query, channel.id, member.id);
      await cleanUp(query, channel.id);
    });
    expect(await seenBy(sharee.id, channel.id)).toEqual({
      ...THE_SHARED_THREAD,
      channel_member: 1,
    });
    expect(await seenBy(member.id, channel.id)).toEqual(NOTHING);
    await asOwner(async (query) => {
      for (const table of ['ping', 'saved_thread']) {
        const { rows } = await query<{ staff_id: string; thread_id: string }>(
          `select staff_id, thread_id from ${table} where channel_id = $1`,
          [channel.id],
        );
        // The sharee's on the other Thread went too: they can't read it.
        expect(rows).toEqual([{ staff_id: sharee.id, thread_id: shared.thread.id }]);
      }
    });
  });

  it('a share from before someone joined gives nothing extra as a member, and works again once they leave', async () => {
    const { sharee, channel, shared } = await privateChannel();
    await asOwner((query) =>
      query('insert into channel_member (channel_id, staff_id) values ($1, $2)', [
        channel.id,
        sharee.id,
      ]),
    );
    expect((await seenBy(sharee.id, channel.id)).thread).toBe(2);
    await commitAs(sharee.id, async (query) => {
      await leave(query, channel.id, sharee.id);
      await cleanUp(query, channel.id);
    });
    expect(await seenBy(sharee.id, channel.id)).toEqual(THE_SHARED_THREAD);
    await asPingApp(sharee.id, async (query) => {
      expect(await respond(query, shared.thread)).toBeTruthy();
    });
  });

  it('keeps Pings and Saved Threads through a clean-up while the Channel is Archived', async () => {
    const world = await privateChannel();
    await setArchived(world, true);
    await commitAs(world.member.id, async (query) => {
      await leave(query, world.channel.id, world.member.id);
      await cleanUp(query, world.channel.id);
    });
    await setArchived(world, false);
    expect(await seenBy(world.sharee.id, world.channel.id)).toEqual({
      ...THE_SHARED_THREAD,
      channel_member: 1,
    });
  });

  it('unsharing, then the clean-up, drops that person’s Ping and Saved row', async () => {
    const { sharee, member, channel, shared } = await privateChannel();
    await asPingApp(member.id, async (query) => {
      const removed = await query('delete from thread_share where thread_id = $1', [
        shared.thread.id,
      ]);
      expect(removed.rowCount).toBe(1);
      await cleanUp(query, channel.id);
      await actAs(query, sharee.id);
      expect(await visible(query, channel.id)).toEqual(NOTHING);
    });
  });

  it('turning a Channel Private leaves no share, Ping or Saved row behind', async () => {
    const [sharee, joined, channelAdmin] = await Promise.all([
      createStaffMember(),
      createStaffMember(),
      createStaffMember(),
    ]);
    const channel = await insertChannel({
      members: [{ staffId: channelAdmin.id, channelAdmin: true }, { staffId: joined.id }],
    });
    const thread = await insertThread({ channelId: channel.id, authorId: channelAdmin.id });
    for (const staffId of [sharee.id, joined.id]) await insertThreadShare({ thread, staffId });
    await insertAttention(sharee.id, thread);
    await commitAs(channelAdmin.id, async (query) => {
      await query('select public.make_channel_private($1)', [channel.id]);
      await cleanUp(query, channel.id);
    });
    expect(await seenBy(sharee.id, channel.id)).toEqual(NOTHING);
    await asOwner(async (query) => {
      const left = await query('select 1 from thread_share where channel_id = $1', [channel.id]);
      expect(left.rowCount).toBe(0);
      const pings = await query('select 1 from ping where staff_id = $1', [sharee.id]);
      expect(pings.rowCount).toBe(0);
    });
  });
});

describe('who gets a Ping for a Private channel’s Shared Thread', () => {
  it('the members and those it’s shared with, for a Thread Response', async () => {
    const { sharee, otherSharee, channelAdmin, member, shared } = await privateChannel();
    await asPingApp(member.id, async (query) => {
      const responseId = await respond(query, shared.thread);
      expect(await fanOut(query, shared.thread.id, responseId)).toBe(2);
      expect(await pingCount(query, channelAdmin.id, shared.thread.id)).toBe(1);
      expect(await pingCount(query, sharee.id, shared.thread.id)).toBe(2);
      expect(await pingCount(query, otherSharee.id, shared.thread.id)).toBeUndefined();
    });
  });

  it('the members, for a Thread Response by someone it’s shared with', async () => {
    const { sharee, member, shared } = await privateChannel();
    await asPingApp(sharee.id, async (query) => {
      const responseId = await respond(query, shared.thread);
      expect(await fanOut(query, shared.thread.id, responseId)).toBe(2);
      expect(await pingCount(query, member.id, shared.thread.id)).toBe(1);
    });
  });

  it('nobody Mentioned without being added, and someone added in the same save', async () => {
    const { member, channel, shared } = await privateChannel();
    const [notAdded, added] = [await createStaffMember(), await createStaffMember()];
    await asPingApp(member.id, async (query) => {
      const threadResponseId = await respond(query, shared.thread);
      for (const { id } of [notAdded, added]) {
        const target = { channelId: channel.id, threadResponseId };
        await query(...onPost('mention', target, id));
      }
      await share(query, { thread: shared.thread, staffId: added.id, sharedBy: member.id });
      // The Channel admin, the sharee and the person added, so not the other.
      expect(await fanOut(query, shared.thread.id, threadResponseId)).toBe(3);
      expect(await pingCount(query, added.id, shared.thread.id)).toBe(1);
      await actAs(query, notAdded.id);
      expect(await visible(query, channel.id)).toEqual(NOTHING);
    });
  });

  it('the author, for a reaction by someone it’s shared with, and the other way round', async () => {
    const { sharee, channelAdmin, channel, shared } = await privateChannel();
    await asPingApp(sharee.id, async (query) => {
      const target = { channelId: channel.id, threadId: shared.thread.id };
      await query(...onPost('reaction', target, sharee.id));
      expect(await fanOut(query, shared.thread.id)).toBe(1);
      expect(await pingCount(query, channelAdmin.id, shared.thread.id)).toBe(1);
    });
    const response = await insertThreadResponse({
      threadId: shared.thread.id,
      channelId: channel.id,
      authorId: sharee.id,
    });
    await asPingApp(channelAdmin.id, async (query) => {
      const target = { channelId: channel.id, threadResponseId: response.id };
      await query(...onPost('reaction', target, channelAdmin.id));
      expect(await fanOut(query, shared.thread.id, response.id)).toBe(1);
      expect(await pingCount(query, sharee.id, shared.thread.id)).toBe(2);
    });
  });

  it('someone just added, once', async () => {
    const { member, shared } = await privateChannel();
    const person = await createStaffMember();
    await asPingApp(member.id, async (query) => {
      await share(query, { thread: shared.thread, staffId: person.id, sharedBy: member.id });
      const { rows } = await query<{ n: number }>('select public.ping_newly_shared($1) as n', [
        shared.thread.id,
      ]);
      expect(rows[0]?.n).toBe(1);
      expect(await pingCount(query, person.id, shared.thread.id)).toBe(1);
    });
  });
});
