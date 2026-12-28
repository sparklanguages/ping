// Deleting a Channel through the real app (product.md › Deleting a Channel): what goes with
// it, what stays, and who hears. Beyond the permission matrix's allow and deny statuses.
// From #223.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOCAL_STORAGE } from '../../config';
import {
  asOwner,
  createStaffMember,
  insertAttachment,
  insertChannel,
  insertMention,
  insertReaction,
  insertThread,
  insertThreadResponse,
  insertThreadShare,
  type StaffFixture,
} from '../../db/test-support';
import { createStorage } from '../../lib/storage/storage';
import { sweepFiles } from '../../system-actions/sweepers';
import { createTestApp, jsonHeaders, signIn, type TestApp } from '../../test/test-app';

describe('DELETE /api/channels/:channelId', () => {
  let testApp: TestApp;
  beforeAll(() => {
    testApp = createTestApp();
  });
  afterAll(async () => {
    await testApp.close();
  });

  const deleteAs = async (staff: StaffFixture, channelId: string, body: unknown) =>
    testApp.app.request(`/api/channels/${channelId}`, {
      method: 'DELETE',
      headers: jsonHeaders({ cookie: await signIn(testApp, staff) }),
      body: JSON.stringify(body),
    });

  /** How many rows each table still holds for the Channel: every table with a channel_id. */
  const rowsOf = (channelId: string): Promise<Record<string, number>> =>
    asOwner(async (query) => {
      const tables = await query<{ name: string }>(
        `select table_name as name from information_schema.columns
          where table_schema = 'public' and column_name = 'channel_id' order by table_name`,
      );
      const counts: Record<string, number> = {};
      for (const { name } of tables.rows) {
        const { rowCount } = await query(`select 1 from ${name} where channel_id = $1`, [
          channelId,
        ]);
        counts[name] = rowCount ?? 0;
      }
      const own = await query('select 1 from channel where id = $1', [channelId]);
      return { ...counts, channel: own.rowCount ?? 0 };
    });

  /** A Channel with a row in every table that can hold one. */
  async function fullChannel(visibility: 'public' | 'private') {
    const [admin, member, sharee] = [
      await createStaffMember({ role: 'admin' }),
      await createStaffMember(),
      await createStaffMember(),
    ];
    const channel = await insertChannel({
      visibility,
      members: [{ staffId: member.id, channelAdmin: true }, { staffId: admin.id }],
    });
    const inChannel = { channelId: channel.id };
    const thread = await insertThread({ ...inChannel, authorId: member.id });
    const response = await insertThreadResponse({
      ...inChannel,
      threadId: thread.id,
      authorId: member.id,
    });
    const onThread = { ...inChannel, threadId: thread.id };
    const onResponse = { ...inChannel, threadResponseId: response.id };
    const files: string[] = [];
    for (const post of [onThread, onResponse]) {
      await insertReaction({ ...post, staffId: member.id });
      await insertMention({ ...post, staffId: admin.id });
      files.push((await insertAttachment({ ...post, uploaderId: member.id })).objectKey);
    }
    await insertThreadShare({ thread, staffId: sharee.id, sharedBy: member.id });
    await asOwner(async (query) => {
      const ids = [member.id, channel.id];
      await query('insert into ping (staff_id, channel_id, thread_id) values ($1, $2, $3)', [
        ...ids,
        thread.id,
      ]);
      await query(
        'insert into saved_thread (staff_id, channel_id, thread_id) values ($1, $2, $3)',
        [...ids, thread.id],
      );
      await query(
        `insert into saved_thread_response (staff_id, channel_id, thread_response_id)
         values ($1, $2, $3)`,
        [...ids, response.id],
      );
      const section = await query<{ id: string }>(
        `insert into section (staff_id, name, position) values ($1, 'Mornings', 0) returning id`,
        [member.id],
      );
      await query(
        `insert into section_channel (staff_id, channel_id, section_id, position)
         values ($1, $2, $3, 0)`,
        [...ids, section.rows[0]?.id],
      );
    });
    return { admin, member, sharee, channel, files };
  }

  it.each(['public', 'private'] as const)(
    'deletes every row of a %s Channel, and nothing of another’s',
    async (visibility) => {
      const { admin, channel, files } = await fullChannel(visibility);
      const other = await fullChannel(visibility);
      const before = await rowsOf(channel.id);
      const { audit_event: _none, ...holding } = before;
      // Every table that can hold a Channel's rows does, or this would prove nothing. A new
      // table with a channel_id fails here until fullChannel fills it.
      expect(Object.entries(holding).filter(([, n]) => n === 0)).toEqual([]);
      const otherBefore = await rowsOf(other.channel.id);

      const res = await deleteAs(admin, channel.id, { name: channel.name });
      expect(res.status).toBe(204);

      const { audit_event: audited, ...left } = await rowsOf(channel.id);
      expect(Object.entries(left).filter(([, n]) => n > 0)).toEqual([]);
      expect(audited).toBe(1);
      expect(await rowsOf(other.channel.id)).toEqual(otherBefore);
      const queued = await asOwner(
        async (query) =>
          (
            await query<{ object_key: string }>(
              'select object_key from pending_file_deletion where object_key = any($1)',
              [[...files, ...other.files]],
            )
          ).rows,
      );
      expect(queued.map((row) => row.object_key).sort()).toEqual([...files].sort());
    },
  );

  it('records who deleted it, when, and what it was called, and nothing else', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const channel = await insertChannel({ name: 'Summer camp' });
    await deleteAs(admin, channel.id, { name: 'Summer camp' });
    const events = await asOwner(
      async (query) =>
        (await query('select * from audit_event where channel_id = $1', [channel.id])).rows,
    );
    expect(events).toEqual([
      {
        id: expect.any(String),
        created_at: expect.any(Date),
        actor_id: admin.id,
        kind: 'channel_deleted',
        channel_id: channel.id,
        channel_name: 'Summer camp',
        target_staff_id: null,
        thread_id: null,
        ip_address: null,
        reason: null,
        trusted_device: null,
      },
    ]);
  });

  it('takes the stored file down at the next sweep', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const channel = await insertChannel({ members: [{ staffId: admin.id, channelAdmin: true }] });
    const cookie = await signIn(testApp, admin);
    const form = new FormData();
    form.append('file', new File(['name,room\nMarta,2\n'], 'rota.csv', { type: 'text/csv' }));
    const { 'content-type': _json, ...headers } = jsonHeaders({ cookie });
    const added = await testApp.app.request(`/api/channels/${channel.id}/attachments`, {
      method: 'POST',
      headers,
      body: form,
    });
    expect(added.status).toBe(201);
    const { id } = (await added.json()) as { id: string };
    const text = { type: 'text', text: 'The rota.' };
    const started = await testApp.app.request(`/api/channels/${channel.id}/threads`, {
      method: 'POST',
      headers: jsonHeaders({ cookie }),
      body: JSON.stringify({
        title: 'Rota',
        body: { type: 'doc', content: [{ type: 'paragraph', content: [text] }] },
        attachmentIds: [id],
      }),
    });
    expect(started.status).toBe(201);
    const objectKey = await asOwner(
      async (query) =>
        (
          await query<{ object_key: string }>('select object_key from attachment where id = $1', [
            id,
          ])
        ).rows[0]?.object_key ?? '',
    );
    const link = await testApp.app.request(`/api/attachments/${id}`, { headers: { cookie } });
    const signedUrl = link.headers.get('location') ?? '';
    expect((await fetch(signedUrl)).status).toBe(200);

    await deleteAs(admin, channel.id, { name: channel.name });
    await sweepFiles(
      { systemActions: testApp.systemActions, storage: createStorage(LOCAL_STORAGE) },
      { limit: 10_000 },
    );
    expect((await fetch(signedUrl)).status).toBe(404);
    const queued = await asOwner((query) =>
      query('select 1 from pending_file_deletion where object_key = $1', [objectKey]),
    );
    expect(queued.rowCount).toBe(0);
  });

  it.each([
    ['another name', 'Front desk'],
    ['the name in other capitals', 'winter rota'],
  ])('deletes nothing when what’s typed is %s', async (_n, typed) => {
    const admin = await createStaffMember({ role: 'admin' });
    const channel = await insertChannel({ name: 'Winter rota' });
    const res = await deleteAs(admin, channel.id, { name: typed });
    expect(res.status).toBe(400);
    const message = 'That isn’t this Channel’s name. Type it exactly as shown.';
    expect(await res.json()).toEqual({
      error: { code: 'validation', message, issues: [{ path: 'name', message }] },
    });
    expect((await rowsOf(channel.id)).channel).toBe(1);
  });

  it('says why its Channel admin can’t delete it, before looking at the name', async () => {
    const channelAdmin = await createStaffMember();
    const channel = await insertChannel({
      members: [{ staffId: channelAdmin.id, channelAdmin: true }],
    });
    const res = await deleteAs(channelAdmin, channel.id, { name: 'Wrong' });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: { code: 'forbidden', message: 'Only Admins can delete a Channel.' },
    });
  });

  it('lets an Admin delete a Private channel once they’ve made themself its Channel admin', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const owner = await createStaffMember();
    const channel = await insertChannel({
      visibility: 'private',
      members: [{ staffId: owner.id, channelAdmin: true }],
    });
    const request = async (path: string, method: string, body?: unknown) =>
      testApp.app.request(`/api/channels/${channel.id}${path}`, {
        method,
        headers: jsonHeaders({ cookie: await signIn(testApp, admin) }),
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    expect((await request('', 'GET')).status).toBe(200);
    expect((await deleteAs(admin, channel.id, { name: channel.name })).status).toBe(404);
    expect((await request(`/members/${admin.id}`, 'PATCH', { isChannelAdmin: true })).status).toBe(
      204,
    );
    expect((await deleteAs(admin, channel.id, { name: channel.name })).status).toBe(204);
  });

  it('answers one of two Admins deleting at once, and records it once', async () => {
    const [a, b] = [
      await createStaffMember({ role: 'admin' }),
      await createStaffMember({ role: 'admin' }),
    ];
    const channel = await insertChannel();
    const results = await Promise.all([a, b].map((s) => deleteAs(s, channel.id, channel)));
    expect(results.map((r) => r.status).sort()).toEqual([204, 404]);
    expect((await rowsOf(channel.id)).audit_event).toBe(1);
  });

  it('queues the file of a post that was still being saved when the delete began', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const channel = await insertChannel({ members: [{ staffId: admin.id, channelAdmin: true }] });
    const thread = await insertThread({ channelId: channel.id, authorId: admin.id });
    const objectKey = randomUUID();
    let deleting: Promise<Response> | undefined;
    await asOwner(async (query) => {
      await query('begin');
      // As posting does: it locks the Thread, then writes.
      await query('select 1 from thread where id = $1 for no key update', [thread.id]);
      deleting = deleteAs(admin, channel.id, { name: channel.name });
      // Until the delete waits for that lock. On another connection: a transaction reads
      // pg_stat_activity once and keeps it.
      const waiting = () =>
        asOwner(
          async (other) =>
            (
              await other(
                `select 1 from pg_stat_activity
                  where datname = current_database() and wait_event_type = 'Lock'
                    and query like '%delete_channel%'`,
              )
            ).rowCount,
        );
      await expect.poll(waiting).toBe(1);
      await query(
        `insert into attachment (channel_id, thread_id, uploader_id, object_key,
                                 original_filename, content_type, size_bytes)
         values ($1, $2, $3, $4, 'rota.pdf', 'application/pdf', 12)`,
        [channel.id, thread.id, admin.id, objectKey],
      );
      await query('commit');
    });
    expect((await deleting)?.status).toBe(204);
    const queued = await asOwner((query) =>
      query('select 1 from pending_file_deletion where object_key = $1', [objectKey]),
    );
    expect(queued.rowCount).toBe(1);
  });

  /** Until `count` connections wait for a lock. On a connection of its own, as above. */
  const waitForLocks = (count: number) =>
    expect
      .poll(() =>
        asOwner(
          async (query) =>
            (
              await query(
                `select 1 from pg_stat_activity
                  where datname = current_database() and wait_event_type = 'Lock'`,
              )
            ).rowCount,
        ),
      )
      .toBe(count);

  /** The Channel's membership lock, as lockChannelMembership takes it. */
  const MEMBERSHIP_LOCK = `select pg_advisory_xact_lock(hashtext('ping.channel_membership'), hashtext($1))`;

  it.each([
    ['saving its settings', 'PATCH', '', { description: 'Who covers when.' }],
    [
      'starting a Thread',
      'POST',
      '/threads',
      {
        title: 'Cover',
        body: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Who?' }] }],
        },
      },
    ],
    ['placing it in a Section', 'PUT', '/section', 'section'],
    ['reacting to a Thread', 'PUT', '/threads/THREAD/reactions/%F0%9F%91%8D', undefined],
    [
      'reacting to a Thread Response',
      'PUT',
      '/threads/THREAD/responses/RESPONSE/reactions/%F0%9F%91%8D',
      undefined,
    ],
  ])('answers 404 to %s while it’s being deleted', async (_what, method, path, body) => {
    const [admin, member, author] = [
      await createStaffMember({ role: 'admin' }),
      await createStaffMember(),
      await createStaffMember(),
    ];
    const channel = await insertChannel({
      members: [{ staffId: member.id, channelAdmin: true }, { staffId: author.id }],
    });
    const thread = await insertThread({ channelId: channel.id, authorId: author.id });
    const response = await insertThreadResponse({
      channelId: channel.id,
      threadId: thread.id,
      authorId: author.id,
    });
    const section = await asOwner((query) =>
      query<{ id: string }>(
        `insert into section (staff_id, name, position) values ($1, 'Mornings', 0) returning id`,
        [member.id],
      ),
    );
    const cookie = await signIn(testApp, member);
    const url = path.replace('THREAD', thread.id).replace('RESPONSE', response.id);
    const sent = body === 'section' ? { sectionId: section.rows[0]?.id, position: 0 } : body;
    let answer: Response | Promise<Response> | undefined;
    await asOwner(async (query) => {
      await query('begin');
      // As the route does: the lock, then the function, as the Admin.
      await query(MEMBERSHIP_LOCK, [channel.id]);
      await query(`select set_config('app.staff_id', $1, true)`, [admin.id]);
      await query('select public.delete_channel($1)', [channel.id]);
      answer = testApp.app.request(`/api/channels/${channel.id}${url}`, {
        method,
        headers: jsonHeaders({ cookie }),
        ...(sent ? { body: JSON.stringify(sent) } : {}),
      });
      await waitForLocks(1);
      await query('commit');
    });
    expect((await answer)?.status).toBe(404);
  });

  it('refuses the old name when a rename was already being saved', async () => {
    const [admin, channelAdmin] = [
      await createStaffMember({ role: 'admin' }),
      await createStaffMember(),
    ];
    const channel = await insertChannel({
      members: [{ staffId: channelAdmin.id, channelAdmin: true }],
    });
    const cookie = await signIn(testApp, channelAdmin);
    let renaming: Response | Promise<Response> | undefined;
    let deleting: Promise<Response> | undefined;
    await asOwner(async (query) => {
      await query('begin');
      // Holds the rename just before it saves.
      await query('select 1 from channel where id = $1 for update', [channel.id]);
      renaming = testApp.app.request(`/api/channels/${channel.id}`, {
        method: 'PATCH',
        headers: jsonHeaders({ cookie }),
        body: JSON.stringify({ name: 'Summer rota' }),
      });
      await waitForLocks(1);
      deleting = deleteAs(admin, channel.id, { name: channel.name });
      await waitForLocks(2);
      await query('commit');
    });
    expect((await renaming)?.status).toBe(200);
    expect((await deleting)?.status).toBe(400);
    expect((await rowsOf(channel.id)).channel).toBe(1);
  });

  it('doesn’t deadlock with Deactivating its only Channel admin', async () => {
    const [admin, leaver, member] = [
      await createStaffMember({ role: 'admin' }),
      await createStaffMember(),
      await createStaffMember(),
    ];
    const channel = await insertChannel({
      members: [{ staffId: leaver.id, channelAdmin: true }, { staffId: member.id }],
    });
    const thread = await insertThread({ channelId: channel.id, authorId: member.id });
    const cookie = await signIn(testApp, admin);
    let deactivating: Response | Promise<Response> | undefined;
    await asOwner(async (query) => {
      await query('insert into ping (staff_id, channel_id, thread_id) values ($1, $2, $3)', [
        leaver.id,
        channel.id,
        thread.id,
      ]);
      await query('begin');
      await query(MEMBERSHIP_LOCK, [channel.id]);
      // Where delete_channel stands when it has taken the Channel but not yet its Pings.
      await query('select 1 from channel where id = $1 for update', [channel.id]);
      await query('select 1 from channel_member where channel_id = $1 for update', [channel.id]);
      deactivating = testApp.app.request(`/api/staff/${leaver.id}/deactivate`, {
        method: 'POST',
        headers: jsonHeaders({ cookie }),
      });
      await waitForLocks(1);
      await query(`select set_config('app.staff_id', $1, true)`, [admin.id]);
      await query('select public.delete_channel($1)', [channel.id]);
      await query('commit');
    });
    expect((await deactivating)?.status).toBe(200);
    expect((await rowsOf(channel.id)).channel).toBe(0);
  });
});
