// The search routes through the real app: what they find and what they never find, beyond
// the permission matrix's allow and deny statuses (product.md › Search).
import { randomUUID } from 'node:crypto';
import {
  type ChannelSearchResults,
  type SearchPeople,
  THREAD_PAGE_SIZE,
  type ThreadSearchPage,
  type ThreadView,
} from '@ping/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  asOwner,
  createInvitedStaffMember,
  createStaffMember,
  insertAttachment,
  insertChannel,
  insertThread,
  insertThreadResponse,
  insertThreadShare,
  type StaffFixture,
} from '../../db/test-support';
import { createTestApp, jsonHeaders, signIn, type TestApp } from '../../test/test-app';

/**
 * A word no other test uses: every test in this file shares one database, and search
 * reaches every Public channel. Letters only, so stemming leaves it alone.
 */
const unique = () =>
  `q${randomUUID()
    .replaceAll('-', '')
    .slice(0, 10)
    .replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)] ?? 'g')}`;

const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000);

describe('Search', () => {
  let testApp: TestApp;
  beforeAll(() => {
    testApp = createTestApp();
  });
  afterAll(async () => {
    await testApp.close();
  });

  async function as(staff: StaffFixture) {
    const cookie = await signIn(testApp, staff);
    const request = (path: string, init: { method?: string; body?: unknown } = {}) =>
      testApp.app.request(path, {
        method: init.method ?? 'GET',
        headers: jsonHeaders({ cookie }),
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      });
    const threads = async (query: Record<string, string>) => {
      const res = await request(`/api/search/threads?${new URLSearchParams(query)}`);
      expect(res.status).toBe(200);
      return (await res.json()) as ThreadSearchPage;
    };
    const channels = async (q: string, query: Record<string, string> = {}) => {
      const res = await request(`/api/search/channels?${new URLSearchParams({ q, ...query })}`);
      expect(res.status).toBe(200);
      return (await res.json()) as ChannelSearchResults;
    };
    return { request, threads, channels };
  }

  const WIDER = { scope: 'my_channels_and_public' };

  /** `as`, searching every Public channel too: what someone in none of the Channels finds. */
  async function asWider(staff: StaffFixture) {
    const { request, threads, channels } = await as(staff);
    return {
      request,
      threads: (query: Record<string, string>) => threads({ ...WIDER, ...query }),
      channels: (q: string, query: Record<string, string> = {}) =>
        channels(q, { ...WIDER, ...query }),
    };
  }

  const idsOf = (page: ThreadSearchPage) => page.threads.map((t) => t.id);

  /** A Public channel with one member, who started its Threads. */
  async function publicChannel(options: { name?: string; archived?: boolean } = {}) {
    const author = await createStaffMember();
    const channel = await insertChannel({
      ...options,
      members: [{ staffId: author.id, channelAdmin: true }],
    });
    return { author, channel };
  }

  describe('Matching', () => {
    it('matches a Thread’s title and description, with English stemming', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const byTitle = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        title: `${word} booking`,
      });
      const byDescription = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        bodyText: `Rooms ${word} booked for Friday`,
      });
      const { threads } = await asWider(await createStaffMember());
      expect(new Set(idsOf(await threads({ q: `${word} books` })))).toEqual(
        new Set([byTitle.id, byDescription.id]),
      );
    });

    it('needs every word, and matches the last one as a prefix', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const both = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        title: `${word} heating engineer`,
      });
      await insertThread({ channelId: channel.id, authorId: author.id, title: `${word} heating` });
      const { threads } = await asWider(await createStaffMember());
      expect(idsOf(await threads({ q: `${word} engin` }))).toEqual([both.id]);
      expect(idsOf(await threads({ q: `${word} engineer plumber` }))).toEqual([]);
    });

    it('matches a Channel’s name and description', async () => {
      const word = unique();
      const named = await insertChannel({ name: `Front desk ${word}` });
      const described = await insertChannel();
      await asOwner((query) =>
        query('update channel set description = $2 where id = $1', [
          described.id,
          `Visitors and ${word} deliveries`,
        ]),
      );
      const { channels } = await asWider(await createStaffMember());
      expect(new Set((await channels(word)).channels.map((c) => c.id))).toEqual(
        new Set([named.id, described.id]),
      );
    });

    it('matches a last word typed so far that is a stop word as a prefix, not as nothing', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const office = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        title: `${word} office`,
      });
      await insertThread({ channelId: channel.id, authorId: author.id, title: `${word} rota` });
      const { threads } = await asWider(await createStaffMember());
      // "of" on the way to "office" narrows the results; it isn't dropped as a stop word.
      expect(idsOf(await threads({ q: `${word} of` }))).toEqual([office.id]);
    });

    it('answers, without failing, when only stop words or punctuation are typed', async () => {
      const { request } = await asWider(await createStaffMember());
      for (const q of ['the and', 'of the']) {
        expect((await request(`/api/search/threads?${new URLSearchParams({ q })}`)).status).toBe(
          200,
        );
        expect((await request(`/api/search/channels?${new URLSearchParams({ q })}`)).status).toBe(
          200,
        );
      }
      const punctuation = await request(`/api/search/threads?${new URLSearchParams({ q: '&|!' })}`);
      expect(await punctuation.json()).toEqual({ threads: [], nextCursor: null });
    });
  });

  describe('Never matches', () => {
    it('people’s names: an author’s, or a Mention’s', async () => {
      const surname = unique();
      const named = await createStaffMember({ name: `Laura ${surname}` });
      const channel = await insertChannel({
        members: [{ staffId: named.id, channelAdmin: true }],
      });
      await insertThread({ channelId: channel.id, authorId: named.id, title: 'Heater' });
      const { request, threads } = await as(named);
      const started = await request(`/api/channels/${channel.id}/threads`, {
        method: 'POST',
        body: {
          title: 'Boiler',
          body: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', text: 'Ask ' },
                  {
                    type: 'mention',
                    attrs: { id: named.id, label: named.name, mentionSuggestionChar: '@' },
                  },
                  { type: 'text', text: ' about the boiler' },
                ],
              },
            ],
          },
        },
      });
      expect(started.status).toBe(201);
      const threadId = ((await started.json()) as ThreadView).id;
      expect((await threads({ q: surname })).threads).toEqual([]);
      // The words around the Mention still match.
      expect(idsOf(await threads({ q: 'ask about boiler' }))).toContain(threadId);
    });

    it('Attachment filenames', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const thread = await insertThread({ channelId: channel.id, authorId: author.id });
      await insertAttachment({
        uploaderId: author.id,
        channelId: channel.id,
        threadId: thread.id,
        filename: `${word}.pdf`,
      });
      const { threads } = await asWider(await createStaffMember());
      expect((await threads({ q: word })).threads).toEqual([]);
    });

    it('deleted Thread Responses or deleted Threads', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const kept = await insertThread({ channelId: channel.id, authorId: author.id });
      const response = await insertThreadResponse({
        threadId: kept.id,
        channelId: channel.id,
        authorId: author.id,
        bodyText: `${word} spare keys`,
      });
      const gone = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        title: `${word} spare keys`,
      });
      const { request, threads } = await as(author);
      expect(new Set(idsOf(await threads({ q: word })))).toEqual(new Set([kept.id, gone.id]));
      const base = `/api/channels/${channel.id}/threads`;
      expect(
        (await request(`${base}/${kept.id}/responses/${response.id}`, { method: 'DELETE' })).status,
      ).toBe(204);
      expect((await request(`${base}/${gone.id}`, { method: 'DELETE' })).status).toBe(204);
      expect((await threads({ q: word })).threads).toEqual([]);
    });
  });

  describe('Visibility', () => {
    async function privateRoom(word: string) {
      const [member, adminMember] = await Promise.all([
        createStaffMember(),
        createStaffMember({ role: 'admin' }),
      ]);
      const channel = await insertChannel({
        visibility: 'private',
        name: `Owners ${word}`,
        members: [{ staffId: member.id, channelAdmin: true }, { staffId: adminMember.id }],
      });
      const thread = await insertThread({
        channelId: channel.id,
        authorId: member.id,
        title: `${word} accounts`,
      });
      const other = await insertThread({ channelId: channel.id, authorId: member.id });
      await insertThreadResponse({
        threadId: other.id,
        channelId: channel.id,
        authorId: member.id,
        bodyText: `${word} payroll`,
      });
      return { channel, member, adminMember, threadIds: [thread.id, other.id] };
    }

    it.each([
      ['a Member', 'member'],
      ['a company Admin', 'admin'],
    ] as const)(
      'keeps a Private channel’s Channel, Threads and Thread Responses from %s who isn’t in it',
      async (_name, role) => {
        const word = unique();
        const room = await privateRoom(word);
        const { request, threads, channels } = await as(await createStaffMember({ role }));
        for (const scope of ['my_channels', 'my_channels_and_public']) {
          expect((await channels(word, { scope })).channels).toEqual([]);
          expect((await threads({ q: word, scope })).threads).toEqual([]);
        }
        // Naming it in the In chip doesn't reach it either: it's not found.
        const inIt = await request(
          `/api/search/threads?${new URLSearchParams({ q: word, in: room.channel.id })}`,
        );
        expect(inIt.status).toBe(404);
      },
    );

    it.each(['member', 'admin'] as const)(
      'finds a %s only the Thread shared with them in a Private channel, in every scope',
      async (role) => {
        const word = unique();
        const { member, channel, threadIds } = await privateRoom(word);
        const [id = ''] = threadIds;
        const sharee = await createStaffMember({ role });
        const thread = { id, channelId: channel.id };
        await insertThreadShare({ thread, staffId: sharee.id, sharedBy: member.id });
        for (const { threads, channels } of [await as(sharee), await asWider(sharee)]) {
          expect(idsOf(await threads({ q: word }))).toEqual([id]);
          expect(idsOf(await threads({ q: word, in: channel.id }))).toEqual([id]);
          expect((await channels(word)).channels).toEqual([]);
        }
        await asOwner((query) =>
          query('update channel set archived_at = now(), archived_by = $2 where id = $1', [
            channel.id,
            member.id,
          ]),
        );
        expect(idsOf(await (await asWider(sharee)).threads({ q: word }))).toEqual([]);
      },
    );

    it('finds a Private channel’s content for its members, company Admins included', async () => {
      const word = unique();
      const room = await privateRoom(word);
      for (const staff of [room.member, room.adminMember]) {
        const { threads, channels } = await as(staff);
        expect((await channels(word)).channels.map((c) => c.id)).toEqual([room.channel.id]);
        expect(new Set(idsOf(await threads({ q: word })))).toEqual(new Set(room.threadIds));
        expect(new Set(idsOf(await threads({ q: word, in: room.channel.id })))).toEqual(
          new Set(room.threadIds),
        );
      }
    });

    it('still finds content by a Deactivated Staff member', async () => {
      const word = unique();
      const { channel } = await publicChannel();
      const gone = await createStaffMember({ deactivated: true });
      const thread = await insertThread({
        channelId: channel.id,
        authorId: gone.id,
        title: `${word} handover`,
      });
      const { threads } = await asWider(await createStaffMember());
      const [result] = (await threads({ q: word })).threads;
      expect(result?.id).toBe(thread.id);
      expect(result?.author).toEqual({ staffId: gone.id, name: gone.name, isDeactivated: true });
    });
  });

  describe('Results', () => {
    it('shows each Thread once, with the matching Thread Response’s snippet', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const thread = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        title: 'Rota',
      });
      await insertThreadResponse({
        threadId: thread.id,
        channelId: channel.id,
        authorId: author.id,
        bodyText: `First ${word} note`,
        createdAt: at(10),
      });
      const latest = await insertThreadResponse({
        threadId: thread.id,
        channelId: channel.id,
        authorId: author.id,
        bodyText: `Moved the ${word} to Monday`,
        createdAt: at(5),
      });
      const { threads } = await asWider(await createStaffMember());
      const page = await threads({ q: word });
      expect(page.threads).toHaveLength(1);
      expect(page.threads[0]?.response?.id).toBe(latest.id);
      expect(page.threads[0]?.response?.author.staffId).toBe(author.id);
      expect(page.threads[0]?.snippet).toEqual([
        { text: 'Moved the ', match: false },
        { text: word, match: true },
        { text: ' to Monday', match: false },
      ]);
    });

    it('prefers the Thread’s own match, with its description as the snippet', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const thread = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        title: `${word} rota`,
        bodyText: 'Who covers Friday?',
      });
      await insertThreadResponse({
        threadId: thread.id,
        channelId: channel.id,
        authorId: author.id,
        bodyText: `${word} again`,
      });
      const { threads } = await asWider(await createStaffMember());
      const [result] = (await threads({ q: word })).threads;
      expect(result?.response).toBeNull();
      expect(result?.snippet).toEqual([{ text: 'Who covers Friday?', match: false }]);
    });

    it('carries the Thread number in its Channel', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      await insertThread({ channelId: channel.id, authorId: author.id });
      const second = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        title: `${word} timetable`,
      });
      const { threads } = await asWider(await createStaffMember());
      expect((await threads({ q: word })).threads.map((t) => [t.id, t.number])).toEqual([
        [second.id, 2],
      ]);
    });

    it('breaks ties by Latest activity, newest first, and marks Archived channels', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const archived = await publicChannel({ archived: true, name: `Old ${word}` });
      const older = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        title: word,
        latestActivityAt: at(30),
      });
      const newer = await insertThread({
        channelId: archived.channel.id,
        authorId: archived.author.id,
        title: word,
        latestActivityAt: at(1),
      });
      const { threads, channels } = await asWider(await createStaffMember());
      const page = await threads({ q: word });
      expect(page.threads.map((t) => [t.id, t.channelIsArchived])).toEqual([
        [newer.id, true],
        [older.id, false],
      ]);
      expect(page.threads[0]?.channelName).toBe(`Old ${word}`);
      expect((await channels(word)).channels).toEqual([
        expect.objectContaining({ id: archived.channel.id, isArchived: true, isMember: false }),
      ]);
    });

    it('breaks ties between Channels by the Latest activity of their Threads', async () => {
      const word = unique();
      const quiet = await publicChannel({ name: `${word} quiet` });
      const busy = await publicChannel({ name: `${word} busy` });
      await insertThread({
        channelId: quiet.channel.id,
        authorId: quiet.author.id,
        latestActivityAt: at(60),
      });
      await insertThread({
        channelId: busy.channel.id,
        authorId: busy.author.id,
        latestActivityAt: at(1),
      });
      const { channels } = await asWider(await createStaffMember());
      expect((await channels(word)).channels.map((c) => c.id)).toEqual([
        busy.channel.id,
        quiet.channel.id,
      ]);
    });

    it('loads Threads 50 at a time', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const ids: string[] = [];
      for (let i = 0; i <= THREAD_PAGE_SIZE; i++) {
        const thread = await insertThread({
          channelId: channel.id,
          authorId: author.id,
          title: word,
          latestActivityAt: at(i),
        });
        ids.push(thread.id);
      }
      const { threads } = await asWider(await createStaffMember());
      const first = await threads({ q: word });
      expect(idsOf(first)).toEqual(ids.slice(0, THREAD_PAGE_SIZE));
      const second = await threads({ q: word, after: first.nextCursor ?? '' });
      expect(idsOf(second)).toEqual(ids.slice(THREAD_PAGE_SIZE));
      expect(second.nextCursor).toBeNull();
    });

    it('loads a smaller page when asked, as the search dialog does', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const ids: string[] = [];
      for (let i = 0; i < 7; i++) {
        const thread = await insertThread({
          channelId: channel.id,
          authorId: author.id,
          title: word,
          latestActivityAt: at(i),
        });
        ids.push(thread.id);
      }
      const { threads } = await asWider(await createStaffMember());
      const first = await threads({ q: word, limit: '5' });
      expect(idsOf(first)).toEqual(ids.slice(0, 5));
      const second = await threads({ q: word, limit: '5', after: first.nextCursor ?? '' });
      expect(idsOf(second)).toEqual(ids.slice(5));
      expect(second.nextCursor).toBeNull();
    });

    it.each(['0', '51', '2.5', 'abc'])('refuses a page of %s Threads', async (limit) => {
      const { request } = await asWider(await createStaffMember());
      const res = await request(`/api/search/threads?${new URLSearchParams({ q: 'rota', limit })}`);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { issues: [{ path: 'limit', message: 'Ask for 1 to 50 Threads.' }] },
      });
    });
  });

  describe('Best match and Newest first', () => {
    const body = (word: string) =>
      `The heating engineer comes on Friday, so please leave ${word} by the door`;

    it('puts an old Thread matching in its title above a new one matching in its text', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const inTitle = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        title: `The ${word} for the front door`,
        latestActivityAt: at(60 * 24 * 90),
      });
      const inText = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        bodyText: `${body(word)}. ${word}, ${word}.`,
        latestActivityAt: at(1),
      });
      const { threads } = await as(author);
      expect(idsOf(await threads({ q: word }))).toEqual([inTitle.id, inText.id]);
      expect(idsOf(await threads({ q: word, sort: 'best_match' }))).toEqual([
        inTitle.id,
        inText.id,
      ]);
      expect(idsOf(await threads({ q: word, sort: 'newest_first' }))).toEqual([
        inText.id,
        inTitle.id,
      ]);
    });

    it('keeps a title or name match on top when two typed words match the same word in it', async () => {
      const word = unique();
      const { author, channel } = await publicChannel({ name: `${word}` });
      const where = { channelId: channel.id, authorId: author.id };
      const inTitle = await insertThread({ ...where, title: word, latestActivityAt: at(60) });
      const inText = await insertThread({
        ...where,
        bodyText: `Ask about ${word} ${word}s today`,
        latestActivityAt: at(1),
      });
      const described = await insertChannel({
        members: [{ staffId: author.id, channelAdmin: true }],
      });
      await asOwner((sql) =>
        sql('update channel set description = $2 where id = $1', [
          described.id,
          `About ${word} ${word}s`,
        ]),
      );
      const { threads, channels } = await as(author);
      // The second word is still being typed, so it matches the first one's word too.
      const q = `${word} ${word.slice(0, 4)}`;
      expect(idsOf(await threads({ q }))).toEqual([inTitle.id, inText.id]);
      expect((await channels(q)).channels.map((c) => c.id)).toEqual([channel.id, described.id]);
    });

    it('ranks a Thread by its best match, and shows its best-matching Thread Response', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const where = { channelId: channel.id, authorId: author.id };
      const strong = await insertThread({ ...where, latestActivityAt: at(60) });
      const best = await insertThreadResponse({
        ...where,
        threadId: strong.id,
        bodyText: `${word} here, ${word} there, ${word} everywhere`,
        createdAt: at(90),
      });
      await insertThreadResponse({
        ...where,
        threadId: strong.id,
        bodyText: body(word),
        createdAt: at(60),
      });
      const weak = await insertThread({
        ...where,
        bodyText: body(word),
        latestActivityAt: at(1),
      });
      const { threads } = await as(author);
      const byBest = await threads({ q: word });
      expect(idsOf(byBest)).toEqual([strong.id, weak.id]);
      expect(byBest.threads[0]?.response?.id).toBe(best.id);
      // Newest first changes the order, not the Thread Response shown.
      const byNewest = await threads({ q: word, sort: 'newest_first' });
      expect(idsOf(byNewest)).toEqual([weak.id, strong.id]);
      expect(byNewest.threads[1]?.response?.id).toBe(best.id);
    });

    it('ranks a Thread that matches itself by a better Thread Response, still showing its own text', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const where = { channelId: channel.id, authorId: author.id };
      const both = await insertThread({ ...where, bodyText: body(word), latestActivityAt: at(60) });
      await insertThreadResponse({
        ...where,
        threadId: both.id,
        bodyText: `${word} here, ${word} there, ${word} everywhere`,
      });
      const own = await insertThread({ ...where, bodyText: body(word), latestActivityAt: at(1) });
      const { threads } = await as(author);
      const page = await threads({ q: word });
      expect(idsOf(page)).toEqual([both.id, own.id]);
      expect(page.threads[0]?.response).toBeNull();
    });

    it('with From, ranks only by what that person wrote', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const from = await createStaffMember();
      // Someone else's title matches better, but only the Thread Response is theirs.
      const othersThread = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        title: word,
        latestActivityAt: at(1),
      });
      await insertThreadResponse({
        threadId: othersThread.id,
        channelId: channel.id,
        authorId: from.id,
        bodyText: body(word),
      });
      const theirs = await insertThread({
        channelId: channel.id,
        authorId: from.id,
        title: `Asking about the ${word}`,
        latestActivityAt: at(60),
      });
      const { threads } = await as(author);
      expect(idsOf(await threads({ q: word, from: from.id }))).toEqual([
        theirs.id,
        othersThread.id,
      ]);
    });

    it.each(['best_match', 'newest_first'])(
      'loads every Thread once, page by page, by %s',
      async (sort) => {
        const word = unique();
        const { author, channel } = await publicChannel();
        const where = { channelId: channel.id, authorId: author.id };
        const same = at(30);
        const inTitle = async (latestActivityAt: Date) =>
          (await insertThread({ ...where, title: word, latestActivityAt })).id;
        const inText = async (latestActivityAt: Date) =>
          (await insertThread({ ...where, bodyText: body(word), latestActivityAt })).id;
        const inResponse = async (latestActivityAt: Date) => {
          const { id } = await insertThread({ ...where, latestActivityAt });
          await insertThreadResponse({ ...where, threadId: id, bodyText: `${word} ${word}` });
          return id;
        };
        const t50 = await inTitle(at(50));
        const t40 = await inTitle(at(40));
        const r20 = await inResponse(at(20));
        const b10 = await inText(at(10));
        // Tied on both rank and Latest activity: the Thread ID decides.
        const tied = [await inText(same), await inText(same), await inText(same)].sort().reverse();
        const expected =
          sort === 'best_match' ? [t40, t50, r20, b10, ...tied] : [b10, r20, ...tied, t40, t50];

        const { threads } = await as(author);
        const seen: string[] = [];
        let after: string | null = null;
        do {
          const page: ThreadSearchPage = await threads({
            q: word,
            sort,
            limit: '2',
            ...(after ? { after } : {}),
          });
          seen.push(...idsOf(page));
          after = page.nextCursor;
        } while (after && seen.length < 20);
        expect(seen).toEqual(expected);
      },
    );

    it('loads the next page after a Thread the Status chip has since left out', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const where = { channelId: channel.id, authorId: author.id, title: word };
      const first = await insertThread({ ...where, latestActivityAt: at(1) });
      const second = await insertThread({ ...where, latestActivityAt: at(2) });
      const { threads } = await as(author);
      const query = { q: word, status: 'open', limit: '1' };
      const page = await threads(query);
      expect(idsOf(page)).toEqual([first.id]);
      await asOwner((sql) =>
        sql('update thread set resolved_at = now(), resolved_by = $2 where id = $1', [
          first.id,
          author.id,
        ]),
      );
      expect(idsOf(await threads({ ...query, after: page.nextCursor ?? '' }))).toEqual([second.id]);
    });

    it('by Best match, pages through very low ranks, the closest words first', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const ids: string[] = [];
      for (const gap of [16, 20, 24, 27]) {
        const thread = await insertThread({
          channelId: channel.id,
          authorId: author.id,
          bodyText: `${word} ${'filler '.repeat(gap)}boiler`,
        });
        ids.push(thread.id);
      }
      const { threads } = await as(author);
      const seen: string[] = [];
      let after: string | null = null;
      do {
        const page: ThreadSearchPage = await threads({
          q: `${word} boiler`,
          limit: '1',
          ...(after ? { after } : {}),
        });
        seen.push(...idsOf(page));
        after = page.nextCursor;
      } while (after && seen.length < 10);
      expect(seen).toEqual(ids);
    });

    it('by Best match, loads the next page after a Thread that was since edited or deleted', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const where = { channelId: channel.id, authorId: author.id, title: word };
      const first = await insertThread({ ...where, latestActivityAt: at(1) });
      const second = await insertThread({ ...where, latestActivityAt: at(2) });
      const { threads } = await as(author);
      const query = { q: word, limit: '1' };
      const page = await threads(query);
      expect(idsOf(page)).toEqual([first.id]);
      const next = async () => idsOf(await threads({ ...query, after: page.nextCursor ?? '' }));
      await asOwner((sql) => sql(`update thread set title = 'Moved' where id = $1`, [first.id]));
      expect(await next()).toEqual([second.id]);
      await asOwner((sql) => sql('delete from thread where id = $1', [first.id]));
      expect(await next()).toEqual([second.id]);
    });

    it('counts a Channel’s name for more than its description', async () => {
      const word = unique();
      const member = await createStaffMember();
      const members = [{ staffId: member.id, channelAdmin: true }];
      const named = await insertChannel({ name: `The ${word} team`, members });
      const described = await insertChannel({ members });
      await asOwner(async (sql) => {
        await sql('update channel set description = $2 where id = $1', [
          described.id,
          `${word}, ${word} and more ${word}`,
        ]);
        await sql(`update channel set created_at = now() - interval '90 days' where id = $1`, [
          named.id,
        ]);
      });
      const { channels } = await as(member);
      const ids = async (query: Record<string, string>) =>
        (await channels(word, query)).channels.map((c) => c.id);
      expect(await ids({})).toEqual([named.id, described.id]);
      expect(await ids({ sort: 'newest_first' })).toEqual([described.id, named.id]);
    });
  });

  describe('Scope', () => {
    it('finds only My Channels by default, and every Public channel in the wider scope', async () => {
      const word = unique();
      const staff = await createStaffMember();
      const members = [{ staffId: staff.id, channelAdmin: true }];
      const other = await createStaffMember();
      const mine = [
        await insertChannel({ name: `${word} one`, members }),
        await insertChannel({ name: `${word} two`, visibility: 'private', members }),
        await insertChannel({ name: `${word} three`, archived: true, members }),
      ];
      const notJoined = await insertChannel({
        name: `${word} four`,
        members: [{ staffId: other.id, channelAdmin: true }],
      });
      const threadIn = async (channelId: string) => {
        const { id } = await insertThread({ channelId, authorId: other.id });
        await insertThreadResponse({ threadId: id, channelId, authorId: other.id, bodyText: word });
        return id;
      };
      const mineThreads = await Promise.all(mine.map((c) => threadIn(c.id)));
      const notJoinedThread = await threadIn(notJoined.id);

      const { threads, channels } = await as(staff);
      const channelIds = async (query: Record<string, string>) =>
        new Set((await channels(word, query)).channels.map((c) => c.id));
      const mineIds = mine.map((c) => c.id);
      expect(await channelIds({})).toEqual(new Set(mineIds));
      expect(await channelIds({ scope: 'my_channels' })).toEqual(new Set(mineIds));
      expect(await channelIds(WIDER)).toEqual(new Set([...mineIds, notJoined.id]));
      expect(new Set(idsOf(await threads({ q: word })))).toEqual(new Set(mineThreads));
      expect(new Set(idsOf(await threads({ q: word, ...WIDER })))).toEqual(
        new Set([...mineThreads, notJoinedThread]),
      );
    });

    it('counts a Shared Thread as My Channels, but nothing else in its Channel', async () => {
      const word = unique();
      const { author, channel } = await publicChannel({ name: `Rooms ${word}` });
      const where = { channelId: channel.id, authorId: author.id };
      const byTitle = await insertThread({ ...where, title: word });
      const byResponse = await insertThread(where);
      const response = await insertThreadResponse({
        ...where,
        threadId: byResponse.id,
        bodyText: `${word} spare keys`,
      });
      const notShared = await insertThread({ ...where, title: word });
      const [staff, someoneElse] = await Promise.all([createStaffMember(), createStaffMember()]);
      await insertThreadShare({ thread: byTitle, staffId: staff.id });
      await insertThreadShare({ thread: byResponse, staffId: staff.id });
      // Another person's share gives this one nothing.
      await insertThreadShare({ thread: notShared, staffId: someoneElse.id });

      const { threads, channels } = await as(staff);
      const page = await threads({ q: word });
      expect(idsOf(page)).toEqual([byTitle.id, byResponse.id]);
      expect(page.threads[1]?.response?.id).toBe(response.id);
      expect((await channels(word)).channels).toEqual([]);
    });

    it('leaves out a Shared Thread in an Archived channel, which the wider scope finds', async () => {
      const word = unique();
      const { author, channel } = await publicChannel({ archived: true });
      const thread = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        title: word,
      });
      const staff = await createStaffMember();
      await insertThreadShare({ thread, staffId: staff.id });
      const { threads } = await as(staff);
      expect(idsOf(await threads({ q: word }))).toEqual([]);
      expect(idsOf(await threads({ q: word, ...WIDER }))).toEqual([thread.id]);
    });

    it('In: overrides it, for a Public channel they haven’t joined', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const thread = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        title: word,
      });
      const { threads } = await as(await createStaffMember());
      expect(idsOf(await threads({ q: word }))).toEqual([]);
      for (const scope of ['my_channels', 'my_channels_and_public']) {
        expect(idsOf(await threads({ q: word, in: channel.id, scope }))).toEqual([thread.id]);
      }
    });
  });

  describe('Chips', () => {
    it('Status: Resolved threads by default, or only Open or only Resolved', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const open = await insertThread({ channelId: channel.id, authorId: author.id, title: word });
      const resolved = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        title: word,
        resolved: true,
      });
      const { threads } = await asWider(await createStaffMember());
      expect(new Set(idsOf(await threads({ q: word })))).toEqual(new Set([open.id, resolved.id]));
      expect(idsOf(await threads({ q: word, status: 'open' }))).toEqual([open.id]);
      expect(idsOf(await threads({ q: word, status: 'resolved' }))).toEqual([resolved.id]);
    });

    it('In: one Channel', async () => {
      const word = unique();
      const one = await publicChannel();
      const two = await publicChannel();
      const inOne = await insertThread({
        channelId: one.channel.id,
        authorId: one.author.id,
        title: word,
      });
      await insertThread({ channelId: two.channel.id, authorId: two.author.id, title: word });
      const { threads } = await asWider(await createStaffMember());
      expect(idsOf(await threads({ q: word, in: one.channel.id }))).toEqual([inOne.id]);
    });

    it('From: what that person wrote, a Deactivated Staff member included', async () => {
      const word = unique();
      const { author, channel } = await publicChannel();
      const from = await createStaffMember({ deactivated: true });
      const theirThread = await insertThread({
        channelId: channel.id,
        authorId: from.id,
        title: word,
      });
      const othersThread = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        title: word,
      });
      const theirResponse = await insertThreadResponse({
        threadId: othersThread.id,
        channelId: channel.id,
        authorId: from.id,
        bodyText: `${word} from them`,
      });
      await insertThread({ channelId: channel.id, authorId: author.id, title: `${word} other` });
      const { threads } = await asWider(await createStaffMember());
      const page = await threads({ q: word, from: from.id });
      expect(new Set(idsOf(page))).toEqual(new Set([theirThread.id, othersThread.id]));
      // Another person's Thread is found through their Thread Response.
      expect(page.threads.find((t) => t.id === othersThread.id)?.response?.id).toBe(
        theirResponse.id,
      );
    });
  });

  describe('GET /api/search/people', () => {
    it('lists everyone who has joined, Deactivated included, but not Invited people', async () => {
      const [active, deactivated, invited] = await Promise.all([
        createStaffMember(),
        createStaffMember({ deactivated: true }),
        createInvitedStaffMember(),
      ]);
      const { request } = await as(active);
      const res = await request('/api/search/people');
      expect(res.status).toBe(200);
      const { people } = (await res.json()) as SearchPeople;
      expect(people).toContainEqual({
        staffId: active.id,
        name: active.name,
        isDeactivated: false,
      });
      expect(people).toContainEqual({
        staffId: deactivated.id,
        name: deactivated.name,
        isDeactivated: true,
      });
      expect(people.map((p) => p.staffId)).not.toContain(invited.id);
    });
  });
});
