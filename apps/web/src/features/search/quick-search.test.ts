import type { ChannelSearchResult, ThreadSearchResult } from '@ping/shared';
import { describe, expect, it } from 'vitest';
import {
  FRESH_HIGHLIGHT,
  type Highlight,
  highlightedIndex,
  isActionRow,
  markTitle,
  moveHighlight,
  type QuickRow,
  quickRows,
} from './quick-search';

describe('markTitle', () => {
  it('marks the words that start with a typed word, ignoring case', () => {
    expect(markTitle('Boiler room rota', 'ROT boil')).toEqual([
      { text: 'Boiler', match: true },
      { text: ' room ', match: false },
      { text: 'rota', match: true },
    ]);
  });

  it('marks another form of a typed word', () => {
    expect(markTitle('Booked the rooms', 'booking room')).toEqual([
      { text: 'Booked', match: true },
      { text: ' the ', match: false },
      { text: 'rooms', match: true },
    ]);
  });

  it('marks nothing when nothing is typed or nothing matches', () => {
    expect(markTitle('Boiler room', '  ')).toEqual([{ text: 'Boiler room', match: false }]);
    expect(markTitle('Boiler room', 'heater')).toEqual([{ text: 'Boiler room', match: false }]);
  });

  it('reads punctuation in the typed text as a gap, never as a pattern', () => {
    expect(markTitle('Room (2) is cold', '(2) .*')).toEqual([
      { text: 'Room (', match: false },
      { text: '2', match: true },
      { text: ') is cold', match: false },
    ]);
  });

  it('marks words in other alphabets', () => {
    expect(markTitle('Mañana: año nuevo', 'añ')).toEqual([
      { text: 'Mañana: ', match: false },
      { text: 'año', match: true },
      { text: ' nuevo', match: false },
    ]);
  });
});

const channel = (id: string): ChannelSearchResult => ({
  id,
  name: id,
  description: '',
  visibility: 'public',
  isArchived: false,
  isMember: true,
  latestActivityAt: '2026-11-01T00:00:00.000Z',
});

const thread = (id: string): ThreadSearchResult => ({
  id,
  channelId: 'c',
  channelName: 'c',
  channelIsArchived: false,
  number: 1,
  title: id,
  author: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  latestActivityAt: '2026-11-01T00:00:00.000Z',
  resolvedAt: null,
  response: null,
  snippet: [],
});

const kinds = (rows: QuickRow[]) =>
  rows.map((row) =>
    row.kind === 'channel' ? row.channel.id : row.kind === 'thread' ? row.thread.id : row.kind,
  );

const SCOPE = { channelId: 'front', channelName: 'front-desk' };
const channels = ['c1', 'c2', 'c3', 'c4'].map(channel);
const threads = ['t1', 't2', 't3', 't4', 't5', 't6'].map(thread);

describe('quickRows', () => {
  it('lists All results, up to 3 Channels and 5 Threads, then Search Public channels too', () => {
    expect(kinds(quickRows({ scoped: false, channels, threads }))).toEqual([
      'all',
      'c1',
      'c2',
      'c3',
      't1',
      't2',
      't3',
      't4',
      't5',
      'wider',
    ]);
  });

  it('offers Only in the Channel it was opened from', () => {
    expect(kinds(quickRows({ scope: SCOPE, scoped: false, channels: [], threads: [] }))).toEqual([
      'all',
      'only',
      'wider',
    ]);
  });

  it('marks All results, Only in and Search Public channels too as the rows that open the search screen', () => {
    const rows = quickRows({ scope: SCOPE, scoped: false, channels, threads });
    expect(rows.filter(isActionRow).map((row) => row.kind)).toEqual(['all', 'only', 'wider']);
  });

  it('shows only Threads while Only in is chosen', () => {
    expect(
      kinds(quickRows({ scope: SCOPE, scoped: true, channels, threads: threads.slice(0, 2) })),
    ).toEqual(['all', 'only', 't1', 't2', 'wider']);
  });
});

describe('the highlight', () => {
  const rows = quickRows({
    scope: SCOPE,
    scoped: false,
    channels: channels.slice(0, 1),
    threads: [],
  });
  /** What Enter would open. */
  const highlighted = (highlight: Highlight, list: QuickRow[]) =>
    kinds(list)[highlightedIndex(highlight, list)];

  it('starts on All results, unscoped', () => {
    expect(highlighted(FRESH_HIGHLIGHT, rows)).toBe('all');
    expect(FRESH_HIGHLIGHT.scoped).toBe(false);
  });

  it('scopes to the Channel on Only in, and stays scoped below it', () => {
    const onOnly = moveHighlight(FRESH_HIGHLIGHT, rows, 1);
    expect(highlighted(onOnly, rows)).toBe('only');
    expect(onOnly.scoped).toBe(true);
    const below = moveHighlight(onOnly, rows, 1);
    expect(highlighted(below, rows)).toBe('c1');
    expect(below.scoped).toBe(true);
  });

  it('unscopes on All results', () => {
    const onOnly = moveHighlight(FRESH_HIGHLIGHT, rows, 1);
    expect(moveHighlight(onOnly, rows, -1)).toEqual(FRESH_HIGHLIGHT);
  });

  it('wraps at either end', () => {
    const last = moveHighlight(FRESH_HIGHLIGHT, rows, -1);
    expect(highlighted(last, rows)).toBe('wider');
    expect(moveHighlight(last, rows, 1)).toEqual(FRESH_HIGHLIGHT);
  });

  it('stays on its row when results arrive or change in number', () => {
    const empty = quickRows({ scoped: false, channels: [], threads: [] });
    const onWider = moveHighlight(FRESH_HIGHLIGHT, empty, -1);
    const full = quickRows({ scoped: false, channels, threads });
    expect(highlighted(onWider, full)).toBe('wider');

    const onThread = moveHighlight(onWider, full, -1);
    expect(highlighted(onThread, full)).toBe('t5');
    expect(highlighted(onThread, quickRows({ scoped: false, channels: [], threads }))).toBe('t5');
  });

  it('goes back to All results when its row is gone', () => {
    const full = quickRows({ scoped: false, channels: [], threads });
    const onThread = moveHighlight(moveHighlight(FRESH_HIGHLIGHT, full, -1), full, -1);
    const fewer = quickRows({ scoped: false, channels: [], threads: threads.slice(0, 1) });
    expect(highlighted(onThread, fewer)).toBe('all');
  });
});
