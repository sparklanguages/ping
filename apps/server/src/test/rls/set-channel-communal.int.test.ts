// RLS cases for the set_channel_communal system function (permissions.md › System
// functions): an Admin makes a Public channel a Spark channel, or stops it being one.
// ping_app can't update is_communal itself, so this is the only way.
//
// The server decides first, but any ping_app connection can call the function, so it
// guards itself: an active Admin in app.staff_id, and a Public channel that isn't Archived.
// Being its Channel admin isn't enough. It answers whether it changed anything.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { asPingApp, createStaffMember, insertChannel, type Query } from '../../db/test-support';

const setCommunal = async (query: Query, channelId: string, communal: boolean) =>
  (
    await query<{ changed: boolean }>('select public.set_channel_communal($1, $2) as changed', [
      channelId,
      communal,
    ])
  ).rows[0]?.changed;

const isCommunal = async (query: Query, channelId: string) =>
  (
    await query<{ is_communal: boolean }>('select is_communal from channel where id = $1', [
      channelId,
    ])
  ).rows[0]?.is_communal;

describe('set_channel_communal', () => {
  it.each([
    ['an Admin who is in the Channel', true],
    ['an Admin who isn’t in the Channel', false],
  ])('lets %s make a Public channel a Spark channel, then stop', async (_name, isMember) => {
    const actor = await createStaffMember({ role: 'admin' });
    const channel = await insertChannel({ members: isMember ? [{ staffId: actor.id }] : [] });
    await asPingApp(actor.id, async (query) => {
      expect(await setCommunal(query, channel.id, true)).toBe(true);
      expect(await isCommunal(query, channel.id)).toBe(true);
      expect(await setCommunal(query, channel.id, false)).toBe(true);
      expect(await isCommunal(query, channel.id)).toBe(false);
    });
  });

  it('changes only the Channel it is given, and starts no System thread', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const channel = await insertChannel();
    const other = await insertChannel();
    await asPingApp(admin.id, async (query) => {
      expect(await setCommunal(query, channel.id, true)).toBe(true);
      expect(await isCommunal(query, other.id)).toBe(false);
      const threads = await query('select 1 from thread where channel_id = $1', [channel.id]);
      expect(threads.rowCount).toBe(0);
    });
  });

  it('answers false when the Channel is already that kind', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const plain = await insertChannel();
    const spark = await insertChannel({ spark: true });
    await asPingApp(admin.id, async (query) => {
      expect(await setCommunal(query, plain.id, false)).toBe(false);
      expect(await setCommunal(query, spark.id, true)).toBe(false);
    });
  });

  it('does nothing for a Channel admin who isn’t an Admin, either way', async () => {
    const actor = await createStaffMember();
    const members = [{ staffId: actor.id, channelAdmin: true }];
    const plain = await insertChannel({ members });
    const spark = await insertChannel({ spark: true, members });
    await asPingApp(actor.id, async (query) => {
      expect(await setCommunal(query, plain.id, true)).toBe(false);
      expect(await setCommunal(query, spark.id, false)).toBe(false);
      expect(await isCommunal(query, plain.id)).toBe(false);
      expect(await isCommunal(query, spark.id)).toBe(true);
    });
  });

  it.each([
    ['a plain member', true],
    ['a non-member', false],
  ])('does nothing for %s', async (_name, isMember) => {
    const actor = await createStaffMember();
    const channel = await insertChannel({ members: isMember ? [{ staffId: actor.id }] : [] });
    await asPingApp(actor.id, async (query) => {
      expect(await setCommunal(query, channel.id, true)).toBe(false);
      expect(await isCommunal(query, channel.id)).toBe(false);
    });
  });

  it('does nothing for a Channel admin of another Channel', async () => {
    const actor = await createStaffMember();
    await insertChannel({ members: [{ staffId: actor.id, channelAdmin: true }] });
    const channel = await insertChannel();
    await asPingApp(actor.id, async (query) => {
      expect(await setCommunal(query, channel.id, true)).toBe(false);
    });
  });

  it.each([
    ['a Private channel', { visibility: 'private' }],
    ['an Archived channel', { archived: true }],
  ] as const)(
    'does nothing in %s, even for a company Admin who is its Channel admin',
    async (_name, kind) => {
      const actor = await createStaffMember({ role: 'admin' });
      const channel = await insertChannel({
        ...kind,
        members: [{ staffId: actor.id, channelAdmin: true }],
      });
      await asPingApp(actor.id, async (query) => {
        expect(await setCommunal(query, channel.id, true)).toBe(false);
        expect(await isCommunal(query, channel.id)).toBe(false);
      });
    },
  );

  it('leaves an Archived Spark channel a Spark channel', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const channel = await insertChannel({ archived: true, spark: true });
    await asPingApp(admin.id, async (query) => {
      expect(await setCommunal(query, channel.id, false)).toBe(false);
      expect(await isCommunal(query, channel.id)).toBe(true);
    });
  });

  it('does nothing for a Deactivated Channel admin or company Admin', async () => {
    const channelAdmin = await createStaffMember({ deactivated: true });
    const admin = await createStaffMember({ role: 'admin', deactivated: true });
    const channel = await insertChannel({
      members: [{ staffId: channelAdmin.id, channelAdmin: true }],
    });
    for (const actor of [channelAdmin, admin]) {
      await asPingApp(actor.id, async (query) => {
        expect(await setCommunal(query, channel.id, true)).toBe(false);
      });
    }
  });

  it('does nothing when app.staff_id is unset or is no Staff member', async () => {
    const channel = await insertChannel();
    for (const staffId of [null, randomUUID()]) {
      await asPingApp(staffId, async (query) => {
        expect(await setCommunal(query, channel.id, true)).toBe(false);
      });
    }
  });
});
