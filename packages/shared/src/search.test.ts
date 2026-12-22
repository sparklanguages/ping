import { describe, expect, it } from 'vitest';
import { searchChannelsQuery, searchRouteSearch, searchThreadsQuery } from './search';

const CHANNEL = '0b1f7d5e-8f53-4f7a-9f3e-1d1c1e5a7b10';
const STAFF = '7c3e2a1b-4d5f-4a6b-8c7d-9e0f1a2b3c4d';

const messageOf = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues[0]?.message;

describe('searchThreadsQuery', () => {
  it('trims the text and fills in the defaults, with no In or From', () => {
    expect(searchThreadsQuery.parse({ q: '  rota ' })).toEqual({
      q: 'rota',
      status: 'all',
      scope: 'my_channels',
      sort: 'best_match',
      limit: 50,
    });
  });

  it('takes a smaller page, as the query string sends it', () => {
    expect(searchThreadsQuery.parse({ q: 'rota', limit: '5' }).limit).toBe(5);
    expect(searchThreadsQuery.parse({ q: 'rota', limit: '1' }).limit).toBe(1);
    expect(searchThreadsQuery.parse({ q: 'rota', limit: '50' }).limit).toBe(50);
  });

  it('takes In, From, Status, Scope, Sort and a page cursor', () => {
    expect(
      searchThreadsQuery.parse({
        q: 'rota',
        in: CHANNEL,
        from: STAFF,
        status: 'resolved',
        scope: 'my_channels_and_public',
        sort: 'newest_first',
        after: CHANNEL,
      }),
    ).toEqual({
      q: 'rota',
      in: CHANNEL,
      from: STAFF,
      status: 'resolved',
      scope: 'my_channels_and_public',
      sort: 'newest_first',
      after: { threadId: CHANNEL },
      limit: 50,
    });
  });

  it('takes a Best match cursor, which carries the Thread’s place', () => {
    const after = `${CHANNEL}_0.6079271_1797976460911123`;
    expect(searchThreadsQuery.parse({ q: 'rota', after }).after).toEqual({
      threadId: CHANNEL,
      place: { rank: '0.6079271', latestActivityMicros: '1797976460911123' },
    });
  });

  it('takes a Best match cursor with a very low rank, as Postgres writes it', () => {
    for (const rank of ['0.00015473123', '1.5473123e-05', '1e-20', '1']) {
      const after = `${CHANNEL}_${rank}_1797976460911123`;
      expect(searchThreadsQuery.parse({ q: 'rota', after }).after?.place?.rank).toBe(rank);
    }
  });

  it.each([
    [
      'a cursor with a rank too big to read',
      { q: 'rota', after: `${CHANNEL}_1e39_1` },
      'That isn’t a Thread.',
    ],
    ['a bad cursor', { q: 'rota', after: 'nope' }, 'That isn’t a Thread.'],
    [
      'a cursor with a garbled place',
      { q: 'rota', after: `${CHANNEL}_high_now` },
      'That isn’t a Thread.',
    ],
    ['no text', {}, 'Type something to search for.'],
    ['only spaces', { q: '   ' }, 'Type something to search for.'],
    ['too much text', { q: 'a'.repeat(201) }, 'Keep the search to 200 characters or fewer.'],
    ['an unknown Status', { q: 'rota', status: 'closed' }, 'Choose All, Open or Resolved.'],
    [
      'an unknown Scope',
      { q: 'rota', scope: 'everything' },
      'Choose My Channels or My Channels + Public.',
    ],
    ['an unknown Sort', { q: 'rota', sort: 'oldest' }, 'Choose Best match or Newest first.'],
    ['a bad Channel', { q: 'rota', in: 'nope' }, 'That isn’t a Channel.'],
    ['a bad person', { q: 'rota', from: 'nope' }, 'That isn’t a Staff member.'],
    ['a page of none', { q: 'rota', limit: '0' }, 'Ask for 1 to 50 Threads.'],
    ['a page too big', { q: 'rota', limit: '51' }, 'Ask for 1 to 50 Threads.'],
    ['a page in parts', { q: 'rota', limit: '2.5' }, 'Ask for 1 to 50 Threads.'],
    ['a page that isn’t a number', { q: 'rota', limit: 'abc' }, 'Ask for 1 to 50 Threads.'],
  ])('refuses %s with a plain message', (_name, query, message) => {
    expect(messageOf(searchThreadsQuery.safeParse(query))).toBe(message);
  });
});

describe('searchChannelsQuery', () => {
  it('takes the text, Scope and Sort, My Channels and Best match by default', () => {
    expect(searchChannelsQuery.parse({ q: ' front ' })).toEqual({
      q: 'front',
      scope: 'my_channels',
      sort: 'best_match',
    });
    const wider = { q: 'front', scope: 'my_channels_and_public', sort: 'newest_first' };
    expect(searchChannelsQuery.parse(wider)).toEqual(wider);
  });
});

describe('searchRouteSearch', () => {
  it('defaults to nothing typed, the All tab, Status All, My Channels and Best match', () => {
    expect(searchRouteSearch.parse({})).toEqual({
      q: '',
      tab: 'all',
      status: 'all',
      scope: 'my_channels',
      sort: 'best_match',
    });
  });

  it('keeps the chips and the suggested Channel', () => {
    expect(
      searchRouteSearch.parse({
        q: 'rota',
        tab: 'threads',
        in: CHANNEL,
        from: STAFF,
        status: 'open',
        scope: 'my_channels_and_public',
        sort: 'newest_first',
        near: CHANNEL,
      }),
    ).toEqual({
      q: 'rota',
      tab: 'threads',
      in: CHANNEL,
      from: STAFF,
      status: 'open',
      scope: 'my_channels_and_public',
      sort: 'newest_first',
      near: CHANNEL,
    });
  });

  it('falls back to the defaults for anything a link garbled', () => {
    expect(
      searchRouteSearch.parse({
        q: 5,
        tab: 'people',
        in: 'x',
        from: 'y',
        status: 'z',
        scope: 's',
        sort: 't',
        near: 1,
      }),
    ).toEqual({
      q: '',
      tab: 'all',
      status: 'all',
      scope: 'my_channels',
      sort: 'best_match',
    });
  });
});
