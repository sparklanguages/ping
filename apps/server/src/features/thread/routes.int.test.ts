// The Thread routes through the real app: what they answer, beyond the permission
// matrix's allow and deny statuses.
import { randomUUID } from 'node:crypto';
import type { ThreadPage, ThreadView } from '@ping/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  asOwner,
  createStaffMember,
  insertChannel,
  insertThread,
  insertThreadResponse,
  type StaffFixture,
} from '../../db/test-support';
import { createTestApp, jsonHeaders, signIn, type TestApp } from '../../test/test-app';

const description = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Since Monday' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Room 2 is ', marks: [{ type: 'bold' }] },
        { type: 'text', text: 'cold' },
      ],
    },
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Call the plumber' }] }],
        },
      ],
    },
  ],
};

describe('Thread routes', () => {
  let testApp: TestApp;
  beforeAll(() => {
    testApp = createTestApp();
  });
  afterAll(async () => {
    await testApp.close();
  });

  async function as(staff: StaffFixture) {
    const cookie = await signIn(testApp, staff);
    return (path: string, init: { method?: string; body?: string } = {}) =>
      testApp.app.request(path, { ...init, headers: jsonHeaders({ cookie }) });
  }

  async function memberOfNewChannel() {
    const staff = await createStaffMember();
    const channel = await insertChannel({ members: [{ staffId: staff.id, channelAdmin: true }] });
    return { staff, channel, request: await as(staff) };
  }

  describe('POST /api/channels/:channelId/threads', () => {
    it('starts a Thread, trimming its title, and extracts its plain text', async () => {
      const { staff, channel, request } = await memberOfNewChannel();
      const res = await request(`/api/channels/${channel.id}/threads`, {
        method: 'POST',
        body: JSON.stringify({ title: '  Heater broken ', body: description }),
      });
      expect(res.status).toBe(201);
      const started = (await res.json()) as ThreadView;
      expect(started).toEqual({
        id: expect.any(String),
        channelId: channel.id,
        number: 1,
        title: 'Heater broken',
        body: description,
        author: { staffId: staff.id, name: staff.name, isDeactivated: false },
        isSystem: false,
        system: null,
        createdAt: expect.any(String),
        latestActivityAt: started.createdAt,
        responseCount: 0,
        reactions: [],
        canReact: true,
        pingCount: 0,
        isSaved: false,
        resolvedAt: null,
        mentionsYou: false,
        attachments: [],
        removedAttachments: [],
        attachmentCount: 0,
        mentionNames: {},
        edited: null,
        resolvedByName: null,
        canRespond: true,
        canRespondOnceReopened: false,
        ping: null,
        canResolve: true,
        canEdit: true,
        canDelete: true,
      });

      const stored = await asOwner((query) =>
        query<{ body_text: string; search_matches: boolean }>(
          `select body_text, search @@ plainto_tsquery('english', 'plumber heater') as search_matches
             from thread where id = $1`,
          [started.id],
        ),
      );
      expect(stored.rows[0]).toEqual({
        body_text: 'Since Monday\nRoom 2 is cold\nCall the plumber',
        search_matches: true,
      });

      const read = await request(`/api/channels/${channel.id}/threads/${started.id}`);
      expect(read.status).toBe(200);
      expect(await read.json()).toEqual(started);
    });

    it('refuses a description outside the allowlist, whatever the front end sent', async () => {
      const { channel, request } = await memberOfNewChannel();
      const res = await request(`/api/channels/${channel.id}/threads`, {
        method: 'POST',
        body: JSON.stringify({
          title: 'Sneaky',
          body: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'click',
                    marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
                  },
                ],
              },
            ],
          },
        }),
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: {
          code: 'validation',
          message: 'Links must start with http://, https:// or mailto:.',
          issues: [
            { path: 'body', message: 'Links must start with http://, https:// or mailto:.' },
          ],
        },
      });
      const count = await asOwner((query) =>
        query('select 1 from thread where channel_id = $1', [channel.id]),
      );
      expect(count.rowCount).toBe(0);
    });

    describe('Thread numbers (#217)', () => {
      const start = async (request: Awaited<ReturnType<typeof as>>, channelId: string) => {
        const res = await request(`/api/channels/${channelId}/threads`, {
          method: 'POST',
          body: JSON.stringify({ title: 'Numbered', body: description }),
        });
        expect(res.status).toBe(201);
        return (await res.json()) as ThreadView;
      };

      it('numbers each Channel’s Threads in the order they were started', async () => {
        const { channel, request } = await memberOfNewChannel();
        const other = await memberOfNewChannel();
        expect((await start(request, channel.id)).number).toBe(1);
        expect((await start(other.request, other.channel.id)).number).toBe(1);
        expect((await start(request, channel.id)).number).toBe(2);
      });

      it('never reuses a deleted Thread’s number, even the newest one', async () => {
        const { channel, request } = await memberOfNewChannel();
        await start(request, channel.id);
        const newest = await start(request, channel.id);
        const res = await request(`/api/channels/${channel.id}/threads/${newest.id}`, {
          method: 'DELETE',
        });
        expect(res.status).toBe(204);
        expect((await start(request, channel.id)).number).toBe(3);
      });

      it('gives Threads started at the same time different numbers', async () => {
        const { channel, request } = await memberOfNewChannel();
        const started = await Promise.all(
          Array.from({ length: 8 }, () => start(request, channel.id)),
        );
        expect(started.map((t) => t.number).sort((a, b) => a - b)).toEqual([
          1, 2, 3, 4, 5, 6, 7, 8,
        ]);
      });
    });

    it('tells a non-member of a Public channel to join first', async () => {
      const channel = await insertChannel({ visibility: 'public' });
      const request = await as(await createStaffMember());
      const res = await request(`/api/channels/${channel.id}/threads`, {
        method: 'POST',
        body: JSON.stringify({ title: 'Hello' }),
      });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({
        error: { code: 'forbidden', message: 'Join this Channel to start a Thread in it.' },
      });
    });
  });

  describe('GET /api/channels/:channelId/threads', () => {
    it('lists Threads by Latest activity, newest first, with author and a preview', async () => {
      const { staff, channel, request } = await memberOfNewChannel();
      const now = Date.now();
      const older = await insertThread({
        channelId: channel.id,
        authorId: staff.id,
        title: 'Older',
        bodyText: 'First line\nsecond   line',
        latestActivityAt: new Date(now - 60_000),
      });
      const newer = await insertThread({
        channelId: channel.id,
        authorId: staff.id,
        title: 'Newer',
        latestActivityAt: new Date(now),
      });
      const res = await request(`/api/channels/${channel.id}/threads`);
      expect(res.status).toBe(200);
      const page = (await res.json()) as ThreadPage;
      expect(page.nextCursor).toBeNull();
      expect(page.threads.map((t) => t.id)).toEqual([newer.id, older.id]);
      expect(page.threads[1]).toEqual({
        id: older.id,
        channelId: channel.id,
        number: 1,
        title: 'Older',
        preview: 'First line second line',
        author: { staffId: staff.id, name: staff.name, isDeactivated: false },
        isSystem: false,
        system: null,
        createdAt: new Date(now - 60_000).toISOString(),
        latestActivityAt: new Date(now - 60_000).toISOString(),
        responseCount: 0,
        reactions: [],
        canReact: true,
        pingCount: 0,
        isSaved: false,
        resolvedAt: null,
        mentionsYou: false,
        attachments: [],
        attachmentCount: 0,
      });
    });

    it('loads 50 at a time, and the next page starts after the cursor', async () => {
      const { staff, channel, request } = await memberOfNewChannel();
      const now = Date.now();
      for (let i = 0; i < 52; i++) {
        await insertThread({
          channelId: channel.id,
          authorId: staff.id,
          title: `Thread ${i}`,
          latestActivityAt: new Date(now - i * 1000),
        });
      }
      const first = (await (
        await request(`/api/channels/${channel.id}/threads`)
      ).json()) as ThreadPage;
      expect(first.threads).toHaveLength(50);
      expect(first.threads[0]?.title).toBe('Thread 0');
      expect(first.nextCursor).toBe(first.threads[49]?.id);

      const second = (await (
        await request(`/api/channels/${channel.id}/threads?after=${first.nextCursor}`)
      ).json()) as ThreadPage;
      expect(second.threads.map((t) => t.title)).toEqual(['Thread 50', 'Thread 51']);
      expect(second.nextCursor).toBeNull();
    });

    it('marks a Deactivated author', async () => {
      const { channel, request } = await memberOfNewChannel();
      const gone = await createStaffMember({ deactivated: true });
      await insertThread({ channelId: channel.id, authorId: gone.id });
      const page = (await (
        await request(`/api/channels/${channel.id}/threads`)
      ).json()) as ThreadPage;
      expect(page.threads[0]?.author).toEqual({
        staffId: gone.id,
        name: gone.name,
        isDeactivated: true,
      });
    });
  });

  describe('GET /api/channels/:channelId/threads/:threadId', () => {
    it('answers 404 for a Thread in another Channel, like a missing one', async () => {
      const { staff, channel, request } = await memberOfNewChannel();
      const elsewhere = await insertChannel({
        members: [{ staffId: staff.id, channelAdmin: true }],
      });
      const thread = await insertThread({ channelId: elsewhere.id, authorId: staff.id });
      expect((await request(`/api/channels/${channel.id}/threads/${thread.id}`)).status).toBe(404);
      expect((await request(`/api/channels/${channel.id}/threads/${randomUUID()}`)).status).toBe(
        404,
      );
    });

    it('says what the reader may do: a non-member reads, but can’t respond, edit or delete', async () => {
      const { staff, channel } = await memberOfNewChannel();
      const thread = await insertThread({ channelId: channel.id, authorId: staff.id });
      const reader = await createStaffMember();
      const view = (await (
        await (
          await as(reader)
        )(`/api/channels/${channel.id}/threads/${thread.id}`)
      ).json()) as ThreadView;
      expect(view).toMatchObject({ canRespond: false, canEdit: false, canDelete: false });
    });
  });

  describe('Thread Response counts', () => {
    it('counts each Thread’s Thread Responses on its row, deleted ones included', async () => {
      const { staff, channel, request } = await memberOfNewChannel();
      const thread = await insertThread({ channelId: channel.id, authorId: staff.id });
      for (let i = 0; i < 2; i++) {
        await insertThreadResponse({
          threadId: thread.id,
          channelId: channel.id,
          authorId: staff.id,
        });
      }
      const page = (await (
        await request(`/api/channels/${channel.id}/threads`)
      ).json()) as ThreadPage;
      expect(page.threads[0]?.responseCount).toBe(2);
    });
  });

  describe('PATCH /api/channels/:channelId/threads/:threadId', () => {
    const edit = { title: '  Heater fixed ', body: description };

    it('lets the author edit the title and description, marked "edited"', async () => {
      const { staff, channel, request } = await memberOfNewChannel();
      const at = new Date(Date.now() - 60 * 60 * 1000);
      const thread = await insertThread({
        channelId: channel.id,
        authorId: staff.id,
        latestActivityAt: at,
      });
      const res = await request(`/api/channels/${channel.id}/threads/${thread.id}`, {
        method: 'PATCH',
        body: JSON.stringify(edit),
      });
      expect(res.status).toBe(200);
      const edited = (await res.json()) as ThreadView;
      expect(edited).toMatchObject({
        title: 'Heater fixed',
        body: description,
        edited: { at: expect.any(String), by: null },
        latestActivityAt: at.toISOString(),
      });
      const stored = await asOwner((query) =>
        query<{ body_text: string }>('select body_text from thread where id = $1', [thread.id]),
      );
      expect(stored.rows[0]?.body_text).toBe('Since Monday\nRoom 2 is cold\nCall the plumber');
    });

    it('marks a company Admin’s edit "edited by <name>", and audits it', async () => {
      const { staff, channel } = await memberOfNewChannel();
      const thread = await insertThread({ channelId: channel.id, authorId: staff.id });
      const admin = await createStaffMember({ role: 'admin' });
      const res = await (await as(admin))(`/api/channels/${channel.id}/threads/${thread.id}`, {
        method: 'PATCH',
        body: JSON.stringify(edit),
      });
      expect(res.status).toBe(200);
      expect(((await res.json()) as ThreadView).edited?.by).toEqual({
        staffId: admin.id,
        name: admin.name,
      });
      expect(await adminAudit(channel.id)).toEqual([
        { actor_id: admin.id, kind: 'admin_edited_thread', target_staff_id: staff.id },
      ]);
    });

    it('refuses a Channel admin editing someone else’s Thread', async () => {
      const { channel, request } = await memberOfNewChannel();
      const author = await createStaffMember();
      const thread = await insertThread({ channelId: channel.id, authorId: author.id });
      const res = await request(`/api/channels/${channel.id}/threads/${thread.id}`, {
        method: 'PATCH',
        body: JSON.stringify(edit),
      });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({
        error: {
          code: 'forbidden',
          message: 'Only its author or a company Admin can edit this Thread.',
        },
      });
    });
  });

  describe('DELETE /api/channels/:channelId/threads/:threadId', () => {
    it('deletes the Thread and every Thread Response in it, other people’s included', async () => {
      const { staff, channel, request } = await memberOfNewChannel();
      const thread = await insertThread({ channelId: channel.id, authorId: staff.id });
      const other = await createStaffMember();
      await insertThreadResponse({
        threadId: thread.id,
        channelId: channel.id,
        authorId: other.id,
      });
      const res = await request(`/api/channels/${channel.id}/threads/${thread.id}`, {
        method: 'DELETE',
      });
      expect(res.status).toBe(204);
      expect((await request(`/api/channels/${channel.id}/threads/${thread.id}`)).status).toBe(404);
      const left = await asOwner((query) =>
        query('select 1 from thread_response where thread_id = $1', [thread.id]),
      );
      expect(left.rowCount).toBe(0);
      expect(await adminAudit(channel.id)).toEqual([]);
    });

    it('audits a company Admin deleting someone else’s Thread', async () => {
      const { staff, channel } = await memberOfNewChannel();
      const thread = await insertThread({ channelId: channel.id, authorId: staff.id });
      const admin = await createStaffMember({ role: 'admin' });
      const res = await (await as(admin))(`/api/channels/${channel.id}/threads/${thread.id}`, {
        method: 'DELETE',
      });
      expect(res.status).toBe(204);
      expect(await adminAudit(channel.id)).toEqual([
        { actor_id: admin.id, kind: 'admin_deleted_thread', target_staff_id: staff.id },
      ]);
    });
  });

  // From "Resolve, reopen and Thread list controls" (#41).
  describe('PUT and DELETE /api/channels/:channelId/threads/:threadId/resolved', () => {
    /** A Channel with an author and another member, and the author's open Thread. */
    async function threadToResolve(resolvePolicy?: 'any_member' | 'author_and_channel_admins') {
      const channelAdmin = await createStaffMember();
      const author = await createStaffMember();
      const other = await createStaffMember();
      const channel = await insertChannel({
        ...(resolvePolicy ? { resolvePolicy } : {}),
        members: [
          { staffId: channelAdmin.id, channelAdmin: true },
          { staffId: author.id },
          { staffId: other.id },
        ],
      });
      const thread = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        latestActivityAt: new Date(Date.now() - 3_600_000),
      });
      const path = `/api/channels/${channel.id}/threads/${thread.id}/resolved`;
      return { channelAdmin, author, other, channel, thread, path };
    }

    const stored = async (threadId: string) =>
      (
        await asOwner((query) =>
          query<{ resolved_at: Date | null; resolved_by: string | null; latest_activity_at: Date }>(
            'select resolved_at, resolved_by, latest_activity_at from thread where id = $1',
            [threadId],
          ),
        )
      ).rows[0];

    /** Resolve (PUT, with a body) or reopen (DELETE) as `staff`. */
    async function setResolved(
      staff: StaffFixture,
      path: string,
      resolve: boolean,
      body: { reason?: string } = {},
    ) {
      const request = await as(staff);
      return resolve
        ? request(path, { method: 'PUT', body: JSON.stringify(body) })
        : request(path, { method: 'DELETE' });
    }

    /** The Thread's Thread Responses, oldest first: who sent each, and its text. */
    const responses = async (threadId: string) =>
      (
        await asOwner((query) =>
          query<{ author_id: string; body_text: string }>(
            'select author_id, body_text from thread_response where thread_id = $1 order by created_at, id',
            [threadId],
          ),
        )
      ).rows;

    /** Who has a Ping on the Thread now, with its count. */
    const pings = async (threadId: string) =>
      (
        await asOwner((query) =>
          query<{ staff_id: string; count: number }>(
            'select staff_id, count from ping where thread_id = $1 order by staff_id',
            [threadId],
          ),
        )
      ).rows;

    it('resolves a Thread, posting the reason as a Thread Response by the resolver', async () => {
      const { other, thread, path } = await threadToResolve();
      const before = await stored(thread.id);

      const resolved = await setResolved(other, path, true, { reason: '  Fixed the cable. ' });
      expect(resolved.status).toBe(200);
      const view = (await resolved.json()) as ThreadView;
      expect(view.resolvedAt).toEqual(expect.any(String));
      expect(view.resolvedByName).toBe(other.name);
      expect(view.canResolve).toBe(true);
      expect(view.responseCount).toBe(1);
      expect(await responses(thread.id)).toEqual([
        { author_id: other.id, body_text: `Resolved by ${other.name}: Fixed the cable.` },
      ]);
      const after = await stored(thread.id);
      expect(after).toMatchObject({ resolved_at: expect.any(Date), resolved_by: other.id });
      // The Thread Response moves Latest activity forward.
      expect(after?.latest_activity_at.getTime()).toBeGreaterThan(
        before?.latest_activity_at.getTime() ?? 0,
      );
    });

    it('says only who resolved it when there is no reason', async () => {
      const { other, thread, path } = await threadToResolve();
      expect((await setResolved(other, path, true, { reason: '   ' })).status).toBe(200);
      expect(await responses(thread.id)).toEqual([
        { author_id: other.id, body_text: `Resolved by ${other.name}.` },
      ]);
    });

    it('Pings the Channel’s other members, as any Thread Response does, and Acknowledges the resolver’s own Ping', async () => {
      const { author, channelAdmin, other, channel, thread, path } = await threadToResolve();
      await asOwner((query) =>
        query('insert into ping (staff_id, thread_id, channel_id) values ($1, $2, $3)', [
          other.id,
          thread.id,
          channel.id,
        ]),
      );
      await setResolved(other, path, true);
      const expected = [author.id, channelAdmin.id]
        .sort()
        .map((id) => ({ staff_id: id, count: 1 }));
      expect(await pings(thread.id)).toEqual(expected);
    });

    it('reopens a Thread, posting "Reopened by <name>" and Pinging everyone else', async () => {
      const { author, channelAdmin, other, thread, path } = await threadToResolve();
      await setResolved(author, path, true);
      await asOwner((query) => query('delete from ping where thread_id = $1', [thread.id]));

      const reopened = await setResolved(other, path, false);
      expect(reopened.status).toBe(200);
      const view = (await reopened.json()) as ThreadView;
      expect(view.resolvedAt).toBeNull();
      expect(view.resolvedByName).toBeNull();
      expect(await stored(thread.id)).toMatchObject({ resolved_at: null, resolved_by: null });
      expect((await responses(thread.id)).at(-1)).toEqual({
        author_id: other.id,
        body_text: `Reopened by ${other.name}`,
      });
      const expected = [author.id, channelAdmin.id]
        .sort()
        .map((id) => ({ staff_id: id, count: 1 }));
      expect(await pings(thread.id)).toEqual(expected);
    });

    it('keeps the first resolver, and posts nothing, when a Resolved thread is resolved again', async () => {
      const { author, other, thread, path } = await threadToResolve();
      await setResolved(author, path, true);
      const first = await stored(thread.id);
      const pinged = await pings(thread.id);
      const again = await setResolved(other, path, true, { reason: 'Done here too.' });
      expect(again.status).toBe(200);
      expect(await stored(thread.id)).toEqual(first);
      expect(await responses(thread.id)).toHaveLength(1);
      expect(await pings(thread.id)).toEqual(pinged);
    });

    it('posts nothing when an open Thread is reopened', async () => {
      const { other, thread, path } = await threadToResolve();
      const before = await stored(thread.id);
      expect((await setResolved(other, path, false)).status).toBe(200);
      expect(await stored(thread.id)).toEqual(before);
      expect(await responses(thread.id)).toEqual([]);
      expect(await pings(thread.id)).toEqual([]);
    });

    it('resolves with no body at all, as the previous release sends', async () => {
      const { other, thread, path } = await threadToResolve();
      const { 'content-type': _json, ...headers } = jsonHeaders({
        cookie: await signIn(testApp, other),
      });
      const res = await testApp.app.request(path, { method: 'PUT', headers });
      expect(res.status).toBe(200);
      expect(await responses(thread.id)).toEqual([
        { author_id: other.id, body_text: `Resolved by ${other.name}.` },
      ]);
    });

    it('refuses a reason over 2000 characters, and leaves the Thread open', async () => {
      const { other, thread, path } = await threadToResolve();
      const res = await setResolved(other, path, true, { reason: 'x'.repeat(2001) });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: {
          code: 'validation',
          message: 'Keep the reason to 2000 characters or fewer.',
          issues: [{ path: 'reason', message: 'Keep the reason to 2000 characters or fewer.' }],
        },
      });
      expect(await stored(thread.id)).toMatchObject({ resolved_at: null });
    });

    it('answers 404 for a Thread in another Channel, like a missing one', async () => {
      const { other, channel } = await threadToResolve();
      const elsewhere = await insertChannel({ members: [{ staffId: other.id }] });
      const thread = await insertThread({ channelId: elsewhere.id, authorId: other.id });
      const request = await as(other);
      for (const id of [thread.id, randomUUID()]) {
        const res = await request(`/api/channels/${channel.id}/threads/${id}/resolved`, {
          method: 'PUT',
          body: '{}',
        });
        expect(res.status).toBe(404);
      }
    });

    it('lets only the author and Channel admins resolve when the Channel says so', async () => {
      const { author, channelAdmin, other, path } = await threadToResolve(
        'author_and_channel_admins',
      );
      const refused = await setResolved(other, path, true);
      expect(refused.status).toBe(403);
      expect(await refused.json()).toEqual({
        error: {
          code: 'forbidden',
          message: 'Only the Thread’s author or a Channel admin can resolve or reopen it here.',
        },
      });
      expect((await setResolved(author, path, true)).status).toBe(200);
      expect((await setResolved(channelAdmin, path, false)).status).toBe(200);
    });

    it.each([
      ['a member, when any member may', 'any_member', 'other'],
      [
        'a Channel admin, when only the author and Channel admins may',
        'author_and_channel_admins',
        'channelAdmin',
      ],
    ] as const)(
      'lets %s resolve a Deactivated Staff member’s Thread',
      async (_name, policy, who) => {
        const fixture = await threadToResolve(policy);
        await asOwner((query) =>
          query(
            'update staff_member set deactivated_at = now(), deactivated_by = $2 where id = $1',
            [fixture.author.id, fixture.channelAdmin.id],
          ),
        );
        const res = await setResolved(fixture[who], fixture.path, true);
        expect(res.status).toBe(200);
      },
    );

    it('says who may resolve on the Thread view', async () => {
      const { other, channel, thread } = await threadToResolve('author_and_channel_admins');
      const view = (await (
        await (
          await as(other)
        )(`/api/channels/${channel.id}/threads/${thread.id}`)
      ).json()) as ThreadView;
      expect(view.canResolve).toBe(false);
    });
  });

  describe('GET /api/channels/:channelId/threads: the Thread list controls', () => {
    /**
     * A Channel with four Threads, started an hour apart, whose Latest activity runs the
     * other way: "Old start" is the most recently active. Two are Resolved, and the viewer
     * has a Ping on one open and one Resolved.
     */
    async function listFixture() {
      const { staff, channel, request } = await memberOfNewChannel();
      const hour = 3_600_000;
      const now = Date.now();
      const make = (title: string, startedAgo: number, activeAgo: number, resolved = false) =>
        insertThread({
          channelId: channel.id,
          authorId: staff.id,
          title,
          createdAt: new Date(now - startedAgo * hour),
          latestActivityAt: new Date(now - activeAgo * hour),
          resolved,
        });
      const threads = {
        oldStart: await make('Old start', 4, 0),
        midStart: await make('Mid start', 3, 1),
        resolvedPinged: await make('Resolved pinged', 2, 2, true),
        resolvedQuiet: await make('Resolved quiet', 1, 3, true),
      };
      for (const thread of [threads.midStart, threads.resolvedPinged]) {
        await asOwner((query) =>
          query('insert into ping (staff_id, thread_id, channel_id) values ($1, $2, $3)', [
            staff.id,
            thread.id,
            channel.id,
          ]),
        );
      }
      const list = async (search: string) => {
        const res = await request(`/api/channels/${channel.id}/threads${search}`);
        expect(res.status).toBe(200);
        const page = (await res.json()) as ThreadPage;
        return { ...page, titles: page.threads.map((t) => t.title) };
      };
      return { channel, threads, list };
    }

    it('shows Open Threads by default, and how many Resolved ones it hides', async () => {
      const { list } = await listFixture();
      const page = await list('');
      expect(page.titles).toEqual(['Old start', 'Mid start']);
      expect(page.resolvedHidden).toBe(2);
      expect(page.threads.every((t) => t.resolvedAt === null)).toBe(true);
    });

    it('shows only Resolved threads, or all of them', async () => {
      const { list } = await listFixture();
      const resolved = await list('?status=resolved');
      expect(resolved.titles).toEqual(['Resolved pinged', 'Resolved quiet']);
      expect(resolved.threads.every((t) => t.resolvedAt !== null)).toBe(true);
      expect(resolved.resolvedHidden).toBe(0);
      const all = await list('?status=all');
      expect(all.titles).toEqual(['Old start', 'Mid start', 'Resolved pinged', 'Resolved quiet']);
      expect(all.resolvedHidden).toBe(0);
    });

    it('shows only Threads where the viewer has a Ping, and counts hidden ones the same way', async () => {
      const { list } = await listFixture();
      const withPings = await list('?pings=with');
      expect(withPings.titles).toEqual(['Mid start']);
      expect(withPings.resolvedHidden).toBe(1);
      expect((await list('?pings=with&status=all')).titles).toEqual([
        'Mid start',
        'Resolved pinged',
      ]);
    });

    it('sorts by Date started or Latest activity, newest or oldest first', async () => {
      const { list } = await listFixture();
      expect((await list('?status=all&sort=date_started')).titles).toEqual([
        'Resolved quiet',
        'Resolved pinged',
        'Mid start',
        'Old start',
      ]);
      expect((await list('?status=all&sort=date_started&direction=asc')).titles).toEqual([
        'Old start',
        'Mid start',
        'Resolved pinged',
        'Resolved quiet',
      ]);
      expect((await list('?status=all&direction=asc')).titles).toEqual([
        'Resolved quiet',
        'Resolved pinged',
        'Mid start',
        'Old start',
      ]);
    });

    it.each([
      ['Latest activity, newest first', 'sort=latest_activity&direction=desc', (i: number) => -i],
      ['Latest activity, oldest first', 'sort=latest_activity&direction=asc', (i: number) => i],
      ['Date started, newest first', 'sort=date_started&direction=desc', (i: number) => i],
      ['Date started, oldest first', 'sort=date_started&direction=asc', (i: number) => -i],
    ])('pages by %s, the next page starting after the cursor', async (_name, search, rank) => {
      const { staff, channel, request } = await memberOfNewChannel();
      const now = Date.now();
      // Thread i was started i seconds after the first, and was last active i seconds before now.
      for (let i = 0; i < 52; i++) {
        await insertThread({
          channelId: channel.id,
          authorId: staff.id,
          title: `Thread ${i}`,
          createdAt: new Date(now - 100_000 + i * 1000),
          latestActivityAt: new Date(now - i * 1000),
        });
      }
      const expected = Array.from({ length: 52 }, (_, i) => i)
        .sort((a, b) => rank(b) - rank(a))
        .map((i) => `Thread ${i}`);
      const path = `/api/channels/${channel.id}/threads?${search}`;
      const first = (await (await request(path)).json()) as ThreadPage;
      expect(first.nextCursor).toBe(first.threads[49]?.id);
      const second = (await (
        await request(`${path}&after=${first.nextCursor}`)
      ).json()) as ThreadPage;
      expect([...first.threads, ...second.threads].map((t) => t.title)).toEqual(expected);
      expect(second.nextCursor).toBeNull();
    });

    it('continues after a cursor Thread that was resolved between pages', async () => {
      // By Date started: resolving posts a Thread Response, so it moves Latest activity.
      const view = 'sort=date_started';
      const { staff, channel, request } = await memberOfNewChannel();
      const now = Date.now();
      const ids: string[] = [];
      for (let i = 0; i < 51; i++) {
        ids.push(
          (
            await insertThread({
              channelId: channel.id,
              authorId: staff.id,
              title: `Thread ${i}`,
              createdAt: new Date(now - i * 1000),
              latestActivityAt: new Date(now - i * 1000),
            })
          ).id,
        );
      }
      const first = (await (
        await request(`/api/channels/${channel.id}/threads?${view}`)
      ).json()) as ThreadPage;
      await request(`/api/channels/${channel.id}/threads/${first.nextCursor}/resolved`, {
        method: 'PUT',
        body: '{}',
      });
      const second = (await (
        await request(`/api/channels/${channel.id}/threads?${view}&after=${first.nextCursor}`)
      ).json()) as ThreadPage;
      expect(second.threads.map((t) => t.title)).toEqual(['Thread 50']);
    });

    it('refuses an unknown choice with a message', async () => {
      const { channel, request } = await memberOfNewChannel();
      const res = await request(`/api/channels/${channel.id}/threads?status=closed`);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { issues: [{ path: 'status', message: 'Choose Open, Resolved or All.' }] },
      });
    });
  });
});

async function adminAudit(channelId: string) {
  const result = await asOwner((query) =>
    query<{ actor_id: string; kind: string; target_staff_id: string }>(
      `select actor_id, kind, target_staff_id from audit_event
        where channel_id = $1 and kind like 'admin_%' order by created_at`,
      [channelId],
    ),
  );
  return result.rows;
}
