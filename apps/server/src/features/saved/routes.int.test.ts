// The Saved routes, and how Saved Threads change who gets a Ping and what losing access
// keeps, through the real app: what they answer, beyond the permission matrix's allow and
// deny statuses.
import {
  type SavedItem,
  type SavedPage,
  type SavedSummary,
  THREAD_PAGE_SIZE,
  type ThreadPage,
  type ThreadResponseList,
  type ThreadResponseView,
  type ThreadView,
} from '@ping/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  asOwner,
  createStaffMember,
  insertChannel,
  insertThread,
  insertThreadResponse,
  insertThreadShare,
  type StaffFixture,
} from '../../db/test-support';
import { createTestApp, jsonHeaders, signIn, type TestApp } from '../../test/test-app';

const doc = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

/** staff ID → Ping count for the Thread, read as the owner. */
const pingsOf = async (threadId: string) =>
  Object.fromEntries(
    (
      await asOwner((query) =>
        query<{ staff_id: string; count: number }>(
          'select staff_id, count from ping where thread_id = $1',
          [threadId],
        ),
      )
    ).rows.map((row) => [row.staff_id, row.count]),
  );

/** How many Saved rows a Staff member has in the Channel, read as the owner. */
const savedCountOf = async (staffId: string, channelId: string) => {
  const saved = await asOwner((query) =>
    query<{ n: number }>(
      'select count(*)::int as n from saved_thread where staff_id = $1 and channel_id = $2',
      [staffId, channelId],
    ),
  );
  return saved.rows[0]?.n;
};

