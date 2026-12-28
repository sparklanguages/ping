// RLS cases for the delete_channel system function (permissions.md › System functions,
// product.md › Deleting a Channel): an active company Admin deletes a Public channel, or a
// Private one they're a member of, with everything in it. ping_app can't delete a Channel
// itself, so this is the only way.
//
// The server decides first, but any ping_app connection can call it, so it guards itself on
// app.staff_id. It answers whether it deleted the Channel. That every row and file goes with
// it is tested through the route, in features/channel/delete-routes.int.test.ts, because
// these cases are rolled back and ping_app can't see most of the rows.
import { describe, expect, it } from 'vitest';
import {
  asOwner,
  asPingApp,
  createStaffMember,
  insertChannel,
  insertThread,
  insertThreadShare,
  type Query,
} from '../../db/test-support';

const deleteChannel = async (query: Query, channelId: string) =>
  (await query<{ deleted: boolean }>('select public.delete_channel($1) as deleted', [channelId]))
    .rows[0]?.deleted;

const channelExists = (channelId: string) =>
  asOwner(
    async (query) => (await query('select 1 from channel where id = $1', [channelId])).rowCount,
  );

describe('delete_channel', () => {
  it.each([
    ['a Public channel they aren’t in', 'public', false, false],
    ['an Archived Public channel they aren’t in', 'public', false, true],
    ['a Private channel they’re a plain member of', 'private', true, false],
    ['an Archived Private channel they’re a plain member of', 'private', true, true],
  ] as const)('deletes %s, for a company Admin', async (_n, visibility, isMember, archived) => {
    const admin = await createStaffMember({ role: 'admin' });
    const channelAdmin = await createStaffMember();
    const channel = await insertChannel({
      visibility,
      archived,
      members: [
        { staffId: channelAdmin.id, channelAdmin: true },
        ...(isMember ? [{ staffId: admin.id }] : []),
      ],
    });
    await asPingApp(admin.id, async (query) => {
      expect(await deleteChannel(query, channel.id)).toBe(true);
      const left = await query('select 1 from channel where id = $1', [channel.id]);
      expect(left.rowCount).toBe(0);
    });
  });

  it('does nothing when app.staff_id is unset', async () => {
    const channel = await insertChannel();
    await asPingApp(null, async (query) => {
      expect(await deleteChannel(query, channel.id)).toBe(false);
    });
  });

  it('does nothing for a Member, even the Channel’s admin', async () => {
    const channelAdmin = await createStaffMember();
    const channel = await insertChannel({
      members: [{ staffId: channelAdmin.id, channelAdmin: true }],
    });
    await asPingApp(channelAdmin.id, async (query) => {
      expect(await deleteChannel(query, channel.id)).toBe(false);
      const left = await query('select 1 from channel where id = $1', [channel.id]);
      expect(left.rowCount).toBe(1);
    });
  });

  it('does nothing for a Deactivated Admin', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const other = await createStaffMember({ role: 'admin' });
    const channel = await insertChannel({ members: [{ staffId: admin.id, channelAdmin: true }] });
    await asOwner((query) =>
      query('update staff_member set deactivated_at = now(), deactivated_by = $2 where id = $1', [
        admin.id,
        other.id,
      ]),
    );
    await asPingApp(admin.id, async (query) => {
      expect(await deleteChannel(query, channel.id)).toBe(false);
    });
  });

  it('does nothing for an Admin outside a Private channel, even while they’re viewing it', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const channelAdmin = await createStaffMember();
    const channel = await insertChannel({
      visibility: 'private',
      members: [{ staffId: channelAdmin.id, channelAdmin: true }],
    });
    await asPingApp(admin.id, async (query) => {
      expect(await deleteChannel(query, channel.id)).toBe(false);
      await query('select public.open_private_channel($1)', [channel.id]);
      expect(await deleteChannel(query, channel.id)).toBe(false);
      // Still there, and still open to them.
      const left = await query('select 1 from channel where id = $1', [channel.id]);
      expect(left.rowCount).toBe(1);
    });
  });

  it('does nothing for an Admin who only has a Thread of a Private channel shared with them', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const channelAdmin = await createStaffMember();
    const channel = await insertChannel({
      visibility: 'private',
      members: [{ staffId: channelAdmin.id, channelAdmin: true }],
    });
    const thread = await insertThread({ channelId: channel.id, authorId: channelAdmin.id });
    await insertThreadShare({ thread, staffId: admin.id, sharedBy: channelAdmin.id });
    await asPingApp(admin.id, async (query) => {
      expect(await deleteChannel(query, channel.id)).toBe(false);
    });
    expect(await channelExists(channel.id)).toBe(1);
  });

  it('answers false for a Channel that doesn’t exist', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    await asPingApp(admin.id, async (query) => {
      expect(await deleteChannel(query, '00000000-0000-4000-8000-00000000dead')).toBe(false);
    });
  });

  it('leaves the deletion’s audit record to the function: ping_app can’t write one', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    await asPingApp(admin.id, async (query) => {
      await expect(
        query(
          `insert into audit_event (actor_id, kind, channel_name) values ($1, 'channel_deleted', 'Rota')`,
          [admin.id],
        ),
      ).rejects.toThrow(/row-level security/);
    });
  });
});
