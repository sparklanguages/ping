// RLS suite: fan_out_pings for reactions, as ping_app with raw SQL and no server code.
//
// A reaction the actor added in this transaction Pings the author of the Thread or Thread
// Response it's on and, for a Thread Response, whoever started the Thread; nobody else. Each
// gets one only while they're active and can read the Thread. Nothing in the arguments can
// steer it at anyone else.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  asOwner,
  asPingApp,
  createStaffMember,
  insertChannel,
  insertReaction,
  insertThread,
  insertThreadResponse,
  type Query,
} from '../../db/test-support';

const emptyDoc = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] });

type Target = { channelId: string; threadId: string; responseId?: string };

/** Reacts as the acting Staff member, in this case's transaction. */
const react = (query: Query, { channelId, threadId, responseId }: Target) =>
  query(
    `insert into reaction (channel_id, thread_id, thread_response_id, staff_id, emoji)
     values ($1, $2, $3, current_setting('app.staff_id')::uuid, '👍')`,
    [channelId, responseId ? null : threadId, responseId ?? null],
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
  await query(`select set_config('app.staff_id', $1, true)`, [staffId]);
  const { rows } = await query<{ count: number }>('select count from ping where thread_id = $1', [
    threadId,
  ]);
  return rows[0]?.count;
};

/**
 * A Channel with a Thread by `author`, a Thread Response by `responder`, a `reactor`, and a
 * `saver` who Saved the Thread. All are members, except the author when `authorLeft`.
 */
async function scene(
  options: { visibility?: 'public' | 'private'; authorLeft?: boolean; deactivated?: boolean } = {},
) {
  const author = await createStaffMember({ deactivated: options.deactivated });
  const responder = await createStaffMember();
  const reactor = await createStaffMember();
  const saver = await createStaffMember();
  const channel = await insertChannel({
    visibility: options.visibility ?? 'public',
    members: [
      { staffId: responder.id, channelAdmin: true },
      { staffId: reactor.id },
      { staffId: saver.id },
      ...(options.authorLeft ? [] : [{ staffId: author.id }]),
    ],
  });
  const thread = await insertThread({ channelId: channel.id, authorId: author.id });
  const response = await insertThreadResponse({
    threadId: thread.id,
    channelId: channel.id,
    authorId: responder.id,
  });
  await asOwner((query) =>
    query('insert into saved_thread (staff_id, thread_id, channel_id) values ($1, $2, $3)', [
      saver.id,
      thread.id,
      channel.id,
    ]),
  );
  const onThread: Target = { channelId: channel.id, threadId: thread.id };
  const onResponse: Target = { ...onThread, responseId: response.id };
  return { author, responder, reactor, saver, channel, thread, response, onThread, onResponse };
}