describe('Saved', () => {
  let testApp: TestApp;
  beforeAll(() => {
    testApp = createTestApp();
  });
  afterAll(async () => {
    await testApp.close();
  });

  async function as(staff: StaffFixture) {
    const cookie = await signIn(testApp, staff);
    return (path: string, init: { method?: string; body?: unknown } = {}) =>
      testApp.app.request(path, {
        method: init.method ?? 'GET',
        headers: jsonHeaders({ cookie }),
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      });
  }

  /** A Channel with its Channel admin (the author), another member, and a Thread. */
  async function room(visibility: 'public' | 'private' = 'public', name?: string) {
    const [author, member] = await Promise.all([createStaffMember(), createStaffMember()]);
    const channel = await insertChannel({
      visibility,
      ...(name ? { name } : {}),
      members: [{ staffId: author.id, channelAdmin: true }, { staffId: member.id }],
    });
    const base = `/api/channels/${channel.id}`;
    const authorRequest = await as(author);
    const res = await authorRequest(`${base}/threads`, {
      method: 'POST',
      body: { title: 'Rota', body: doc('Who has Friday?') },
    });
    expect(res.status).toBe(201);
    const threadId = ((await res.json()) as ThreadView).id;
    const respond = async (text = 'Anyone?') => {
      const sent = await authorRequest(`${base}/threads/${threadId}/responses`, {
        method: 'POST',
        body: { body: doc(text) },
      });
      expect(sent.status).toBe(201);
      const { id } = (await sent.json()) as ThreadResponseView;
      return { id, saved: `${base}/threads/${threadId}/responses/${id}/saved` };
    };
    return {
      author,
      member,
      channel,
      base,
      threadId,
      thread: `${base}/threads/${threadId}`,
      respond,
    };
  }

  describe('Saving', () => {
    it('Acknowledges the Ping, and removing from Saved leaves a later one alone', async () => {
      const r = await room();
      const member = await as(r.member);
      expect(await pingsOf(r.threadId)).toEqual({ [r.member.id]: 1 });
      expect((await member(`${r.thread}/saved`, { method: 'PUT' })).status).toBe(204);
      expect(await pingsOf(r.threadId)).toEqual({});
      await r.respond();
      expect(await pingsOf(r.threadId)).toEqual({ [r.member.id]: 1 });
      expect((await member(`${r.thread}/saved`, { method: 'DELETE' })).status).toBe(204);
      expect(await pingsOf(r.threadId)).toEqual({ [r.member.id]: 1 });
    });

    it('lists Saved Threads newest saved first, with the Channel name and the Saved marker', async () => {
      // Channel names are unique, and the database is shared by every test in this file.
      const suffix = Date.now();
      const first = await room('public', `Front desk ${suffix}`);
      const second = await room('public', `Teaching ${suffix}`);
      const reader = await createStaffMember();
      const request = await as(reader);
      await request(`${first.thread}/saved`, { method: 'PUT' });
      await request(`${second.thread}/saved`, { method: 'PUT' });
      // Saving again keeps its place.
      await request(`${first.thread}/saved`, { method: 'PUT' });
      const page = (await (await request('/api/saved')).json()) as SavedPage;
      expect(page.nextCursor).toBeNull();
      expect(
        page.threads.map((t) => ({ id: t.id, channelName: t.channelName, isSaved: t.isSaved })),
      ).toEqual([
        { id: second.threadId, channelName: `Teaching ${suffix}`, isSaved: true },
        { id: first.threadId, channelName: `Front desk ${suffix}`, isSaved: true },
      ]);
    });

    it('marks the Thread Saved on its row and in the Thread view, for the saver only', async () => {
      const r = await room();
      const member = await as(r.member);
      const author = await as(r.author);
      await member(`${r.thread}/saved`, { method: 'PUT' });
      const rows = (await (await member(`${r.base}/threads`)).json()) as ThreadPage;
      expect(rows.threads[0]?.isSaved).toBe(true);
      const view = (await (await member(r.thread)).json()) as ThreadView;
      expect(view.isSaved).toBe(true);
      const theirs = (await (await author(r.thread)).json()) as ThreadView;
      expect(theirs.isSaved).toBe(false);
    });

    it('lists nothing for a Staff member with nothing Saved', async () => {
      const request = await as(await createStaffMember());
      expect(await (await request('/api/saved')).json()).toEqual({
        items: [],
        threads: [],
        nextCursor: null,
      });
    });

    it('answers 404 for a Thread in another Channel', async () => {
      const r = await room();
      const other = await room();
      const member = await as(r.member);
      const res = await member(`${r.base}/threads/${other.threadId}/saved`, { method: 'PUT' });
      expect(res.status).toBe(404);
    });
  });

  describe('Saving a Thread Response', () => {
    type AsStaff = Awaited<ReturnType<typeof as>>;
    const listSaved = async (request: AsStaff, after?: string | null) => {
      const res = await request(`/api/saved${after ? `?after=${after}` : ''}`);
      expect(res.status).toBe(200);
      return (await res.json()) as SavedPage;
    };
    const countSaved = async (request: AsStaff) =>
      ((await (await request('/api/saved/summary')).json()) as SavedSummary).count;
    /** What an item is, and its ID, in the list's order. */
    const idsOf = (page: SavedPage) =>
      (page.items ?? []).map((item: SavedItem) =>
        item.kind === 'thread' ? ['thread', item.thread.id] : ['response', item.response.id],
      );

    it('Acknowledges the Thread’s Ping, and removing it leaves a later one alone', async () => {
      const r = await room();
      const response = await r.respond();
      await r.respond('And Saturday?');
      const member = await as(r.member);
      // The Ping covers the other new Thread Response too.
      expect(await pingsOf(r.threadId)).toEqual({ [r.member.id]: 3 });
      expect((await member(response.saved, { method: 'PUT' })).status).toBe(204);
      expect(await pingsOf(r.threadId)).toEqual({});
      await r.respond();
      expect((await member(response.saved, { method: 'DELETE' })).status).toBe(204);
      expect(await pingsOf(r.threadId)).toEqual({ [r.member.id]: 1 });
      expect(await countSaved(member)).toBe(0);
    });

    it('lists it with its own text and author, and its Thread and Channel', async () => {
      const name = `Front desk ${Date.now()}`;
      const r = await room('public', name);
      const response = await r.respond('The spare key is in room 2.');
      const member = await as(r.member);
      await member(response.saved, { method: 'PUT' });
      const page = await listSaved(member);
      expect(page.items).toEqual([
        {
          kind: 'thread_response',
          response: {
            id: response.id,
            author: { staffId: r.author.id, name: r.author.name, isDeactivated: false },
            createdAt: expect.any(String),
            preview: 'The spare key is in room 2.',
            thread: {
              id: r.threadId,
              channelId: r.channel.id,
              channelName: name,
              number: 1,
              title: 'Rota',
              resolvedAt: null,
            },
          },
        },
      ]);
      // A tab opened before this release reads only the Threads.
      expect(page.threads).toEqual([]);
    });

    it('marks a long one’s preview as cut short', async () => {
      const r = await room();
      const response = await r.respond('word '.repeat(100).trim());
      const member = await as(r.member);
      await member(response.saved, { method: 'PUT' });
      const [item] = (await listSaved(member)).items ?? [];
      const preview = item?.kind === 'thread_response' ? item.response.preview : '';
      expect(preview).toMatch(/^word word .*…$/);
      expect(preview).toHaveLength(401);
    });

    it('lists Threads and Thread Responses together, newest saved first', async () => {
      const r = await room();
      const first = await r.respond('One');
      const second = await r.respond('Two');
      const member = await as(r.member);
      await member(first.saved, { method: 'PUT' });
      await member(`${r.thread}/saved`, { method: 'PUT' });
      await member(second.saved, { method: 'PUT' });
      // Saving again keeps its place.
      await member(first.saved, { method: 'PUT' });
      const page = await listSaved(member);
      expect(idsOf(page)).toEqual([
        ['response', second.id],
        ['thread', r.threadId],
        ['response', first.id],
      ]);
      expect(page.threads.map((t) => t.id)).toEqual([r.threadId]);
      expect(await countSaved(member)).toBe(3);
    });

    it('marks only that Thread Response Saved, for the saver only', async () => {
      const r = await room();
      const response = await r.respond();
      const other = await r.respond('And Saturday?');
      const member = await as(r.member);
      await member(response.saved, { method: 'PUT' });
      const marks = async (request: AsStaff) => {
        const list = (await (await request(`${r.thread}/responses`)).json()) as ThreadResponseList;
        return Object.fromEntries(list.responses.map((each) => [each.id, each.isSaved]));
      };
      expect(await marks(member)).toEqual({ [response.id]: true, [other.id]: false });
      expect(await marks(await as(r.author))).toEqual({ [response.id]: false, [other.id]: false });
      const view = (await (await member(r.thread)).json()) as ThreadView;
      expect(view.isSaved).toBe(false);
    });

    it('pages through both kinds, once each, past the first page', async () => {
      const reader = await createStaffMember();
      const channel = await insertChannel({
        members: [{ staffId: reader.id, channelAdmin: true }],
      });
      const thread = await insertThread({ channelId: channel.id, authorId: reader.id });
      const each = Array.from({ length: THREAD_PAGE_SIZE / 2 + 1 });
      const threads = await Promise.all(
        each.map(() => insertThread({ channelId: channel.id, authorId: reader.id })),
      );
      const responses = await Promise.all(
        each.map(() =>
          insertThreadResponse({
            threadId: thread.id,
            channelId: channel.id,
            authorId: reader.id,
          }),
        ),
      );
      // Saved a second apart, alternating, so the page ends between the two kinds.
      await asOwner(async (query) => {
        for (const [table, column, ids, offset] of [
          ['saved_thread', 'thread_id', threads, 0],
          ['saved_thread_response', 'thread_response_id', responses, 1],
        ] as const) {
          await query(
            `insert into ${table} (staff_id, channel_id, ${column}, saved_at)
             select $1, $2, id, now() - (n * 2 + $4) * interval '1 second'
               from unnest($3::uuid[]) with ordinality as saved (id, n)`,
            [reader.id, channel.id, ids.map((row) => row.id), offset],
          );
        }
      });
      const request = await as(reader);
      const first = await listSaved(request);
      const second = await listSaved(request, first.nextCursor);
      expect(first.items).toHaveLength(THREAD_PAGE_SIZE);
      expect(second.nextCursor).toBeNull();
      const expected = threads.flatMap((row, index) => [
        ['thread', row.id],
        ['response', responses[index]?.id],
      ]);
      expect([...idsOf(first), ...idsOf(second)]).toEqual(expected);
      expect(await countSaved(request)).toBe(expected.length);
      // The page's last item is deleted before Load more, which still carries on after it.
      const last = responses[THREAD_PAGE_SIZE / 2 - 1];
      const lastPath = `/api/channels/${channel.id}/threads/${thread.id}/responses/${last?.id}`;
      expect(idsOf(first).at(-1)).toEqual(['response', last?.id]);
      expect((await request(lastPath, { method: 'DELETE' })).status).toBe(204);
      expect(idsOf(await listSaved(request, first.nextCursor))).toEqual(idsOf(second));
      // A tab opened before the cursor carried its place sends only an ID.
      const [firstThread] = threads;
      expect(idsOf(await listSaved(request, firstThread?.id))[0]).toEqual(expected[1]);
    });

    it('leaves everyone’s Saved list when it’s deleted, whoever Saved it', async () => {
      const r = await room();
      const response = await r.respond();
      const [member, author] = await Promise.all([as(r.member), as(r.author)]);
      await member(response.saved, { method: 'PUT' });
      await author(response.saved, { method: 'PUT' });
      const deleted = await author(`${r.thread}/responses/${response.id}`, { method: 'DELETE' });
      expect(deleted.status).toBe(204);
      for (const request of [member, author]) {
        expect(await listSaved(request)).toEqual({ items: [], threads: [], nextCursor: null });
        expect(await countSaved(request)).toBe(0);
      }
      const left = await asOwner((query) =>
        query('select 1 from saved_thread_response where thread_response_id = $1', [response.id]),
      );
      expect(left.rowCount).toBe(0);
    });

    it('answers 404 for a deleted one, and for one in another Thread', async () => {
      const r = await room();
      const response = await r.respond();
      const elsewhere = await (await room()).respond();
      const member = await as(r.member);
      const inThisThread = `${r.thread}/responses/${elsewhere.id}/saved`;
      expect((await member(inThisThread, { method: 'PUT' })).status).toBe(404);
      await (await as(r.author))(`${r.thread}/responses/${response.id}`, { method: 'DELETE' });
      expect((await member(response.saved, { method: 'PUT' })).status).toBe(404);
      expect((await member(response.saved, { method: 'DELETE' })).status).toBe(404);
    });

    it('goes with their access to a Private channel, unless its Thread is still shared', async () => {
      const r = await room('private');
      const response = await r.respond();
      const member = await as(r.member);
      const other = await insertThread({ channelId: r.channel.id, authorId: r.author.id });
      const shared = await insertThreadResponse({
        threadId: other.id,
        channelId: r.channel.id,
        authorId: r.author.id,
      });
      await insertThreadShare({ thread: other, staffId: r.member.id, sharedBy: r.author.id });
      await member(response.saved, { method: 'PUT' });
      const sharedSaved = `${r.base}/threads/${other.id}/responses/${shared.id}/saved`;
      expect((await member(sharedSaved, { method: 'PUT' })).status).toBe(204);
      expect((await member(`${r.base}/leave`, { method: 'POST' })).status).toBe(204);
      expect(idsOf(await listSaved(member))).toEqual([['response', shared.id]]);
      expect(await countSaved(member)).toBe(1);
      // Unsharing ends it.
      const author = await as(r.author);
      const unshared = await author(`${r.base}/threads/${other.id}/share/${r.member.id}`, {
        method: 'DELETE',
      });
      expect(unshared.status).toBe(204);
      expect(idsOf(await listSaved(member))).toEqual([]);
    });
  });

  describe('the Saved count', () => {
    it('counts nothing for a Staff member with nothing Saved', async () => {
      const request = await as(await createStaffMember());
      const res = await request('/api/saved/summary');
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual<SavedSummary>({ count: 0 });
    });

    it('counts only the Staff member’s own Saved Threads', async () => {
      const r = await room();
      const other = await room();
      const member = await as(r.member);
      const author = await as(r.author);
      await member(`${r.thread}/saved`, { method: 'PUT' });
      await member(`${other.thread}/saved`, { method: 'PUT' });
      await author(`${r.thread}/saved`, { method: 'PUT' });
      expect(await (await member('/api/saved/summary')).json()).toEqual({ count: 2 });
      expect(await (await author('/api/saved/summary')).json()).toEqual({ count: 1 });
    });

    it('counts every Saved Thread, past the first page of the Saved list', async () => {
      const reader = await createStaffMember();
      const channel = await insertChannel({
        visibility: 'public',
        members: [{ staffId: reader.id, channelAdmin: true }],
      });
      const threads = await Promise.all(
        Array.from({ length: THREAD_PAGE_SIZE + 1 }, () =>
          insertThread({ channelId: channel.id, authorId: reader.id }),
        ),
      );
      await asOwner((query) =>
        query(
          `insert into saved_thread (staff_id, channel_id, thread_id)
           select $1, $2, unnest($3::uuid[])`,
          [reader.id, channel.id, threads.map((t) => t.id)],
        ),
      );
      const request = await as(reader);
      const page = (await (await request('/api/saved')).json()) as SavedPage;
      expect(page.threads).toHaveLength(THREAD_PAGE_SIZE);
      expect(page.nextCursor).not.toBeNull();
      expect(await (await request('/api/saved/summary')).json()).toEqual({
        count: THREAD_PAGE_SIZE + 1,
      });
    });

    it('stops counting a Thread once it’s deleted', async () => {
      const r = await room();
      const member = await as(r.member);
      await member(`${r.thread}/saved`, { method: 'PUT' });
      expect((await (await as(r.author))(r.thread, { method: 'DELETE' })).status).toBe(204);
      expect(await (await member('/api/saved/summary')).json()).toEqual({ count: 0 });
    });
  });

  describe('who gets a Ping for a new Thread Response', () => {
    it('leaves out someone who Saved the Thread in a Public channel they aren’t in', async () => {
      const r = await room();
      const reader = await createStaffMember();
      await (await as(reader))(`${r.thread}/saved`, { method: 'PUT' });
      await r.respond();
      expect(await pingsOf(r.threadId)).toEqual({ [r.member.id]: 2 });
    });

    it('stops Pinging someone who Saved the Thread once they leave a Public channel', async () => {
      const r = await room();
      const member = await as(r.member);
      await member(`${r.thread}/saved`, { method: 'PUT' });
      expect((await member(`${r.base}/leave`, { method: 'POST' })).status).toBe(204);
      await r.respond();
      expect(await pingsOf(r.threadId)).toEqual({});
    });
  });

  describe('losing access', () => {
    async function withSavedThread(visibility: 'public' | 'private') {
      const r = await room(visibility);
      const member = await as(r.member);
      expect((await member(`${r.thread}/saved`, { method: 'PUT' })).status).toBe(204);
      return { ...r, request: member };
    }

    it('keeps Saved when a member leaves a Public channel', async () => {
      const r = await withSavedThread('public');
      expect((await r.request(`${r.base}/leave`, { method: 'POST' })).status).toBe(204);
      expect(await savedCountOf(r.member.id, r.channel.id)).toBe(1);
      const page = (await (await r.request('/api/saved')).json()) as SavedPage;
      expect(page.threads.map((t) => t.id)).toEqual([r.threadId]);
    });

    it('drops Saved when a member leaves a Private channel', async () => {
      const r = await withSavedThread('private');
      expect((await r.request(`${r.base}/leave`, { method: 'POST' })).status).toBe(204);
      expect(await savedCountOf(r.member.id, r.channel.id)).toBe(0);
    });

    it('drops Saved when a Channel admin removes a member from a Private channel', async () => {
      const r = await withSavedThread('private');
      const author = await as(r.author);
      const res = await author(`${r.base}/members/${r.member.id}`, { method: 'DELETE' });
      expect(res.status).toBe(204);
      expect(await savedCountOf(r.member.id, r.channel.id)).toBe(0);
    });
  });
});
