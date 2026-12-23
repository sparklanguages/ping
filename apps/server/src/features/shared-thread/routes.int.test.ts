// Shared Threads, through the real app: starting a Thread without joining, taking part in it,
// removing yourself, the Shared Threads screen's list and count, and what joining, leaving,
// archiving and Deactivation do to a share. Beyond the permission matrix's allow and deny
// statuses.
import type {
  SharedThreadPage,
  SharedThreadSummary,
  SharedThreadsView,
  ThreadPage,
  ThreadResponseList,
  ThreadView,
} from '@ping/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  asOwner,
  createStaffMember,
  insertAttachment,
  insertChannel,
  insertThread,
  insertThreadShare,
  type StaffFixture,
} from '../../db/test-support';
import { liveHub } from '../../lib/sse/publish';
import { createTestApp, jsonHeaders, startSession, type TestApp } from '../../test/test-app';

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

/** Everyone with a stored share on the Thread, whether it counts now or not. */
const sharesOf = async (threadId: string) =>
  (
    await asOwner((query) =>
      query<{ staff_id: string }>('select staff_id from thread_share where thread_id = $1', [
        threadId,
      ]),
    )
  ).rows.map((row) => row.staff_id);

const mentionOf = (staff: StaffFixture) => ({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        {
          type: 'mention',
          attrs: { id: staff.id, label: staff.name, mentionSuggestionChar: '@' },
        },
      ],
    },
  ],
});

