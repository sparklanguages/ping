// The Admin view through the real app (#131, ADR 0015): a company Admin finds every Private
// channel, reads one they aren't in, and makes themself its Channel admin. What it answers and
// records, beyond the permission matrix's statuses. test/rls/admin-view.int.test.ts covers the
// database's side.
import type {
  ChannelMembers,
  ChannelView,
  PrivateChannel,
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
  insertReaction,
  insertThread,
  insertThreadResponse,
  insertThreadShare,
  type StaffFixture,
} from '../../db/test-support';
import { createTestApp, jsonHeaders, startSession, type TestApp } from '../../test/test-app';

describe('the Admin view', () => {
  let testApp: TestApp;
  beforeAll(() => {
    testApp = createTestApp();
  });
  afterAll(async () => {
    await testApp.close();
  });

  async function as(staff: StaffFixture) {
    const cookie = await startSession(testApp, staff.id);
    const request = async (path: string, init: { method?: string; body?: unknown } = {}) =>
      testApp.app.request(path, {
        method: init.method ?? 'GET',
        headers: jsonHeaders({ cookie }),
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      });
    const read = async <T>(path: string): Promise<T> => {
      const res = await request(path);
      expect(res.status, path).toBe(200);
      return (await res.json()) as T;
    };
    return { request, read };
  }

  /** The Channel's audit events, by kind, for one actor. */
  const auditOf = (channelId: string, actorId: string) =>
    asOwner(async (query) => {
      const { rows } = await query<{ kind: string }>(
        'select kind from audit_event where channel_id = $1 and actor_id = $2 order by kind',
        [channelId, actorId],
      );
      return rows.map(({ kind }) => kind);
    });

  /** A Private channel with two Threads, one with a Thread Response, an Attachment and a reaction. */
  async function privateChannel({ archived = false } = {}) {
    const admin = await createStaffMember({ role: 'admin' });
    const owner = await createStaffMember({ name: 'Olga owner' });
    const channel = await insertChannel({
      visibility: 'private',
      archived,
      members: [{ staffId: owner.id, channelAdmin: true }],
    });
    const thread = await insertThread({ channelId: channel.id, authorId: owner.id });
    const other = await insertThread({ channelId: channel.id, authorId: owner.id });
    const response = await insertThreadResponse({
      channelId: channel.id,
      threadId: thread.id,
      authorId: owner.id,
    });
    await insertReaction({ channelId: channel.id, threadId: thread.id, staffId: owner.id });
    const attachment = await insertAttachment({
      uploaderId: owner.id,
      channelId: channel.id,
      threadId: thread.id,
    });
    const url = `/api/channels/${channel.id}`;
    return { admin, owner, channel, thread, other, response, attachment, url };
  }

  describe('reading', () => {
    it.each([
      { state: 'live', archived: false },
      { state: 'Archived', archived: true },
    ])(
      'shows everything in a $state Private channel with no control, and records it once',
      async ({ archived }) => {
        const { admin, owner, channel, thread, other, response, attachment, url } =
          await privateChannel({ archived });
        const { request, read } = await as(admin);

        expect(await read<ChannelView>(url)).toMatchObject({
          name: channel.name,
          isAdminView: true,
          isMember: false,
          isChannelAdmin: false,
          isArchived: archived,
          can: {
            archive: false,
            unarchive: false,
            setSparkChannel: false,
            viewAsAdmin: true,
            delete: false,
          },
        });
        const members = await read<ChannelMembers>(`${url}/members`);
        expect(members.members.map((m) => m.staffId)).toEqual([owner.id]);
        expect(members.can).toEqual({
          add: false,
          remove: false,
          setChannelAdmin: false,
          makeSelfChannelAdmin: true,
        });
        const page = await read<ThreadPage>(`${url}/threads`);
        expect(page.threads.map((t) => t.id).sort()).toEqual([thread.id, other.id].sort());
        expect(page.threads.map((t) => t.canReact)).toEqual([false, false]);

        const view = await read<ThreadView>(`${url}/threads/${thread.id}`);
        expect(view).toMatchObject({
          isAdminView: true,
          canReact: false,
          canRespond: false,
          canRespondOnceReopened: false,
          canResolve: false,
          canEdit: false,
          canDelete: false,
          canShare: false,
          canAddSelf: false,
          canAttachInEdit: false,
          canMentionInEdit: false,
          ping: null,
        });
        expect(view.attachments).toMatchObject([{ id: attachment.id, canRemove: false }]);
        const { responses } = await read<ThreadResponseList>(
          `${url}/threads/${thread.id}/responses`,
        );
        expect(responses).toMatchObject([
          { id: response.id, canReact: false, canEdit: false, canDelete: false },
        ]);
        expect((await request(`/api/attachments/${attachment.id}`)).status).toBe(302);

        expect(await auditOf(channel.id, admin.id)).toEqual(['admin_opened_private_channel']);
      },
    );

    it('records one opening when a page asks for everything at once', async () => {
      const { admin, channel, thread, url } = await privateChannel();
      const { request } = await as(admin);
      const all = await Promise.all(
        [
          '',
          '/members',
          '/threads',
          `/threads/${thread.id}`,
          `/threads/${thread.id}/responses`,
        ].map((path) => request(url + path)),
      );
      expect(all.map((res) => res.status)).toEqual([200, 200, 200, 200, 200]);
      expect(await auditOf(channel.id, admin.id)).toEqual(['admin_opened_private_channel']);
    });

    it('opens from an Attachment’s link alone, and records it', async () => {
      const { admin, channel, attachment } = await privateChannel();
      const { request } = await as(admin);
      expect((await request(`/api/attachments/${attachment.id}`)).status).toBe(302);
      expect(await auditOf(channel.id, admin.id)).toEqual(['admin_opened_private_channel']);
    });

    it('records nothing for a Thread that isn’t there, or for `view=own`', async () => {
      const { admin, channel, url } = await privateChannel();
      const { request } = await as(admin);
      const missing = `${url}/threads/00000000-0000-4000-8000-000000000000`;
      expect((await request(missing)).status).toBe(404);
      expect((await request(`${missing}/responses`)).status).toBe(404);
      expect((await request(`${url}?view=own`)).status).toBe(404);
      expect(await auditOf(channel.id, admin.id)).toEqual([]);
    });

    it('isn’t the Admin view, or recorded, in a Channel the Admin can read anyway', async () => {
      const admin = await createStaffMember({ role: 'admin' });
      const own = await insertChannel({ visibility: 'private', members: [{ staffId: admin.id }] });
      const open = await insertChannel();
      const { read } = await as(admin);
      for (const { id } of [own, open]) {
        for (const query of ['', '?view=admin']) {
          expect(await read<ChannelView>(`/api/channels/${id}${query}`)).toMatchObject({
            isAdminView: false,
            can: { viewAsAdmin: false },
          });
        }
        expect(await auditOf(id, admin.id)).toEqual([]);
      }
    });

    it('answers a Member who isn’t in it 404, whatever they ask for, and records nothing', async () => {
      const { channel, thread, attachment, url } = await privateChannel();
      const member = await createStaffMember();
      const { request } = await as(member);
      const paths = ['', '/members', '/threads'].flatMap((path) => [
        `${url}${path}`,
        `${url}${path}?view=admin`,
      ]);
      for (const path of [
        ...paths,
        `${url}/threads/${thread.id}`,
        `${url}/threads/${thread.id}/responses`,
        `/api/attachments/${attachment.id}`,
      ]) {
        expect((await request(path)).status, path).toBe(404);
      }
      expect(await auditOf(channel.id, member.id)).toEqual([]);
    });
  });

  describe('with one of its Threads shared with the Admin', () => {
    async function withShare() {
      const fixtures = await privateChannel();
      await insertThreadShare({
        thread: fixtures.thread,
        staffId: fixtures.admin.id,
        sharedBy: fixtures.owner.id,
      });
      return { ...fixtures, ...(await as(fixtures.admin)) };
    }

    it('opens that Thread through the share: they take part, and nothing is recorded', async () => {
      const { admin, channel, thread, attachment, url, request, read } = await withShare();
      expect(await read<ThreadView>(`${url}/threads/${thread.id}`)).toMatchObject({
        isAdminView: false,
        canRespond: true,
        canReact: true,
      });
      await read(`${url}/threads/${thread.id}/responses`);
      expect((await request(`/api/attachments/${attachment.id}`)).status).toBe(302);
      // What the page behind that Thread asks for: only what the share gives.
      expect(await read<ChannelView>(url)).toMatchObject({
        isAdminView: false,
        can: { viewAsAdmin: true },
      });
      const page = await read<ThreadPage>(`${url}/threads`);
      expect(page.threads.map((t) => t.id)).toEqual([thread.id]);
      expect(await auditOf(channel.id, admin.id)).toEqual([]);
    });

    it('gives the whole Channel read-only when asked, and records it', async () => {
      const { admin, channel, thread, other, url, read } = await withShare();
      expect(await read<ChannelView>(`${url}?view=admin`)).toMatchObject({ isAdminView: true });
      const page = await read<ThreadPage>(`${url}/threads?view=admin`);
      expect(page.threads.map((t) => t.id).sort()).toEqual([thread.id, other.id].sort());
      expect(page.threads.map((t) => t.canReact)).toEqual([false, false]);
      await read(`${url}/members?view=admin`);
      expect(await auditOf(channel.id, admin.id)).toEqual(['admin_opened_private_channel']);
    });

    it('makes any other Thread the Admin view, recorded', async () => {
      const { admin, channel, other, url, read } = await withShare();
      expect(await read<ThreadView>(`${url}/threads/${other.id}`)).toMatchObject({
        isAdminView: true,
        canRespond: false,
      });
      expect(await auditOf(channel.id, admin.id)).toEqual(['admin_opened_private_channel']);
    });
  });

  describe('Make me Channel admin', () => {
    it.each([
      { state: 'live', archived: false },
      { state: 'Archived', archived: true },
    ])(
      'makes the Admin a member and Channel admin of a $state Private channel, recorded',
      async ({ archived }) => {
        const { admin, channel, url } = await privateChannel({ archived });
        const { request, read } = await as(admin);
        const res = await request(`${url}/members/${admin.id}`, {
          method: 'PATCH',
          body: { isChannelAdmin: true },
        });
        expect(res.status).toBe(204);
        expect(await read<ChannelView>(url)).toMatchObject({
          isAdminView: false,
          isMember: true,
          isChannelAdmin: true,
        });
        expect(await auditOf(channel.id, admin.id)).toEqual([
          'admin_opened_private_channel',
          'channel_admin_appointed',
          'channel_member_added',
        ]);
        // No System thread and no Ping: the member list says it.
        const said = await asOwner((query) =>
          query('select 1 from thread where channel_id = $1 and author_id is null', [channel.id]),
        );
        expect(said.rows).toEqual([]);
        const pinged = await asOwner((query) =>
          query(
            'select 1 from ping p join thread t on t.id = p.thread_id where t.channel_id = $1',
            [channel.id],
          ),
        );
        expect(pinged.rows).toEqual([]);
        if (archived) {
          const reopened = await request(`${url}/archived`, { method: 'DELETE' });
          expect(reopened.status).toBe(200);
        }
      },
    );

    it('works for an Admin who is already a plain member', async () => {
      const admin = await createStaffMember({ role: 'admin' });
      const channel = await insertChannel({
        visibility: 'private',
        members: [{ staffId: admin.id }],
      });
      const { request, read } = await as(admin);
      const url = `/api/channels/${channel.id}`;
      expect((await read<ChannelMembers>(`${url}/members`)).can).toMatchObject({
        setChannelAdmin: false,
        makeSelfChannelAdmin: true,
      });
      const res = await request(`${url}/members/${admin.id}`, {
        method: 'PATCH',
        body: { isChannelAdmin: true },
      });
      expect(res.status).toBe(204);
      expect(await auditOf(channel.id, admin.id)).toEqual(['channel_admin_appointed']);
    });

    it('is for themself only: anyone else stays hidden, and nothing is recorded', async () => {
      const { admin, owner, channel, url } = await privateChannel();
      const { request } = await as(admin);
      for (const [staffId, isChannelAdmin] of [
        [owner.id, true],
        [owner.id, false],
        [admin.id, false],
      ] as const) {
        const res = await request(`${url}/members/${staffId}`, {
          method: 'PATCH',
          body: { isChannelAdmin },
        });
        expect(res.status).toBe(404);
      }
      expect(await auditOf(channel.id, admin.id)).toEqual([]);
    });
  });

  describe('GET /api/channels/private', () => {
    it('lists every Private channel with its members, and records nothing', async () => {
      const { admin, owner, channel } = await privateChannel();
      const archived = await privateChannel({ archived: true });
      const own = await insertChannel({ visibility: 'private', members: [{ staffId: admin.id }] });
      const open = await insertChannel({ members: [{ staffId: admin.id }] });
      const { read } = await as(admin);
      const list = await read<PrivateChannel[]>('/api/channels/private');
      const row = (id: string) => list.find((c) => c.id === id);
      expect(row(channel.id)).toEqual({
        id: channel.id,
        name: channel.name,
        isArchived: false,
        isMember: false,
        members: [{ staffId: owner.id, name: owner.name, isDeactivated: false }],
      });
      expect(row(archived.channel.id)).toMatchObject({ isArchived: true, isMember: false });
      expect(row(own.id)).toMatchObject({ isMember: true });
      expect(row(open.id)).toBeUndefined();
      expect(await auditOf(channel.id, admin.id)).toEqual([]);
    });
  });

  it('puts a Private channel the Admin opened in no other list and in no search', async () => {
    const { admin, channel, thread, url } = await privateChannel();
    const { request, read } = await as(admin);
    await read(url);
    for (const path of [
      '/api/channels',
      '/api/channels/browse',
      '/api/channels/browse?list=archived',
      `/api/search/channels?q=${encodeURIComponent(channel.name)}`,
      `/api/search/threads?q=${encodeURIComponent(thread.title)}`,
      `/api/search/channels?scope=my_channels_and_public&q=${encodeURIComponent(channel.name)}`,
      `/api/search/threads?scope=my_channels_and_public&q=${encodeURIComponent(thread.title)}`,
    ]) {
      expect(JSON.stringify(await read(path)), path).not.toContain(channel.id);
    }
    const inside = `/api/search/threads?in=${channel.id}&q=${encodeURIComponent(thread.title)}`;
    expect((await request(inside)).status).toBe(404);
  });
});