describe('fan_out_pings for a reaction', () => {
  it('Pings only the Thread’s author, not other members or whoever Saved it', async () => {
    const { author, responder, reactor, saver, thread, onThread } = await scene();
    await asPingApp(reactor.id, async (query) => {
      await react(query, onThread);
      expect(await fanOut(query, thread.id)).toBe(1);
      expect(await countOf(query, author.id, thread.id)).toBe(1);
      for (const other of [responder, reactor, saver]) {
        expect(await countOf(query, other.id, thread.id)).toBeUndefined();
      }
    });
  });

  it('Pings the Thread Response’s author and the Thread’s, and no one else', async () => {
    const { author, responder, reactor, saver, thread, response, onResponse } = await scene();
    await asPingApp(reactor.id, async (query) => {
      await react(query, onResponse);
      expect(await fanOut(query, thread.id, response.id)).toBe(2);
      expect(await countOf(query, responder.id, thread.id)).toBe(1);
      expect(await countOf(query, author.id, thread.id)).toBe(1);
      for (const other of [reactor, saver]) {
        expect(await countOf(query, other.id, thread.id)).toBeUndefined();
      }
    });
  });

  it('Pings someone who wrote both the Thread and the Thread Response once', async () => {
    const { author, reactor, channel, thread, onThread } = await scene();
    const own = await insertThreadResponse({
      threadId: thread.id,
      channelId: channel.id,
      authorId: author.id,
    });
    await asPingApp(reactor.id, async (query) => {
      await react(query, { ...onThread, responseId: own.id });
      expect(await fanOut(query, thread.id, own.id)).toBe(1);
      expect(await countOf(query, author.id, thread.id)).toBe(1);
    });
  });

  it.each([
    ['is no longer in a Private channel', { visibility: 'private', authorLeft: true }],
    ['is Deactivated', { deactivated: true }],
  ] as const)(
    'skips a Thread’s author who %s, but not the Thread Response’s',
    async (_name, options) => {
      const { responder, reactor, thread, response, onResponse } = await scene(options);
      await asPingApp(reactor.id, async (query) => {
        await react(query, onResponse);
        expect(await fanOut(query, thread.id, response.id)).toBe(1);
        expect(await countOf(query, responder.id, thread.id)).toBe(1);
      });
    },
  );

  it('never Pings the person reacting', async () => {
    const { author, thread, onThread } = await scene();
    await asPingApp(author.id, async (query) => {
      await react(query, onThread);
      expect(await fanOut(query, thread.id)).toBe(0);
    });
  });

  it('Pings no one for a System thread, which has no author, but a Thread Response’s author in one', async () => {
    const { reactor, responder, channel } = await scene();
    const threadId = randomUUID();
    await asOwner((query) =>
      query(
        `insert into thread (id, channel_id, is_system, system_kind, system_payload, title, body, body_text)
         values ($1, $2, true, 'channel_archived', $3, 'Archived', $4, '')`,
        [threadId, channel.id, JSON.stringify({ staffId: reactor.id }), emptyDoc],
      ),
    );
    await asPingApp(reactor.id, async (query) => {
      await react(query, { channelId: channel.id, threadId });
      expect(await fanOut(query, threadId)).toBe(0);
    });
    const { id: responseId } = await insertThreadResponse({
      threadId,
      channelId: channel.id,
      authorId: responder.id,
    });
    await asPingApp(reactor.id, async (query) => {
      await react(query, { channelId: channel.id, threadId, responseId });
      expect(await fanOut(query, threadId, responseId)).toBe(1);
      expect(await countOf(query, responder.id, threadId)).toBe(1);
    });
  });

  it('Pings an author who left a Public channel, since they can still read it', async () => {
    const { author, reactor, thread, onThread } = await scene({ authorLeft: true });
    await asPingApp(reactor.id, async (query) => {
      await react(query, onThread);
      expect(await fanOut(query, thread.id)).toBe(1);
      expect(await countOf(query, author.id, thread.id)).toBe(1);
    });
  });

  it.each([
    ['is no longer in a Private channel', { visibility: 'private', authorLeft: true }],
    ['is Deactivated', { deactivated: true }],
  ] as const)('skips an author who %s', async (_name, options) => {
    const { reactor, thread, onThread } = await scene(options);
    await asPingApp(reactor.id, async (query) => {
      await react(query, onThread);
      expect(await fanOut(query, thread.id)).toBe(0);
    });
  });

  it('can’t be steered with an old reaction, or someone else’s', async () => {
    const { reactor, responder, thread, onThread } = await scene();
    await insertReaction({ ...onThread, staffId: responder.id });
    await asPingApp(responder.id, async (query) => {
      expect(await fanOut(query, thread.id)).toBe(0);
    });
    await asPingApp(reactor.id, async (query) => {
      await react(query, onThread);
      await query(`select set_config('app.staff_id', $1, true)`, [responder.id]);
      expect(await fanOut(query, thread.id)).toBe(0);
    });
  });

  it('can’t be steered at a target the reaction isn’t on', async () => {
    const { author, reactor, channel, thread, response, onThread, onResponse } = await scene();
    const other = await insertThread({ channelId: channel.id, authorId: author.id });
    await asPingApp(reactor.id, async (query) => {
      await react(query, onResponse);
      expect(await fanOut(query, thread.id)).toBe(0);
      expect(await fanOut(query, other.id, response.id)).toBe(0);
    });
    await asPingApp(reactor.id, async (query) => {
      await react(query, onThread);
      expect(await fanOut(query, thread.id, response.id)).toBe(0);
    });
  });

  it('does nothing when app.staff_id is unset', async () => {
    const { reactor, thread, onThread } = await scene();
    await asPingApp(reactor.id, async (query) => {
      await react(query, onThread);
      await query(`select set_config('app.staff_id', '', true)`);
      expect(await fanOut(query, thread.id)).toBe(0);
    });
  });
});
