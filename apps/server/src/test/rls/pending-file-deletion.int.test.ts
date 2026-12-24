// RLS suite: pending_file_deletion is insert only for ping_app, and only for a file the acting
// Staff member removed, with its Attachment or its Thread Response, or on a Thread they may
// delete. Only ping_system reads, updates and deletes the queue.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  asOwner,
  asPingApp,
  asPingSystem,
  createStaffMember,
  insertAttachment,
  insertChannel,
  insertThread,
  insertThreadResponse,
} from '../../db/test-support';

const queue = `insert into pending_file_deletion (object_key) values ($1)`;

/** An Attachment on a Thread in a Channel of `visibility`, uploaded by its only member. */
async function attachedFile(visibility: 'public' | 'private') {
  const member = await createStaffMember();
  const channel = await insertChannel({
    visibility,
    members: [{ staffId: member.id, channelAdmin: true }],
  });
  const thread = await insertThread({ channelId: channel.id, authorId: member.id });
  const file = await insertAttachment({
    uploaderId: member.id,
    channelId: channel.id,
    threadId: thread.id,
  });
  return { member, channel, thread, file };
}

describe('pending_file_deletion as ping_app', () => {
  it('lets a Staff member queue the file of an Attachment they just removed, once it’s removed', async () => {
    const { member, file } = await attachedFile('private');
    const author = await createStaffMember();
    await asOwner((query) =>
      query(
        'update thread set author_id = $2 where id = (select thread_id from attachment where id = $1)',
        [file.id, author.id],
      ),
    );
    await asPingApp(member.id, async (query) => {
      await query('savepoint before');
      await expect(query(queue, [file.objectKey])).rejects.toThrow(/row-level security/);
      await query('rollback to before');
      await query('update attachment set removed_at = now(), removed_by = $2 where id = $1', [
        file.id,
        member.id,
      ]);
      expect((await query(queue, [file.objectKey])).rowCount).toBe(1);
    });
  });

  it('lets a Thread’s author queue its files, those on its Thread Responses included', async () => {
    const { member, channel, thread, file } = await attachedFile('private');
    const other = await createStaffMember();
    const response = await insertThreadResponse({
      threadId: thread.id,
      channelId: channel.id,
      authorId: other.id,
    });
    const responseFile = await insertAttachment({
      uploaderId: other.id,
      channelId: channel.id,
      threadResponseId: response.id,
    });
    await asPingApp(member.id, async (query) => {
      for (const key of [file.objectKey, responseFile.objectKey]) {
        expect((await query(queue, [key])).rowCount).toBe(1);
      }
    });
  });

  it('lets the author of a Thread Response queue its files once they delete it', async () => {
    const { channel, thread } = await attachedFile('public');
    const author = await createStaffMember();
    const response = await insertThreadResponse({
      threadId: thread.id,
      channelId: channel.id,
      authorId: author.id,
    });
    const file = await insertAttachment({
      uploaderId: author.id,
      channelId: channel.id,
      threadResponseId: response.id,
    });
    await asPingApp(author.id, async (query) => {
      await query('savepoint before');
      await expect(query(queue, [file.objectKey])).rejects.toThrow(/row-level security/);
      await query('rollback to before');
      await query(
        `update thread_response
            set body = null, body_text = null, deleted_at = now(), deleted_by = $2 where id = $1`,
        [response.id, author.id],
      );
      expect((await query(queue, [file.objectKey])).rowCount).toBe(1);
    });
  });

  it('lets a company Admin queue any file in a Channel they can read', async () => {
    const { file } = await attachedFile('public');
    const admin = await createStaffMember({ role: 'admin' });
    await asPingApp(admin.id, async (query) => {
      expect((await query(queue, [file.objectKey])).rowCount).toBe(1);
    });
  });

  it('refuses the file of an Attachment they can see and aren’t removing', async () => {
    const { file } = await attachedFile('public');
    const reader = await createStaffMember();
    await asPingApp(reader.id, async (query) => {
      await expect(query(queue, [file.objectKey])).rejects.toThrow(/row-level security/);
    });
  });

  it('refuses the file of a pending Attachment, its uploader included', async () => {
    const member = await createStaffMember();
    const pending = await insertAttachment({ uploaderId: member.id });
    await asPingApp(member.id, async (query) => {
      await expect(query(queue, [pending.objectKey])).rejects.toThrow(/row-level security/);
    });
  });

  it('refuses a key that belongs to no Attachment it can see', async () => {
    const { file } = await attachedFile('private');
    const outsider = await createStaffMember({ role: 'admin' });
    for (const key of [file.objectKey, randomUUID()]) {
      await asPingApp(outsider.id, async (query) => {
        await expect(query(queue, [key])).rejects.toThrow(/row-level security/);
      });
    }
  });

  it('refuses setting the attempts or the error', async () => {
    const { member, file } = await attachedFile('public');
    await asPingApp(member.id, async (query) => {
      await expect(
        query(`insert into pending_file_deletion (object_key, attempts) values ($1, 5)`, [
          file.objectKey,
        ]),
      ).rejects.toThrow(/permission denied/);
    });
  });

  it('refuses a Deactivated Staff member', async () => {
    const { member, file } = await attachedFile('public');
    const admin = await createStaffMember({ role: 'admin' });
    await asOwner((query) =>
      query('update staff_member set deactivated_at = now(), deactivated_by = $2 where id = $1', [
        member.id,
        admin.id,
      ]),
    );
    await asPingApp(member.id, async (query) => {
      await expect(query(queue, [file.objectKey])).rejects.toThrow(/row-level security/);
    });
  });

  it('refuses everything when app.staff_id is unset', async () => {
    const { file } = await attachedFile('public');
    await asPingApp(null, async (query) => {
      await expect(query(queue, [file.objectKey])).rejects.toThrow(/row-level security/);
    });
  });

  it('can’t read, update or delete the queue', async () => {
    const { member, file } = await attachedFile('public');
    await asOwner((query) => query(queue, [file.objectKey]));
    for (const statement of [
      'select object_key from pending_file_deletion',
      'update pending_file_deletion set attempts = 0',
      'delete from pending_file_deletion',
    ]) {
      await asPingApp(member.id, async (query) => {
        await expect(query(statement)).rejects.toThrow(/permission denied/);
      });
    }
  });
});

describe('pending_file_deletion as ping_system', () => {
  it('reads, records a failed attempt on, and deletes queued files', async () => {
    const { file } = await attachedFile('public');
    await asOwner((query) => query(queue, [file.objectKey]));
    await asPingSystem(async (query) => {
      const read = await query<{ object_key: string }>(
        'select object_key from pending_file_deletion where object_key = $1',
        [file.objectKey],
      );
      expect(read.rows).toEqual([{ object_key: file.objectKey }]);
      const failed = await query(
        `update pending_file_deletion set attempts = attempts + 1, last_error = 'timeout'
          where object_key = $1`,
        [file.objectKey],
      );
      expect(failed.rowCount).toBe(1);
      const done = await query('delete from pending_file_deletion where object_key = $1', [
        file.objectKey,
      ]);
      expect(done.rowCount).toBe(1);
    });
  });

  it('queues the file of a pending Attachment it sweeps', async () => {
    await asPingSystem(async (query) => {
      expect((await query(queue, [randomUUID()])).rowCount).toBe(1);
    });
  });
});
