// RLS suite: saved_thread_response, as ping_app with raw SQL and no server code, and the
// system functions that drop other people's rows.
//
// A Staff member reads, Saves and removes only their own Saved Thread Responses, in Channels
// they can read, with no Admin exception, or in a Private channel's Thread shared with them.
// Nobody updates one.
import { describe, expect, it } from 'vitest';
import {
  asOwner,
  asPingApp,
  createStaffMember,
  insertChannel,
  insertThread,
  insertThreadResponse,
  insertThreadShare,
  type Query,
} from '../../db/test-support';

type Response = { id: string; channelId: string };

/** Switches the case's transaction to another Staff member. */
const actAs = (query: Query, staffId: string | null) =>
  query(`select set_config('app.staff_id', $1, true)`, [staffId ?? '']);

const save = (query: Query, staffId: string, response: Response) =>
  query(
    `insert into saved_thread_response (staff_id, thread_response_id, channel_id)
     values ($1, $2, $3)`,
    [staffId, response.id, response.channelId],
  );

/** Whether the acting Staff member sees a Saved row on the Thread Response. */
const seesSaved = async (query: Query, response: Response) =>
  (await query('select 1 from saved_thread_response where thread_response_id = $1', [response.id]))
    .rowCount === 1;

/** Who has the Thread Response Saved, read as the owner. */
const saversOf = (response: Response) =>
  asOwner(async (query) =>
    (
      await query<{ staff_id: string }>(
        'select staff_id from saved_thread_response where thread_response_id = $1',
        [response.id],
      )
    ).rows.map((row) => row.staff_id),
  );

type Options = {
  visibility?: 'public' | 'private';
  ownerIsMember: boolean;
  ownerDeactivated?: boolean;
  shared?: boolean;
};

/** A Thread Response in a fresh Channel, and a Staff member who may or may not be in it. */
async function responseFor(options: Options) {
  const owner = await createStaffMember({ deactivated: options.ownerDeactivated });
  const author = await createStaffMember();
  const channel = await insertChannel({
    visibility: options.visibility ?? 'public',
    members: [
      { staffId: author.id, channelAdmin: true },
      ...(options.ownerIsMember ? [{ staffId: owner.id }] : []),
    ],
  });
  const thread = await insertThread({ channelId: channel.id, authorId: author.id });
  if (options.shared) {
    await insertThreadShare({ thread, staffId: owner.id, sharedBy: author.id });
  }
  const response = await insertThreadResponse({
    threadId: thread.id,
    channelId: channel.id,
    authorId: author.id,
  });
  return { owner, author, channel, thread, response };
}

/** As responseFor, with the owner's Saved row already in place. */
async function savedResponse(options: Options) {
  const fixture = await responseFor(options);
  await asOwner((query) => save(query, fixture.owner.id, fixture.response));
  return fixture;
}

const refused = { code: '42501' };

describe('saved_thread_response SELECT', () => {
  it('shows a Staff member their own and nobody else’s', async () => {
    const { owner, author, response } = await savedResponse({ ownerIsMember: true });
    await asPingApp(owner.id, async (query) => {
      expect(await seesSaved(query, response)).toBe(true);
    });
    await asPingApp(author.id, async (query) => {
      expect(await seesSaved(query, response)).toBe(false);
    });
  });

  it.each<[string, Options, boolean]>([
    ['shows one in a Public channel to a non-member', { ownerIsMember: false }, true],
    [
      'hides one in a Private channel from a non-member',
      { visibility: 'private', ownerIsMember: false },
      false,
    ],
    [
      'shows one in a Private channel’s Thread shared with them',
      { visibility: 'private', ownerIsMember: false, shared: true },
      true,
    ],
    [
      'shows nothing to a Deactivated Staff member',
      { ownerIsMember: true, ownerDeactivated: true },
      false,
    ],
  ])('%s', async (_name, options, expected) => {
    const { owner, response } = await savedResponse(options);
    await asPingApp(owner.id, async (query) => {
      expect(await seesSaved(query, response)).toBe(expected);
    });
  });

  it('shows nothing when app.staff_id is unset', async () => {
    const { response } = await savedResponse({ ownerIsMember: true });
    await asPingApp(null, async (query) => {
      expect(await seesSaved(query, response)).toBe(false);
    });
  });
});