describe('Shared Threads', () => {
  let testApp: TestApp;
  beforeAll(() => {
    testApp = createTestApp();
  });
  afterAll(async () => {
    await testApp.close();
  });

  async function as(staff: StaffFixture) {
    const cookie = await startSession(testApp, staff.id);
    return (path: string, init: { method?: string; body?: unknown } = {}) =>
      testApp.app.request(path, {
        method: init.method ?? 'GET',
        headers: jsonHeaders({ cookie }),
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      });
  }
  type Request = Awaited<ReturnType<typeof as>>;

  const read = async <T>(request: Request, path: string) => {
    const res = await request(path);
    expect(res.status, path).toBe(200);
    return (await res.json()) as T;
  };
  const list = (request: Request, view: Partial<SharedThreadsView> = {}) =>
    read<SharedThreadPage>(
      request,
      `/api/shared-threads?${new URLSearchParams(
        Object.entries(view).flatMap(([key, value]) => (value === null ? [] : [[key, value]])),
      )}`,
    );
  const openCount = async (request: Request) =>
    (await read<SharedThreadSummary>(request, '/api/shared-threads/summary')).openCount;

  /** A Public channel with its Channel admin, and `guest`, who isn't in it. */
  async function room() {
    const [admin, guest] = await Promise.all([createStaffMember(), createStaffMember()]);
    const channel = await insertChannel({ members: [{ staffId: admin.id, channelAdmin: true }] });
    return { admin, guest, channel, base: `/api/channels/${channel.id}` };
  }

  /** As room(), with a Thread the guest started without joining. */
  async function guestThread() {
    const r = await room();
    const [guest, admin] = await Promise.all([as(r.guest), as(r.admin)]);
    const res = await guest(`${r.base}/threads`, {
      method: 'POST',
      body: { title: 'Projector', body: doc('It keeps switching off.') },
    });
    expect(res.status).toBe(201);
    const view = (await res.json()) as ThreadView;
    return {
      ...r,
      view,
      thread: `${r.base}/threads/${view.id}`,
      asGuest: guest,
      asAdmin: admin,
      respondAs: (request: Request) =>
        request(`${r.base}/threads/${view.id}/responses`, {
          method: 'POST',
          body: { body: doc('On it.') },
        }),
    };
  }

  describe('starting a Thread without joining', () => {
    it('shares it with the person who started it, and Pings the members', async () => {
      const { admin, guest, view } = await guestThread();
      expect(view).toMatchObject({
        canRespond: true,
        canReact: true,
        canResolve: true,
        sharedWith: [
          {
            staffId: guest.id,
            name: guest.name,
            sharedBy: { staffId: guest.id, name: guest.name },
            canUnshare: true,
          },
        ],
        canShare: true,
        canAddSelf: false,
      });
      expect(await pingsOf(view.id)).toEqual({ [admin.id]: 1 });
    });

    it('tells only the person who started it that it’s shared with them', async () => {
      const events: unknown[] = [];
      const stop = liveHub.watch((event) => events.push(event));
      const { guest } = await guestThread();
      stop();
      expect(events).toContainEqual({ kind: 'share.changed', staffId: guest.id });
    });

    it('doesn’t share a member’s own Thread with them, even once they leave', async () => {
      const { admin, base } = await room();
      const other = await createStaffMember();
      const request = await as(other);
      expect((await request(`${base}/join`, { method: 'POST' })).status).toBe(200);
      const started = (await (
        await request(`${base}/threads`, { method: 'POST', body: { title: 'Rota' } })
      ).json()) as ThreadView;
      expect(started.sharedWith).toEqual([]);
      expect((await request(`${base}/leave`, { method: 'POST' })).status).toBeLessThan(300);
      const after = await read<ThreadView>(request, `${base}/threads/${started.id}`);
      expect(after).toMatchObject({ sharedWith: [], canRespond: false, canResolve: false });
      expect(await openCount(request)).toBe(0);
      expect(await pingsOf(started.id)).toEqual({ [admin.id]: 1 });
    });
  });

  describe('taking part', () => {
    it('gives rights in the Shared Thread and none in the Channel’s other Threads', async () => {
      const { admin, channel, base, thread, asGuest, view, respondAs } = await guestThread();
      const other = await insertThread({ channelId: channel.id, authorId: admin.id });
      expect((await respondAs(asGuest)).status).toBe(201);
      const page = await read<ThreadPage>(asGuest, `${base}/threads`);
      expect(Object.fromEntries(page.threads.map((t) => [t.id, t.canReact]))).toEqual({
        [view.id]: true,
        [other.id]: false,
      });
      const responses = await read<ThreadResponseList>(asGuest, `${thread}/responses`);
      expect(responses.responses.map((r) => r.canReact)).toEqual([true]);
      expect(await read(asGuest, `${base}/threads/${other.id}`)).toMatchObject({
        canRespond: false,
        canReact: false,
        canResolve: false,
        sharedWith: [],
        canShare: false,
        canAddSelf: true,
      });
    });

    it('says per Thread whether they may react in the Pings and Saved lists', async () => {
      const { admin, channel, base, asGuest, asAdmin, view, respondAs } = await guestThread();
      const other = await insertThread({ channelId: channel.id, authorId: admin.id });
      for (const id of [view.id, other.id]) {
        await asGuest(`${base}/threads/${id}/saved`, { method: 'PUT' });
      }
      await respondAs(asAdmin);
      const saved = await read<ThreadPage>(asGuest, '/api/saved');
      expect(Object.fromEntries(saved.threads.map((t) => [t.id, t.canReact]))).toEqual({
        [view.id]: true,
        [other.id]: false,
      });
      const pings = await read<ThreadPage>(asGuest, '/api/pings');
      expect(pings.threads.map((t) => [t.id, t.canReact])).toEqual([[view.id, true]]);
    });

    it('Pings them when someone resolves or reopens it', async () => {
      const { guest, thread, asAdmin, view } = await guestThread();
      await asAdmin(`${thread}/resolved`, { method: 'PUT', body: {} });
      expect(await pingsOf(view.id)).toEqual({ [guest.id]: 1 });
      await asAdmin(`${thread}/resolved`, { method: 'DELETE' });
      expect(await pingsOf(view.id)).toEqual({ [guest.id]: 2 });
    });
  });

  describe('Remove me', () => {
    it('stops the Pings, keeps one already open, and takes the rights away', async () => {
      const { guest, channel, thread, asGuest, asAdmin, view, respondAs } = await guestThread();
      await respondAs(asAdmin);
      expect(await pingsOf(view.id)).toEqual({ [guest.id]: 1 });
      const events: unknown[] = [];
      const stop = liveHub.watch((event) => events.push(event));
      expect((await asGuest(`${thread}/share`, { method: 'DELETE' })).status).toBe(204);
      stop();
      expect(events).toEqual([
        { kind: 'thread.changed', channelId: channel.id, threadId: view.id },
        { kind: 'share.changed', staffId: guest.id },
      ]);
      await respondAs(asAdmin);
      expect((await pingsOf(view.id))[guest.id]).toBe(1);
      expect(await read(asGuest, thread)).toMatchObject({
        sharedWith: [],
        canAddSelf: true,
        canRespond: false,
        canResolve: false,
        // Still theirs to edit and delete.
        canEdit: true,
        canDelete: true,
      });
      expect((await list(asGuest)).threads).toEqual([]);
      // Again changes nothing.
      expect((await asGuest(`${thread}/share`, { method: 'DELETE' })).status).toBe(204);
    });

    it('leaves everyone else in, for an Admin who started the Thread too', async () => {
      const { base, asAdmin } = await room().then(async (r) => ({
        ...r,
        asAdmin: await as(r.admin),
      }));
      const starter = await createStaffMember({ role: 'admin' });
      const other = await createStaffMember();
      const asStarter = await as(starter);
      const started = (await (
        await asStarter(`${base}/threads`, { method: 'POST', body: { title: 'Rota' } })
      ).json()) as ThreadView;
      const thread = `${base}/threads/${started.id}`;
      await asAdmin(`${thread}/share/${other.id}`, { method: 'PUT' });
      expect((await asStarter(`${thread}/share`, { method: 'DELETE' })).status).toBe(204);
      const { sharedWith } = await read<ThreadView>(asAdmin, thread);
      expect(sharedWith?.map((s) => s.staffId)).toEqual([other.id]);
    });

    it('works on a Resolved thread', async () => {
      const { thread, asGuest } = await guestThread();
      await asGuest(`${thread}/resolved`, { method: 'PUT', body: {} });
      expect((await asGuest(`${thread}/share`, { method: 'DELETE' })).status).toBe(204);
      expect((await list(asGuest, { status: 'all' })).threads).toEqual([]);
    });
  });

  describe('Add me to this Thread', () => {
    it('gives someone who isn’t a member the Thread’s rights and Pings, and Pings nobody', async () => {
      const { admin, base, channel } = await room();
      const outsider = await createStaffMember();
      const asOutsider = await as(outsider);
      const { id } = await insertThread({ channelId: channel.id, authorId: admin.id });
      const thread = `${base}/threads/${id}`;
      expect((await asOutsider(`${thread}/share`, { method: 'PUT' })).status).toBe(204);
      expect(await pingsOf(id)).toEqual({});
      expect(await read(asOutsider, thread)).toMatchObject({
        canRespond: true,
        canShare: true,
        canAddSelf: false,
        sharedWith: [{ staffId: outsider.id, sharedBy: { staffId: outsider.id } }],
      });
      // Again changes nothing.
      expect((await asOutsider(`${thread}/share`, { method: 'PUT' })).status).toBe(204);
      const asAdmin = await as(admin);
      await asAdmin(`${thread}/responses`, { method: 'POST', body: { body: doc('Hello.') } });
      expect(await pingsOf(id)).toEqual({ [outsider.id]: 1 });
    });

    it('works after someone unshared them, and on a Resolved thread', async () => {
      const { guest, thread, asGuest, asAdmin } = await guestThread();
      await asAdmin(`${thread}/resolved`, { method: 'PUT', body: {} });
      expect((await asAdmin(`${thread}/share/${guest.id}`, { method: 'DELETE' })).status).toBe(204);
      expect(await read(asGuest, thread)).toMatchObject({ canAddSelf: true, canResolve: false });
      expect((await asGuest(`${thread}/share`, { method: 'PUT' })).status).toBe(204);
      expect(await read(asGuest, thread)).toMatchObject({ canAddSelf: false, canResolve: true });
    });

    it('stores nothing for a member', async () => {
      const { thread, asAdmin, admin, view } = await guestThread();
      expect((await asAdmin(`${thread}/share`, { method: 'PUT' })).status).toBe(204);
      expect(await sharesOf(view.id)).not.toContain(admin.id);
    });
  });

  describe('adding someone else', () => {
    it('Pings them once, tells everyone reading it, and lists them for everyone', async () => {
      const { admin, guest, channel, thread, asGuest, asAdmin, view } = await guestThread();
      const other = await createStaffMember();
      const events: unknown[] = [];
      const stop = liveHub.watch((event) => events.push(event));
      expect((await asGuest(`${thread}/share/${other.id}`, { method: 'PUT' })).status).toBe(204);
      stop();
      const where = { channelId: channel.id, threadId: view.id };
      expect(events).toEqual([
        { kind: 'thread.changed', ...where },
        { kind: 'share.changed', staffId: other.id },
        { kind: 'ping.changed', ...where },
      ]);
      // The guest starting it Pinged the Channel admin.
      expect(await pingsOf(view.id)).toEqual({ [admin.id]: 1, [other.id]: 1 });
      // Again changes nothing, and Pings nobody.
      expect((await asGuest(`${thread}/share/${other.id}`, { method: 'PUT' })).status).toBe(204);
      expect((await pingsOf(view.id))[other.id]).toBe(1);

      const people = async (request: Request) =>
        (await read<ThreadView>(request, thread)).sharedWith?.map((s) => [s.staffId, s.canUnshare]);
      // The viewer first, then in the order they were added.
      expect(await people(asGuest)).toEqual([
        [guest.id, true],
        [other.id, true],
      ]);
      expect(await people(asAdmin)).toEqual([
        [guest.id, true],
        [other.id, true],
      ]);
      expect(await people(await as(other))).toEqual([
        [other.id, true],
        [guest.id, false],
      ]);
      expect(await people(await as(await createStaffMember()))).toEqual([
        [guest.id, false],
        [other.id, false],
      ]);
    });

    it('Pings on a Resolved thread too', async () => {
      const { thread, asAdmin, view } = await guestThread();
      const other = await createStaffMember();
      await asAdmin(`${thread}/resolved`, { method: 'PUT', body: {} });
      expect((await asAdmin(`${thread}/share/${other.id}`, { method: 'PUT' })).status).toBe(204);
      expect((await pingsOf(view.id))[other.id]).toBe(1);
    });

    it('stores nothing for a Channel member, and leaves them and Deactivated people out', async () => {
      const { base, thread, guest, asGuest, asAdmin, view, admin } = await guestThread();
      expect((await asGuest(`${thread}/share/${admin.id}`, { method: 'PUT' })).status).toBe(204);
      expect(await sharesOf(view.id)).toEqual([guest.id]);
      const [joining, leaving] = [await createStaffMember(), await createStaffMember()];
      for (const { id } of [joining, leaving]) {
        await asAdmin(`${thread}/share/${id}`, { method: 'PUT' });
      }
      await (await as(joining))(`${base}/join`, { method: 'POST' });
      const company = await as(await createStaffMember({ role: 'admin' }));
      await company(`/api/staff/${leaving.id}/deactivate`, { method: 'POST' });
      const { sharedWith } = await read<ThreadView>(asAdmin, thread);
      expect(sharedWith?.map((s) => s.staffId)).toEqual([guest.id]);
    });

    it('refuses someone who doesn’t exist', async () => {
      const { thread, asAdmin } = await guestThread();
      const res = await asAdmin(`${thread}/share/${crypto.randomUUID()}`, { method: 'PUT' });
      expect(res.status).toBe(403);
    });
  });

  describe('unsharing someone', () => {
    it('lets whoever added them, and the person themself, and not another member', async () => {
      const { base, thread, asGuest, asAdmin, view, guest } = await guestThread();
      const adder = await createStaffMember();
      const asAdder = await as(adder);
      await asAdder(`${base}/join`, { method: 'POST' });
      const bystander = await as(await createStaffMember());
      await bystander(`${base}/join`, { method: 'POST' });
      const [first, second] = [await createStaffMember(), await createStaffMember()];
      for (const { id } of [first, second]) {
        await asAdder(`${thread}/share/${id}`, { method: 'PUT' });
      }
      const remove = async (request: Request, staffId: string) =>
        (await request(`${thread}/share/${staffId}`, { method: 'DELETE' })).status;
      expect(await remove(bystander, first.id)).toBe(403);
      expect(await remove(asAdder, first.id)).toBe(204);
      expect(await remove(await as(second), second.id)).toBe(204);
      expect(await sharesOf(view.id)).toEqual([guest.id]);
      // Their open Ping stays, and removing them again changes nothing.
      expect((await pingsOf(view.id))[first.id]).toBe(1);
      expect(await remove(asAdmin, first.id)).toBe(204);
      expect(await remove(asGuest, guest.id)).toBe(204);
    });

    it('keeps who a Thread is shared with when the @ that added them is edited out', async () => {
      const { base, asAdmin } = await room().then(async (r) => ({
        ...r,
        asAdmin: await as(r.admin),
      }));
      const other = await createStaffMember();
      const started = (await (
        await asAdmin(`${base}/threads`, {
          method: 'POST',
          body: {
            title: 'Rota',
            body: mentionOf(other),
            mentionChoices: { add: [other.id], dontAdd: [] },
          },
        })
      ).json()) as ThreadView;
      const thread = `${base}/threads/${started.id}`;
      await asAdmin(thread, { method: 'PATCH', body: { title: 'Rota', body: doc('Never mind.') } });
      expect((await read<ThreadView>(asAdmin, thread)).sharedWith).toMatchObject([
        { staffId: other.id },
      ]);
    });
  });

  describe('adding a file while editing what they wrote', () => {
    /** The guest's Thread, their Thread Response in it, and an edit of each. */
    async function guestPosts() {
      const g = await guestThread();
      const sent = await g.respondAs(g.asGuest);
      const { id } = (await sent.json()) as { id: string };
      const pendingId = async () => (await insertAttachment({ uploaderId: g.guest.id })).id;
      const editEach = async (attach: boolean) => {
        const attachmentIds = async () => (attach ? [await pendingId()] : []);
        const edits = [
          await g.asGuest(g.thread, {
            method: 'PATCH',
            body: {
              title: 'Projector',
              body: doc('Edited.'),
              attachmentIds: await attachmentIds(),
            },
          }),
          await g.asGuest(`${g.thread}/responses/${id}`, {
            method: 'PATCH',
            body: { body: doc('Edited.'), attachmentIds: await attachmentIds() },
          }),
        ];
        return edits.map((res) => res.status);
      };
      const canAttachInEdit = async () =>
        (await read<ThreadView>(g.asGuest, g.thread)).canAttachInEdit;
      return { ...g, editEach, canAttachInEdit };
    }

    it('works while the Thread is shared with them', async () => {
      const { editEach, canAttachInEdit } = await guestPosts();
      expect(await editEach(true)).toEqual([200, 200]);
      expect(await canAttachInEdit()).toBe(true);
    });

    it('stops once they remove themself, though they can still edit the text', async () => {
      const { asGuest, thread, editEach, canAttachInEdit } = await guestPosts();
      expect((await asGuest(`${thread}/share`, { method: 'DELETE' })).status).toBe(204);
      expect(await editEach(true)).toEqual([403, 403]);
      expect(await editEach(false)).toEqual([200, 200]);
      expect(await canAttachInEdit()).toBe(false);
    });
  });

  describe('the Shared Threads list', () => {
    /** Threads in two Channels, all shared with `guest` by a member. */
    async function several() {
      const [guest, member] = await Promise.all([createStaffMember(), createStaffMember()]);
      const suffix = crypto.randomUUID().slice(0, 8);
      const [front, teaching] = await Promise.all(
        ['Front desk', 'Teaching'].map((name) =>
          insertChannel({
            name: `${name} ${suffix}`,
            members: [{ staffId: member.id, channelAdmin: true }],
          }),
        ),
      );
      if (!front || !teaching) throw new Error('channels');
      const add = async (
        channelId: string,
        title: string,
        days: [number, number],
        resolved = false,
      ) => {
        const day = (n: number) => new Date(Date.UTC(2026, 0, n));
        const thread = await insertThread({
          channelId,
          authorId: member.id,
          title,
          createdAt: day(days[0]),
          latestActivityAt: day(days[1]),
          resolved,
        });
        await insertThreadShare({ thread, staffId: guest.id, sharedBy: member.id });
      };
      await add(front.id, 'Old, busy', [1, 9]);
      await add(teaching.id, 'New, quiet', [5, 5]);
      await add(teaching.id, 'Done', [3, 3], true);
      return { guest, member, front, teaching, request: await as(guest) };
    }
    const titles = (page: SharedThreadPage) => page.threads.map((t) => t.title);

    it('shows Open ones by Latest activity, with the Channel each is in', async () => {
      const { front, teaching, request } = await several();
      const page = await list(request);
      expect(page.threads.map((t) => [t.title, t.channelName])).toEqual([
        ['Old, busy', front.name],
        ['New, quiet', teaching.name],
      ]);
      expect(page.channels).toEqual([
        { id: front.id, name: front.name },
        { id: teaching.id, name: teaching.name },
      ]);
      expect(await openCount(request)).toBe(2);
    });

    it('filters by Status and Channel, and sorts by Date started', async () => {
      const { teaching, request } = await several();
      expect(titles(await list(request, { status: 'resolved' }))).toEqual(['Done']);
      expect(titles(await list(request, { status: 'all', sort: 'date_started' }))).toEqual([
        'New, quiet',
        'Done',
        'Old, busy',
      ]);
      const inTeaching = await list(request, { status: 'all', channelId: teaching.id });
      expect(titles(inTeaching)).toEqual(['New, quiet', 'Done']);
      const inCapitals = { status: 'all', channelId: teaching.id.toUpperCase() } as const;
      expect(titles(await list(request, inCapitals))).toEqual(['New, quiet', 'Done']);
      // The filter still offers every Channel.
      expect(inTeaching.channels).toHaveLength(2);
    });

    it('reads a Channel with nothing shared in it any more as all of them', async () => {
      const { request } = await several();
      expect(titles(await list(request, { channelId: crypto.randomUUID() }))).toHaveLength(2);
    });

    it('carries on after the last Thread of the page before', async () => {
      const { request } = await several();
      const [first] = (await list(request)).threads;
      const rest = await read<SharedThreadPage>(request, `/api/shared-threads?after=${first?.id}`);
      expect(titles(rest)).toEqual(['New, quiet']);
    });

    it('is empty, with nothing to filter by, when nothing is shared', async () => {
      const request = await as(await createStaffMember());
      expect(await list(request)).toEqual({ threads: [], nextCursor: null, channels: [] });
      expect(await openCount(request)).toBe(0);
    });
  });

  describe('when access changes', () => {
    it('does nothing while they’re a member, and comes back when they leave', async () => {
      const { guest, base, thread, asGuest, asAdmin, view, respondAs } = await guestThread();
      await asGuest(`${base}/join`, { method: 'POST' });
      expect((await list(asGuest)).threads).toEqual([]);
      expect(await openCount(asGuest)).toBe(0);
      expect(await read(asGuest, thread)).toMatchObject({ sharedWith: [], canRespond: true });
      await respondAs(asAdmin);
      expect((await pingsOf(view.id))[guest.id]).toBe(1);
      await asGuest(`${base}/leave`, { method: 'POST' });
      expect((await list(asGuest)).threads.map((t) => t.id)).toEqual([view.id]);
      expect(await read(asGuest, thread)).toMatchObject({ canRespond: true });
    });

    it('is hidden while the Channel is Archived, and comes back after', async () => {
      const { base, thread, asGuest, asAdmin, view } = await guestThread();
      expect((await asAdmin(`${base}/archived`, { method: 'PUT' })).status).toBe(200);
      expect(await list(asGuest)).toMatchObject({ threads: [], channels: [] });
      expect(await openCount(asGuest)).toBe(0);
      expect(await read(asGuest, thread)).toMatchObject({
        sharedWith: [],
        canRespond: false,
        canShare: false,
        canAddSelf: false,
      });
      expect((await asAdmin(`${base}/archived`, { method: 'DELETE' })).status).toBe(200);
      expect((await list(asGuest)).threads.map((t) => t.id)).toEqual([view.id]);
    });

    it('is gone once the Channel turns Private, even if it’s joined later', async () => {
      const { guest, channel, base, asGuest, asAdmin } = await guestThread();
      const body = { visibility: 'private' };
      expect((await asAdmin(base, { method: 'PATCH', body })).status).toBe(200);
      expect((await list(asGuest)).threads).toEqual([]);
      const left = await asOwner((query) =>
        query('select 1 from thread_share where channel_id = $1 and staff_id = $2', [
          channel.id,
          guest.id,
        ]),
      );
      expect(left.rowCount).toBe(0);
    });

    it('adds nobody while the Channel turns Private: it waits, then refuses', async () => {
      const { channel, view, base, asAdmin } = await guestThread();
      const other = await createStaffMember();
      // Turning Private, as the route does it: the membership lock, then the flip, held open.
      const added = await asOwner(async (query) => {
        await query('begin');
        await query(
          `select pg_advisory_xact_lock(hashtext('ping.channel_membership'), hashtext($1))`,
          [channel.id],
        );
        await query(`update channel set visibility = 'private' where id = $1`, [channel.id]);
        const response = asAdmin(`${base}/threads/${view.id}/share/${other.id}`, { method: 'PUT' });
        await new Promise((resolve) => setTimeout(resolve, 200));
        await query('commit');
        return response;
      });
      expect(added.status).toBe(403);
      const rows = await asOwner((query) =>
        query('select 1 from thread_share where thread_id = $1 and staff_id = $2', [
          view.id,
          other.id,
        ]),
      );
      expect(rows.rowCount).toBe(0);
    });

    it('comes back when a Deactivated Staff member is reactivated', async () => {
      const { guest, view } = await guestThread();
      const admin = await as(await createStaffMember({ role: 'admin' }));
      expect(
        (await admin(`/api/staff/${guest.id}/deactivate`, { method: 'POST' })).status,
      ).toBeLessThan(300);
      expect(
        (await admin(`/api/staff/${guest.id}/reactivate`, { method: 'POST' })).status,
      ).toBeLessThan(300);
      expect((await list(await as(guest))).threads.map((t) => t.id)).toEqual([view.id]);
    });
  });
});
