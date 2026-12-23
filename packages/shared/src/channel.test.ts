import { describe, expect, it } from 'vitest';
import {
  addChannelMemberBody,
  browseChannelsQuery,
  browseRouteSearch,
  channelMemberParams,
  channelParams,
  createChannelBody,
  setChannelAdminBody,
  updateChannelBody,
} from './channel';

describe('createChannelBody', () => {
  it('accepts a name, description and visibility, trimming the text', () => {
    expect(
      createChannelBody.parse({
        name: '  Front desk ',
        description: ' Reception and visitors ',
        visibility: 'private',
      }),
    ).toEqual({ name: 'Front desk', description: 'Reception and visitors', visibility: 'private' });
  });

  it('defaults the description to empty', () => {
    expect(createChannelBody.parse({ name: 'Ops', visibility: 'public' })).toEqual({
      name: 'Ops',
      description: '',
      visibility: 'public',
    });
  });

  it.each(['communal', 'local'] as const)('accepts a %s Public channel', (publicKind) => {
    expect(
      createChannelBody.parse({ name: 'Ops', visibility: 'public', publicKind }),
    ).toMatchObject({ publicKind });
  });

  // Every rule a Staff member can trip says what to do, in plain English.
  it.each([
    [
      'a Private channel that is Communal',
      { name: 'Ops', visibility: 'private', publicKind: 'communal' },
      'publicKind',
      'Only a Public channel can be Communal or Local.',
    ],
    [
      'an unknown kind',
      { name: 'Ops', visibility: 'public', publicKind: 'global' },
      'publicKind',
      'Choose Communal or Local.',
    ],
    ['an empty name', { name: '', visibility: 'public' }, 'name', 'Give the Channel a name.'],
    [
      'a name of only spaces',
      { name: '   ', visibility: 'public' },
      'name',
      'Give the Channel a name.',
    ],
    ['no name', { visibility: 'public' }, 'name', 'Give the Channel a name.'],
    [
      'a name over 80 characters',
      { name: 'x'.repeat(81), visibility: 'public' },
      'name',
      'Keep the name to 80 characters or fewer.',
    ],
    [
      'a description over 500 characters',
      { name: 'Ops', description: 'x'.repeat(501), visibility: 'public' },
      'description',
      'Keep the description to 500 characters or fewer.',
    ],
    [
      'an unknown visibility',
      { name: 'Ops', visibility: 'secret' },
      'visibility',
      'Choose Public or Private.',
    ],
    ['no visibility', { name: 'Ops' }, 'visibility', 'Choose Public or Private.'],
  ])('refuses %s, saying why', (_name, body, path, message) => {
    const result = createChannelBody.safeParse(body);
    expect(
      result.error?.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    ).toEqual([{ path, message }]);
  });
});

describe('channelParams', () => {
  it('accepts a UUID', () => {
    const channelId = '00000000-0000-4000-8000-000000000101';
    expect(channelParams.parse({ channelId })).toEqual({ channelId });
  });

  it('reads an ID in capitals as the same Channel', () => {
    const channelId = '00000000-0000-4000-8000-0000000000c1';
    expect(channelParams.parse({ channelId: channelId.toUpperCase() })).toEqual({ channelId });
  });

  it('refuses anything else, saying why', () => {
    expect(channelParams.safeParse({ channelId: 'front-desk' }).error?.issues[0]?.message).toBe(
      'That isn’t a Channel link.',
    );
  });
});