describe('saved_thread_response INSERT', () => {
  it.each<[string, Options]>([
    ['a member', { ownerIsMember: true }],
    ['a reader of a Public channel', { ownerIsMember: false }],
    [
      'someone a Private channel’s Thread is shared with',
      { visibility: 'private', ownerIsMember: false, shared: true },
    ],
  ])('lets %s Save one', async (_who, options) => {
    const { owner, response } = await responseFor(options);
    await asPingApp(owner.id, async (query) => {
      await save(query, owner.id, response);
      expect(await seesSaved(query, response)).toBe(true);
    });
  });

  it('refuses one in a Private channel they aren’t in, or in a Thread not shared with them', async () => {
    const { owner, author, channel, response } = await responseFor({
      visibility: 'private',
      ownerIsMember: false,
    });
    await asPingApp(owner.id, (query) =>
      expect(save(query, owner.id, response)).rejects.toMatchObject(refused),
    );
    const another = await insertThread({ channelId: channel.id, authorId: author.id });
    await insertThreadShare({ thread: another, staffId: owner.id, sharedBy: author.id });
    await asPingApp(owner.id, (query) =>
      expect(save(query, owner.id, response)).rejects.toMatchObject(refused),
    );
  });

  it('refuses to Save for someone else', async () => {
    const { owner, author, response } = await responseFor({ ownerIsMember: true });
    await asPingApp(owner.id, (query) =>
      expect(save(query, author.id, response)).rejects.toMatchObject(refused),
    );
  });

  it('refuses a Channel that isn’t the Thread Response’s', async () => {
    const { owner, response } = await responseFor({ visibility: 'private', ownerIsMember: false });
    const open = await insertChannel({ members: [{ staffId: owner.id, channelAdmin: true }] });
    await asPingApp(owner.id, (query) =>
      expect(save(query, owner.id, { id: response.id, channelId: open.id })).rejects.toMatchObject({
        code: '23503',
      }),
    );
  });

  it('refuses a Deactivated Staff member, and an unset app.staff_id', async () => {
    const { owner, response } = await responseFor({ ownerIsMember: true, ownerDeactivated: true });
    for (const actor of [owner.id, null]) {
      await asPingApp(actor, (query) =>
        expect(save(query, owner.id, response)).rejects.toMatchObject(refused),
      );
    }
  });
});

describe('saved_thread_response UPDATE and DELETE', () => {
  it('refuses to update one, even your own', async () => {
    const { owner, response } = await savedResponse({ ownerIsMember: true });
    await asPingApp(owner.id, (query) =>
      expect(
        query('update saved_thread_response set saved_at = now() where thread_response_id = $1', [
          response.id,
        ]),
      ).rejects.toMatchObject(refused),
    );
  });

  it('removes the Staff member’s own and no one else’s', async () => {
    const { owner, author, response } = await savedResponse({ ownerIsMember: true });
    await asOwner((query) => save(query, author.id, response));
    await asPingApp(owner.id, async (query) => {
      const result = await query(
        'delete from saved_thread_response where thread_response_id = $1',
        [response.id],
      );
      expect(result.rowCount).toBe(1);
      await actAs(query, author.id);
      expect(await seesSaved(query, response)).toBe(true);
    });
  });

  it('removes nothing when app.staff_id is unset', async () => {
    const { response } = await savedResponse({ ownerIsMember: true });
    await asPingApp(null, async (query) => {
      const result = await query(
        'delete from saved_thread_response where thread_response_id = $1',
        [response.id],
      );
      expect(result.rowCount).toBe(0);
    });
  });

  it('goes with its Thread when the Thread is deleted', async () => {
    const { thread, response } = await savedResponse({ ownerIsMember: true });
    await asOwner((query) => query('delete from thread where id = $1', [thread.id]));
    expect(await saversOf(response)).toEqual([]);
  });
});

/**
 * Runs `fn` as the owner in one committed transaction, acting as `staffId`: asPingApp rolls
 * back, and ping_app can't read other people's rows afterwards.
 */
const asOwnerActingAs = (staffId: string | null, fn: (query: Query) => Promise<unknown>) =>
  asOwner(async (query) => {
    await query('begin');
    await actAs(query, staffId);
    await fn(query);
    await query('commit');
  });

