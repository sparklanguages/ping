// Mentions through the real app: the @ picker's list, and what a Mention does when a
// Thread or Thread Response is saved, beyond the permission matrix's statuses.
import type {
  MentionCandidateList,
  PingPage,
  ThreadPage,
  ThreadResponseList,
  ThreadResponseView,
  ThreadView,
} from '@ping/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  asOwner,
  createInvitedStaffMember,
  createStaffMember,
  databaseSnapshot,
  insertChannel,
  insertThread,
  insertThreadResponse,
  type StaffFixture,
} from '../../db/test-support';
import { createTestApp, jsonHeaders, signIn, type TestApp } from '../../test/test-app';

const mentioning = (...people: StaffFixture[]) => ({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Over to ' },
        ...people.map((p) => ({
          type: 'mention',
          attrs: { id: p.id, label: p.name, mentionSuggestionChar: '@' },
        })),
      ],
    },
  ],
});

/** Mentions people in neither the Channel nor the Thread, without adding them to it. */
const pingingOnly = (...people: StaffFixture[]) => ({
  body: mentioning(...people),
  mentionChoices: { add: [], dontAdd: people.map((p) => p.id) },
});

describe('Mentions', () => {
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

  /** The viewer's open Ping count on a Thread, from their Pings view; 0 with none. */
  async function pingCountFor(staff: StaffFixture, threadId: string): Promise<number> {
    const res = await (await as(staff))('/api/pings');
    const page = (await res.json()) as PingPage;
    return page.threads.find((t) => t.id === threadId)?.pingCount ?? 0;
  }

  async function isMember(channelId: string, staffId: string) {
    const result = await asOwner((query) =>
      query('select 1 from channel_member where channel_id = $1 and staff_id = $2', [
        channelId,
        staffId,
      ]),
    );
    return result.rowCount === 1;
  }

  async function channelOf(visibility: 'public' | 'private', ...members: StaffFixture[]) {
    const author = await createStaffMember();
    const channel = await insertChannel({
      visibility,
      members: [
        { staffId: author.id, channelAdmin: true },
        ...members.map((m) => ({ staffId: m.id })),
      ],
    });
    return { author, channel, request: await as(author) };
  }

  describe('GET /api/channels/:channelId/mention-candidates', () => {
    it('lists every active Staff member for a Public channel, members or not', async () => {
      const member = await createStaffMember();
      const outsider = await createStaffMember();
      const invited = await createInvitedStaffMember();
      const deactivated = await createStaffMember({ deactivated: true });
      const { author, channel, request } = await channelOf('public', member, deactivated);
      const res = await request(`/api/channels/${channel.id}/mention-candidates`);
      expect(res.status).toBe(200);
      const { candidates } = (await res.json()) as MentionCandidateList;
      const ids = candidates.map((c) => c.staffId);
      expect(ids).toEqual(expect.arrayContaining([author.id, member.id, outsider.id]));
      expect(candidates.find((c) => c.staffId === outsider.id)?.isMember).toBe(false);
      expect(ids).not.toContain(invited.id);
      expect(ids).not.toContain(deactivated.id);
    });

    it('lists the same people for a Private channel, saying who is in it', async () => {
      const member = await createStaffMember();
      const outsider = await createStaffMember();
      const deactivated = await createStaffMember({ deactivated: true });
      const { channel, request } = await channelOf('private', member, deactivated);
      const res = await request(`/api/channels/${channel.id}/mention-candidates`);
      const { candidates } = (await res.json()) as MentionCandidateList;
      const find = (staff: StaffFixture) => candidates.find((c) => c.staffId === staff.id);
      expect(find(member)).toEqual({ staffId: member.id, name: member.name, isMember: true });
      expect(find(outsider)).toEqual({
        staffId: outsider.id,
        name: outsider.name,
        isMember: false,
      });
      expect(find(deactivated)).toBeUndefined();
    });
  });

  describe('starting a Thread', () => {
    it('Pings a Mentioned non-member of a Public channel without making them join', async () => {
      const outsider = await createStaffMember();
      const { channel, request } = await channelOf('public');
      const res = await request(`/api/channels/${channel.id}/threads`, {
        method: 'POST',
        body: { title: 'Heater', ...pingingOnly(outsider) },
      });
      expect(res.status).toBe(201);
      const started = (await res.json()) as ThreadView;
      expect(started.mentionNames).toEqual({ [outsider.id]: outsider.name });
      expect(await pingCountFor(outsider, started.id)).toBe(1);
      expect(await isMember(channel.id, outsider.id)).toBe(false);
    });

    it('Pings a Mentioned member once, not twice', async () => {
      const member = await createStaffMember();
      const { channel, request } = await channelOf('public', member);
      const res = await request(`/api/channels/${channel.id}/threads`, {
        method: 'POST',
        body: { title: 'Heater', body: mentioning(member) },
      });
      const started = (await res.json()) as ThreadView;
      expect(await pingCountFor(member, started.id)).toBe(1);
    });

    it.each([
      ['an Invited Staff member', 'public', () => createInvitedStaffMember()],
      ['a Deactivated Staff member', 'private', () => createStaffMember({ deactivated: true })],
    ] as const)('refuses a Mention of %s and starts nothing', async (_n, visibility, create) => {
      const target = await create();
      const { channel, request } = await channelOf(visibility);
      const res = await request(`/api/channels/${channel.id}/threads`, {
        method: 'POST',
        body: { title: 'Heater', body: mentioning(target) },
      });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({
        error: {
          code: 'forbidden',
          message: 'You can only Mention active Staff members. Remove the Mention and try again.',
        },
      });
      const list = await request(`/api/channels/${channel.id}/threads`);
      expect(((await list.json()) as ThreadPage).threads).toEqual([]);
    });
  });

  describe('editing a Thread', () => {
    it('Pings only the newly Mentioned, and leaves earlier Mentions alone', async () => {
      const earlier = await createStaffMember();
      const added = await createStaffMember();
      const member = await createStaffMember();
      const { channel, request } = await channelOf('public', member);
      const started = (await (
        await request(`/api/channels/${channel.id}/threads`, {
          method: 'POST',
          body: { title: 'Heater', ...pingingOnly(earlier) },
        })
      ).json()) as ThreadView;
      const path = `/api/channels/${channel.id}/threads/${started.id}`;

      const res = await request(path, {
        method: 'PATCH',
        body: { title: 'Heater', ...pingingOnly(earlier, added) },
      });
      expect(res.status).toBe(200);
      expect(await pingCountFor(added, started.id)).toBe(1);
      expect(await pingCountFor(earlier, started.id)).toBe(1);
      expect(await pingCountFor(member, started.id)).toBe(1);

      // Saving the same Mentions again Pings nobody.
      await request(path, {
        method: 'PATCH',
        body: { title: 'Heater', ...pingingOnly(earlier, added) },
      });
      expect(await pingCountFor(added, started.id)).toBe(1);
    });

    it('shows the time of the edit in Pings, on a Thread that has been quiet since', async () => {
      const mentioned = await createStaffMember();
      const { author, channel, request } = await channelOf('public');
      const quietSince = '2026-01-12T09:00:00.000Z';
      const { id } = await insertThread({
        channelId: channel.id,
        authorId: author.id,
        latestActivityAt: new Date(quietSince),
      });
      const edit = await request(`/api/channels/${channel.id}/threads/${id}`, {
        method: 'PATCH',
        body: { title: 'Heater', ...pingingOnly(mentioned) },
      });
      expect(edit.status).toBe(200);
      const page = (await (await (await as(mentioned))('/api/pings')).json()) as PingPage;
      const row = page.threads.find((t) => t.id === id);
      expect(row?.latestActivityAt).toBe(quietSince);
      expect(Date.parse(row?.pingLastAt ?? '')).toBeGreaterThan(Date.parse(quietSince));
    });

    it('keeps an existing Mention of someone who has since been Deactivated', async () => {
      const later = await createStaffMember();
      const admin = await createStaffMember({ role: 'admin' });
      const { channel, request } = await channelOf('public');
      const started = (await (
        await request(`/api/channels/${channel.id}/threads`, {
          method: 'POST',
          body: { title: 'Heater', ...pingingOnly(later) },
        })
      ).json()) as ThreadView;
      await asOwner((query) =>
        query('update staff_member set deactivated_at = now(), deactivated_by = $2 where id = $1', [
          later.id,
          admin.id,
        ]),
      );
      const res = await request(`/api/channels/${channel.id}/threads/${started.id}`, {
        method: 'PATCH',
        body: { title: 'Heater, fixed', ...pingingOnly(later) },
      });
      expect(res.status).toBe(200);
    });

    it('shows a Mentioned person’s current name after they’re renamed', async () => {
      const renamed = await createStaffMember();
      const { channel, request } = await channelOf('public');
      const started = (await (
        await request(`/api/channels/${channel.id}/threads`, {
          method: 'POST',
          body: { title: 'Heater', ...pingingOnly(renamed) },
        })
      ).json()) as ThreadView;
      await asOwner((query) =>
        query(`update "user" set name = 'Laura Gómez-Puig' where id = $1`, [renamed.id]),
      );
      const view = (await (
        await request(`/api/channels/${channel.id}/threads/${started.id}`)
      ).json()) as ThreadView;
      expect(view.mentionNames).toEqual({ [renamed.id]: 'Laura Gómez-Puig' });
    });
  });

  describe('Thread Responses', () => {
    it('Pings a Mentioned person in a new Thread Response, and an edit that adds one', async () => {
      const first = await createStaffMember();
      const second = await createStaffMember();
      const { author, channel, request } = await channelOf('public');
      const thread = await insertThread({ channelId: channel.id, authorId: author.id });
      const responses = `/api/channels/${channel.id}/threads/${thread.id}/responses`;

      const sent = await request(responses, { method: 'POST', body: { ...pingingOnly(first) } });
      expect(sent.status).toBe(201);
      const view = (await sent.json()) as ThreadResponseView;
      expect(view.mentionNames).toEqual({ [first.id]: first.name });
      expect(await pingCountFor(first, thread.id)).toBe(1);

      const edited = await request(`${responses}/${view.id}`, {
        method: 'PATCH',
        body: { ...pingingOnly(first, second) },
      });
      expect(edited.status).toBe(200);
      expect(await pingCountFor(second, thread.id)).toBe(1);
      expect(await pingCountFor(first, thread.id)).toBe(1);
    });

    it('Pings nobody who Saved the Thread when an edit adds a Mention', async () => {
      const saver = await createStaffMember();
      const added = await createStaffMember();
      const { author, channel, request } = await channelOf('public', saver);
      const thread = await insertThread({ channelId: channel.id, authorId: author.id });
      const asSaver = await as(saver);
      await asSaver(`/api/channels/${channel.id}/threads/${thread.id}/saved`, { method: 'PUT' });
      const responses = `/api/channels/${channel.id}/threads/${thread.id}/responses`;
      const sent = (await (
        await request(responses, { method: 'POST', body: { body: mentioning() } })
      ).json()) as ThreadResponseView;
      expect(await pingCountFor(saver, thread.id)).toBe(1);

      await request(`${responses}/${sent.id}`, {
        method: 'PATCH',
        body: { ...pingingOnly(added) },
      });
      expect(await pingCountFor(added, thread.id)).toBe(1);
      expect(await pingCountFor(saver, thread.id)).toBe(1);
    });

    it('notifies nobody Mentioned outside a Private channel without being added', async () => {
      const [notAdded, added] = [await createStaffMember(), await createStaffMember()];
      const { author, channel, request } = await channelOf('private');
      const thread = await insertThread({ channelId: channel.id, authorId: author.id });
      const path = `/api/channels/${channel.id}/threads/${thread.id}`;
      const res = await request(`${path}/responses`, {
        method: 'POST',
        body: {
          body: mentioning(notAdded, added),
          mentionChoices: { add: [added.id], dontAdd: [notAdded.id] },
        },
      });
      expect(res.status).toBe(201);
      const pings = await asOwner((query) =>
        query('select staff_id, count from ping where thread_id = $1', [thread.id]),
      );
      expect(pings.rows).toEqual([{ staff_id: added.id, count: 1 }]);
      expect((await (await as(notAdded))(path)).status).toBe(404);
      expect((await (await as(added))(path)).status).toBe(200);
    });

    it('removes a deleted Thread Response’s Mentions', async () => {
      const mentioned = await createStaffMember();
      const { author, channel, request } = await channelOf('public', mentioned);
      const thread = await insertThread({ channelId: channel.id, authorId: author.id });
      const responses = `/api/channels/${channel.id}/threads/${thread.id}/responses`;
      const sent = (await (
        await request(responses, { method: 'POST', body: { ...pingingOnly(mentioned) } })
      ).json()) as ThreadResponseView;

      expect((await request(`${responses}/${sent.id}`, { method: 'DELETE' })).status).toBe(204);
      const list = (await (await request(responses)).json()) as ThreadResponseList;
      expect(list.responses[0]?.mentionNames).toEqual({});
      const rows = (await (
        await (
          await as(mentioned)
        )(`/api/channels/${channel.id}/threads`)
      ).json()) as ThreadPage;
      expect(rows.threads[0]?.mentionsYou).toBe(false);
    });
  });

  describe('Mentioning someone in neither the Channel nor the Thread', () => {
    const choose = (add: StaffFixture[], dontAdd: StaffFixture[] = []) => ({
      mentionChoices: { add: add.map((p) => p.id), dontAdd: dontAdd.map((p) => p.id) },
    });

    /** A Thread in a Public channel, with a post of each kind to save a Mention in. */
    async function posts() {
      const { author, channel, request } = await channelOf('public');
      const threads = `/api/channels/${channel.id}/threads`;
      const { id } = await insertThread({ channelId: channel.id, authorId: author.id });
      const thread = `${threads}/${id}`;
      const response = await insertThreadResponse({
        threadId: id,
        channelId: channel.id,
        authorId: author.id,
      });
      const saves = [
        ['POST', threads, { title: 'Heater' }],
        ['POST', `${thread}/responses`, {}],
        ['PATCH', thread, { title: 'Heater' }],
        ['PATCH', `${thread}/responses/${response.id}`, {}],
      ] as const;
      const view = async () => (await (await request(thread)).json()) as ThreadView;
      return { author, channel, request, threads, thread, id, response, saves, view };
    }

    it('asks before saving any post, naming them, and saves nothing', async () => {
      const [first, second] = [await createStaffMember(), await createStaffMember()];
      const { request, saves } = await posts();
      for (const [method, path, rest] of saves) {
        const before = await databaseSnapshot();
        const res = await request(path, {
          method,
          body: { ...rest, body: mentioning(first, second), ...choose([], [second]) },
        });
        expect(res.status, `${method} ${path}`).toBe(409);
        expect(await res.json()).toEqual({
          error: {
            code: 'mention_outside',
            message: `${first.name} isn’t in this Channel or Thread. Choose whether to add them.`,
            people: [{ staffId: first.id, name: first.name }],
          },
        });
        expect(await databaseSnapshot()).toEqual(before);
      }
    });

    it('adds the ones chosen and Pings everyone Mentioned once', async () => {
      const { request, saves, id } = await posts();
      for (const [method, path, rest] of saves) {
        const [added, not] = [await createStaffMember(), await createStaffMember()];
        const res = await request(path, {
          method,
          body: { ...rest, body: mentioning(added, not), ...choose([added], [not]) },
        });
        expect(res.status, `${method} ${path}`).toBeLessThan(300);
        const saved = (await res.json()) as { id: string };
        const threadId = path.endsWith('/threads') ? saved.id : id;
        expect(await pingCountFor(added, threadId)).toBe(1);
        expect(await pingCountFor(not, threadId)).toBe(1);
        const shares = await asOwner((query) =>
          query('select 1 from thread_share where thread_id = $1 and staff_id = any($2)', [
            threadId,
            [added.id, not.id],
          ]),
        );
        expect(shares.rowCount).toBe(1);
      }
    });

    it('Pings the ones added for what follows, and the others for nothing more', async () => {
      const [added, not] = [await createStaffMember(), await createStaffMember()];
      const { request, thread, id } = await posts();
      const send = (body: object) => request(`${thread}/responses`, { method: 'POST', body });
      await send({ body: mentioning(added, not), ...choose([added], [not]) });
      expect((await send({ body: mentioning() })).status).toBe(201);
      expect(await pingCountFor(added, id)).toBe(2);
      expect(await pingCountFor(not, id)).toBe(1);
    });

    it('asks nothing about someone it’s shared with, or Mentioned there already', async () => {
      const [shared, before] = [await createStaffMember(), await createStaffMember()];
      const { request, thread } = await posts();
      await request(`${thread}/share/${shared.id}`, { method: 'PUT' });
      const send = (body: object) => request(`${thread}/responses`, { method: 'POST', body });
      expect((await send({ body: mentioning(shared) })).status).toBe(201);

      const sent = (await (await send(pingingOnly(before))).json()) as ThreadResponseView;
      const edit = await request(`${thread}/responses/${sent.id}`, {
        method: 'PATCH',
        body: { body: mentioning(before) },
      });
      expect(edit.status).toBe(200);
      // A later post asks again about someone still outside.
      expect((await send({ body: mentioning(before) })).status).toBe(409);
    });

    it('ignores a choice about anyone the save doesn’t ask about', async () => {
      const stranger = await createStaffMember();
      const { request, thread, view } = await posts();
      const res = await request(`${thread}/responses`, {
        method: 'POST',
        body: { body: mentioning(), ...choose([stranger]) },
      });
      expect(res.status).toBe(201);
      expect((await view()).sharedWith).toEqual([]);
    });

    it('lets someone starting a Thread without joining add people to it', async () => {
      const [starter, other] = [await createStaffMember(), await createStaffMember()];
      const { threads } = await posts();
      const res = await (await as(starter))(threads, {
        method: 'POST',
        body: { title: 'Heater', body: mentioning(starter, other), ...choose([other]) },
      });
      expect(res.status).toBe(201);
      const { sharedWith } = (await res.json()) as ThreadView;
      expect(sharedWith?.map((s) => s.staffId)).toEqual([starter.id, other.id]);
    });

    it('lets a company Admin outside the Thread add people from an edit', async () => {
      const [admin, other] = [
        await createStaffMember({ role: 'admin' }),
        await createStaffMember(),
      ];
      const { thread, view } = await posts();
      const res = await (await as(admin))(thread, {
        method: 'PATCH',
        body: { title: 'Heater', body: mentioning(other), ...choose([other]) },
      });
      expect(res.status).toBe(200);
      expect((await view()).sharedWith).toMatchObject([
        { staffId: other.id, sharedBy: { staffId: admin.id } },
      ]);
    });

    it('refuses an author who can no longer respond, but still saves their text', async () => {
      const [author, member] = [await createStaffMember(), await createStaffMember()];
      const { channel, threads } = await posts();
      const request = await as(author);
      const started = (await (
        await request(threads, { method: 'POST', body: { title: 'Heater' } })
      ).json()) as ThreadView;
      await request(`${threads}/${started.id}/share`, { method: 'DELETE' });
      await (await as(member))(`/api/channels/${channel.id}/join`, { method: 'POST' });
      const edit = async (body: object) =>
        (
          await request(`${threads}/${started.id}`, {
            method: 'PATCH',
            body: { title: 'Heater', body },
          })
        ).status;
      expect(await edit(mentioning(member))).toBe(403);
      expect(await edit(mentioning())).toBe(200);
    });

    it('refuses a new Mention on a Resolved thread rather than asking about it', async () => {
      const outsider = await createStaffMember();
      const { request, thread } = await posts();
      await request(`${thread}/resolved`, { method: 'PUT', body: {} });
      const res = await request(thread, {
        method: 'PATCH',
        body: { title: 'Heater', body: mentioning(outsider) },
      });
      expect(res.status).toBe(403);
    });

    it('says who is outside now, as people are added, join, leave and are Deactivated', async () => {
      const [outsider, gone] = [await createStaffMember(), await createStaffMember()];
      const { channel, request, thread, view } = await posts();
      await request(`${thread}/responses`, { method: 'POST', body: pingingOnly(outsider, gone) });
      expect((await view()).outsideMentions?.toSorted()).toEqual([outsider.id, gone.id].toSorted());

      await asOwner((query) =>
        query('update staff_member set deactivated_at = now(), deactivated_by = $1 where id = $1', [
          gone.id,
        ]),
      );
      expect((await view()).outsideMentions).toEqual([outsider.id]);

      const asOutsider = await as(outsider);
      await asOutsider(`/api/channels/${channel.id}/join`, { method: 'POST' });
      expect((await view()).outsideMentions).toEqual([]);
      await asOutsider(`/api/channels/${channel.id}/leave`, { method: 'POST' });
      expect((await view()).outsideMentions).toEqual([outsider.id]);

      await request(`${thread}/share/${outsider.id}`, { method: 'PUT' });
      expect((await view()).outsideMentions).toEqual([]);
      await request(`${thread}/share/${outsider.id}`, { method: 'DELETE' });
      expect((await view()).outsideMentions).toEqual([outsider.id]);
    });

    it('says who has left a Private channel, so they can be added', async () => {
      const mentioned = await createStaffMember();
      const { channel, request } = await channelOf('private', mentioned);
      const started = (await (
        await request(`/api/channels/${channel.id}/threads`, {
          method: 'POST',
          body: { title: 'Heater', body: mentioning(mentioned) },
        })
      ).json()) as ThreadView;
      await (await as(mentioned))(`/api/channels/${channel.id}/leave`, { method: 'POST' });
      const res = await request(`/api/channels/${channel.id}/threads/${started.id}`);
      expect(await res.json()).toMatchObject({
        outsideMentions: [mentioned.id],
        canShare: true,
      });
    });
  });

  describe('"@You" on Thread rows', () => {
    it('marks Threads that Mention the viewer, in the Thread or a Thread Response', async () => {
      const viewer = await createStaffMember();
      const { author, channel, request } = await channelOf('public', viewer);
      const inThread = (await (
        await request(`/api/channels/${channel.id}/threads`, {
          method: 'POST',
          body: { title: 'In the Thread', body: mentioning(viewer) },
        })
      ).json()) as ThreadView;
      const inResponse = await insertThread({ channelId: channel.id, authorId: author.id });
      await request(`/api/channels/${channel.id}/threads/${inResponse.id}/responses`, {
        method: 'POST',
        body: { body: mentioning(viewer) },
      });
      const elsewhere = await insertThread({ channelId: channel.id, authorId: author.id });

      const page = (await (
        await (
          await as(viewer)
        )(`/api/channels/${channel.id}/threads?status=all`)
      ).json()) as ThreadPage;
      const marked = Object.fromEntries(page.threads.map((t) => [t.id, t.mentionsYou]));
      expect(marked).toEqual({
        [inThread.id]: true,
        [inResponse.id]: true,
        [elsewhere.id]: false,
      });
      // The author isn't Mentioned anywhere.
      const own = (await (
        await request(`/api/channels/${channel.id}/threads?status=all`)
      ).json()) as ThreadPage;
      expect(own.threads.every((t) => !t.mentionsYou)).toBe(true);
    });
  });
});