describe('the member schemas', () => {
  const staffId = '00000000-0000-4000-8000-0000000000b1';
  const channelId = '00000000-0000-4000-8000-0000000000c1';

  it('accept a Channel and Staff member link', () => {
    expect(channelMemberParams.parse({ channelId, staffId })).toEqual({ channelId, staffId });
  });

  it('read a Staff member ID in capitals as the same person', () => {
    const inCapitals = staffId.toUpperCase();
    expect(channelMemberParams.parse({ channelId, staffId: inCapitals }).staffId).toBe(staffId);
    expect(addChannelMemberBody.parse({ staffId: inCapitals })).toEqual({ staffId });
  });

  it('accept the Staff member to add, and the Channel admin role to set', () => {
    expect(addChannelMemberBody.parse({ staffId })).toEqual({ staffId });
    expect(setChannelAdminBody.parse({ isChannelAdmin: true })).toEqual({ isChannelAdmin: true });
  });

  it.each([
    ['a missing Staff member to add', addChannelMemberBody, {}, 'Choose a Staff member to add.'],
    [
      'a Staff member to add that is no ID',
      addChannelMemberBody,
      { staffId: 'jordi' },
      'Choose a Staff member to add.',
    ],
    [
      'a missing Channel admin role',
      setChannelAdminBody,
      {},
      'Say whether they should be Channel admin.',
    ],
    [
      'a Staff member link that is no ID',
      channelMemberParams,
      { channelId, staffId: 'jordi' },
      'That isn’t a Staff member.',
    ],
  ])('say what to do about %s', (_name, schema, input, message) => {
    const result = schema.safeParse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(message);
  });
});

describe('updateChannelBody', () => {
  it('accepts the settings form, trimming the text', () => {
    expect(
      updateChannelBody.parse({
        name: ' Front desk ',
        description: ' Visitors ',
        resolvePolicy: 'author_and_channel_admins',
      }),
    ).toEqual({
      name: 'Front desk',
      description: 'Visitors',
      resolvePolicy: 'author_and_channel_admins',
    });
  });

  it('accepts a visibility on its own, Public included, so the server can refuse it', () => {
    expect(updateChannelBody.parse({ visibility: 'private' })).toEqual({ visibility: 'private' });
    expect(updateChannelBody.parse({ visibility: 'public' })).toEqual({ visibility: 'public' });
  });

  it('accepts Communal or Local on its own', () => {
    expect(updateChannelBody.parse({ publicKind: 'communal' })).toEqual({ publicKind: 'communal' });
    expect(updateChannelBody.parse({ publicKind: 'local' })).toEqual({ publicKind: 'local' });
  });

  it.each([
    [
      'turning Private and Local at once',
      { visibility: 'private', publicKind: 'local' },
      'publicKind',
      'Only a Public channel can be Communal or Local.',
    ],
    ['an unknown kind', { publicKind: 'global' }, 'publicKind', 'Choose Communal or Local.'],
    ['nothing to change', {}, '', 'Change at least one setting.'],
    ['an empty name', { name: ' ' }, 'name', 'Give the Channel a name.'],
    ['a long name', { name: 'x'.repeat(81) }, 'name', 'Keep the name to 80 characters or fewer.'],
    [
      'a long description',
      { description: 'x'.repeat(501) },
      'description',
      'Keep the description to 500 characters or fewer.',
    ],
    [
      'an unknown resolve setting',
      { resolvePolicy: 'anyone' },
      'resolvePolicy',
      'Choose who can resolve threads.',
    ],
    ['an unknown visibility', { visibility: 'secret' }, 'visibility', 'Choose Public or Private.'],
  ])('refuses %s, saying why', (_name, body, path, message) => {
    const result = updateChannelBody.safeParse(body);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => [i.path.join('.'), i.message])).toEqual([
      [path, message],
    ]);
  });
});

describe('browseChannelsQuery', () => {
  it('takes a list, or none for every Public channel', () => {
    expect(browseChannelsQuery.parse({})).toEqual({});
    expect(browseChannelsQuery.parse({ list: 'communal' })).toEqual({ list: 'communal' });
    expect(browseChannelsQuery.parse({ list: 'local' })).toEqual({ list: 'local' });
    expect(browseChannelsQuery.parse({ list: 'archived' })).toEqual({ list: 'archived' });
  });

  it('refuses any other list, saying why', () => {
    expect(browseChannelsQuery.safeParse({ list: 'secret' }).error?.issues[0]?.message).toBe(
      'Choose Communal, Local or Archived channels.',
    );
  });
});

describe('browseRouteSearch', () => {
  it('reads the list in the URL, and ignores a garbled one', () => {
    expect(browseRouteSearch.parse({ list: 'local' })).toEqual({ list: 'local' });
    expect(browseRouteSearch.parse({ list: 'secret' })).toEqual({ list: undefined });
    expect(browseRouteSearch.parse({})).toEqual({});
  });
});