describe('drop_deleted_thread_response_saves', () => {
  const markDeleted = (query: Query, response: Response, by: string) =>
    query(
      `update thread_response
          set body = null, body_text = null, deleted_at = now(), deleted_by = $2 where id = $1`,
      [response.id, by],
    );
  const drop = (query: Query, response: Response) =>
    query('select public.drop_deleted_thread_response_saves($1)', [response.id]);

  it('drops everyone’s, for whoever just deleted the Thread Response', async () => {
    const { owner, author, response } = await savedResponse({ ownerIsMember: true });
    await asOwner((query) => save(query, author.id, response));
    // As ping_app, reading as each saver before the case rolls back.
    await asPingApp(author.id, async (query) => {
      await markDeleted(query, response, author.id);
      await drop(query, response);
      expect(await seesSaved(query, response)).toBe(false);
      await actAs(query, owner.id);
      expect(await seesSaved(query, response)).toBe(false);
    });
  });

  it('leaves other Thread Responses’ alone', async () => {
    const { owner, author, channel, thread, response } = await savedResponse({
      ownerIsMember: true,
    });
    const other = await insertThreadResponse({
      threadId: thread.id,
      channelId: channel.id,
      authorId: author.id,
    });
    await asOwner((query) => save(query, owner.id, other));
    await asOwnerActingAs(author.id, async (query) => {
      await markDeleted(query, response, author.id);
      await drop(query, response);
    });
    expect(await saversOf(response)).toEqual([]);
    expect(await saversOf(other)).toEqual([owner.id]);
  });

  it('does nothing for a Thread Response that isn’t deleted', async () => {
    const { owner, author, response } = await savedResponse({ ownerIsMember: true });
    await asOwnerActingAs(author.id, (query) => drop(query, response));
    expect(await saversOf(response)).toEqual([owner.id]);
  });

  it('does nothing for anyone but who deleted it, or with app.staff_id unset', async () => {
    const { owner, author, response } = await savedResponse({ ownerIsMember: true });
    for (const actor of [owner.id, null]) {
      await asOwnerActingAs(actor, async (query) => {
        await markDeleted(query, response, author.id);
        await drop(query, response);
      });
      expect(await saversOf(response)).toEqual([owner.id]);
    }
  });

  it('does nothing in a later transaction', async () => {
    const { owner, author, response } = await savedResponse({ ownerIsMember: true });
    await asOwnerActingAs(author.id, (query) => markDeleted(query, response, author.id));
    await asOwnerActingAs(author.id, (query) => drop(query, response));
    expect(await saversOf(response)).toEqual([owner.id]);
  });
});

describe('clean_up_lost_access and Saved Thread Responses', () => {
  const leaveAndCleanUp = (channelId: string, leaverId: string, actorId: string | null) =>
    asOwnerActingAs(actorId, async (query) => {
      await query('delete from channel_member where channel_id = $1 and staff_id = $2', [
        channelId,
        leaverId,
      ]);
      await query('select public.clean_up_lost_access($1)', [channelId]);
    });

  it.each<[string, Options, boolean]>([
    ['keeps them in a Public channel', { ownerIsMember: true }, true],
    ['drops them in a Private channel', { visibility: 'private', ownerIsMember: true }, false],
    [
      'keeps those in a Private channel’s Thread still shared with them',
      { visibility: 'private', ownerIsMember: true, shared: true },
      true,
    ],
  ])('%s', async (_name, options, kept) => {
    const { owner, channel, response } = await savedResponse(options);
    await leaveAndCleanUp(channel.id, owner.id, owner.id);
    expect(await saversOf(response)).toEqual(kept ? [owner.id] : []);
  });

  it('keeps those of someone still in the Private channel', async () => {
    const { owner, author, channel, response } = await savedResponse({
      visibility: 'private',
      ownerIsMember: true,
    });
    await leaveAndCleanUp(channel.id, author.id, author.id);
    expect(await saversOf(response)).toEqual([owner.id]);
  });

  it('does nothing when app.staff_id is unset', async () => {
    const { owner, channel, response } = await savedResponse({
      visibility: 'private',
      ownerIsMember: true,
    });
    await leaveAndCleanUp(channel.id, owner.id, null);
    expect(await saversOf(response)).toEqual([owner.id]);
  });
});

describe('deactivate_staff_member and Saved Thread Responses', () => {
  it('drops the Deactivated Staff member’s, and nobody else’s', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const { owner, author, response } = await savedResponse({ ownerIsMember: true });
    await asOwner((query) => save(query, author.id, response));
    await asOwnerActingAs(admin.id, async (query) => {
      await query(
        'update staff_member set deactivated_at = now(), deactivated_by = $2 where id = $1',
        [owner.id, admin.id],
      );
      await query('select * from public.deactivate_staff_member($1)', [owner.id]);
    });
    expect(await saversOf(response)).toEqual([author.id]);
  });
});
