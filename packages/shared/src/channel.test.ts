import { describe, expect, it } from 'vitest';
import {
  addChannelMemberBody,
  browseChannelsQuery,
  browseRouteSearch,
  channelMemberParams,
  channelParams,
  createChannelBody,
  deleteChannelBody,
  isChannelNameTyped,
  SPARK_IS_PUBLIC_MESSAGE,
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

  it.each([true, false])('accepts isSparkChannel %s on a Public channel', (isSparkChannel) => {
    expect(
      createChannelBody.parse({ name: 'Ops', visibility: 'public', isSparkChannel }),
    ).toMatchObject({ isSparkChannel });
  });

  it('accepts a Private channel that says it isn’t a Spark channel', () => {
    expect(
      createChannelBody.parse({ name: 'Ops', visibility: 'private', isSparkChannel: false }),
    ).toMatchObject({ visibility: 'private', isSparkChannel: false });
  });

  it('ignores the field older tabs still send', () => {
    expect(
      createChannelBody.parse({ name: 'Ops', visibility: 'public', publicKind: 'local' }),
    ).toEqual({ name: 'Ops', description: '', visibility: 'public' });
  });

  // Every rule a Staff member can trip says what to do, in plain English.
  it.each([
    [
      'a Private Spark channel',
      { name: 'Ops', visibility: 'private', isSparkChannel: true },
      'isSparkChannel',
      SPARK_IS_PUBLIC_MESSAGE,
    ],
    [
      'a Spark setting that isn’t yes or no',
      { name: 'Ops', visibility: 'public', isSparkChannel: 'yes' },
      'isSparkChannel',
      'Say whether it’s a Spark channel.',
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

  it.each([true, false])('accepts isSparkChannel %s on its own', (isSparkChannel) => {
    expect(updateChannelBody.parse({ isSparkChannel })).toEqual({ isSparkChannel });
  });

  it('accepts turning Private while saying it isn’t a Spark channel', () => {
    const change = { visibility: 'private' as const, isSparkChannel: false };
    expect(updateChannelBody.parse(change)).toEqual(change);
  });

  it.each([
    [
      'turning Private and into a Spark channel at once',
      { visibility: 'private', isSparkChannel: true },
      'isSparkChannel',
      SPARK_IS_PUBLIC_MESSAGE,
    ],
    [
      'a Spark setting that isn’t yes or no',
      { isSparkChannel: 'yes' },
      'isSparkChannel',
      'Say whether it’s a Spark channel.',
    ],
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
    expect(browseChannelsQuery.parse({ list: 'archived' })).toEqual({ list: 'archived' });
  });

  // Tabs left open across the release still send the old two names.
  it.each([
    ['communal', 'spark'],
    ['local', 'public'],
    ['spark', 'spark'],
    ['public', 'public'],
  ])('reads the list %s as %s', (sent, list) => {
    expect(browseChannelsQuery.parse({ list: sent })).toEqual({ list });
  });

  it('refuses any other list, saying why', () => {
    expect(browseChannelsQuery.safeParse({ list: 'secret' }).error?.issues[0]?.message).toBe(
      'Choose Spark, Public or Archived channels.',
    );
  });
});

describe('browseRouteSearch', () => {
  it('reads the list in the URL', () => {
    expect(browseRouteSearch.parse({ list: 'public' })).toEqual({ list: 'public' });
    expect(browseRouteSearch.parse({ list: 'archived' })).toEqual({ list: 'archived' });
    expect(browseRouteSearch.parse({})).toEqual({});
  });

  it.each(['local', 'communal', 'nonsense'])('opens the default page for ?list=%s', (list) => {
    expect(browseRouteSearch.parse({ list })).toEqual({ list: undefined });
  });

  it('reads the filter beside the list, keeping a space typed mid-phrase', () => {
    expect(browseRouteSearch.parse({ list: 'public', find: 'tour' })).toEqual({
      list: 'public',
      find: 'tour',
    });
    expect(browseRouteSearch.parse({ find: 'tour ' })).toEqual({ find: 'tour ' });
  });

  it.each(['  ', '', 3])('drops the filter %j', (find) => {
    expect(browseRouteSearch.parse({ find })).toEqual({ find: undefined });
  });
});

describe('deleteChannelBody', () => {
  it('asks for the Channel’s name when nothing was typed', () => {
    for (const body of [{}, { name: '  ' }]) {
      expect(deleteChannelBody.safeParse(body).error?.issues).toMatchObject([
        { path: ['name'], message: 'Type the Channel’s name to confirm.' },
      ]);
    }
  });
});

describe('isChannelNameTyped', () => {
  it.each([
    ['as shown', 'Front desk', 'Front desk'],
    ['with spaces around it', ' Front desk ', 'Front desk'],
    // A page shows two spaces as one, so nobody could tell.
    ['for a name that holds two spaces', 'Front desk', 'Front  desk'],
    ['with its accents written another way', 'Nin\u0303os', 'Ni\u00f1os'],
    // Phones and Macs change these while someone types.
    ['with a curly apostrophe', 'Doug\u2019s class', "Doug's class"],
    ['with a straight apostrophe', "Doug's class", 'Doug\u2019s class'],
    ['with curly quotation marks', '\u201cB2\u201d group', '"B2" group'],
    ['with a hyphen for a dash', 'Rota - May', 'Rota \u2013 May'],
    ['with two hyphens turned into a dash', 'Rota\u2014May', 'Rota--May'],
    ['with an ellipsis for three dots', 'Later\u2026', 'Later...'],
  ])('accepts the name typed %s', (_how, typed, name) => {
    expect(isChannelNameTyped(typed, name)).toBe(true);
  });

  it.each(['front desk', 'Front', 'Frontdesk', ''])('refuses %j for "Front desk"', (typed) => {
    expect(isChannelNameTyped(typed, 'Front desk')).toBe(false);
  });
});
