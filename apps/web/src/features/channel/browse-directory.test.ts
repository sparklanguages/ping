import type { BrowseChannel } from '@ping/shared';
import { describe, expect, it } from 'vitest';
import { filterChannels, groupByLetter, sortByName } from './browse-directory';

const channel = (name: string, description = ''): BrowseChannel => ({
  id: name,
  name,
  description,
  visibility: 'public',
  memberCount: 1,
  isMember: false,
  isSparkChannel: false,
});
const names = (channels: BrowseChannel[]) => channels.map((c) => c.name);
const grouped = (channels: BrowseChannel[]) =>
  groupByLetter(channels).map((group) => [group.letter, names(group.channels)]);

describe('sortByName', () => {
  it('sorts as a reader would, whatever the capitals and accents, and leaves its input alone', () => {
    const served = ['C1 Advanced M+W', 'C1 Advanced evening', 'Zumba', 'bus', 'Àlgebra', 'Art'];
    const all = served.map((n) => channel(n));
    expect(names(sortByName(all))).toEqual([
      'Àlgebra',
      'Art',
      'bus',
      'C1 Advanced evening',
      'C1 Advanced M+W',
      'Zumba',
    ]);
    expect(names(all)).toEqual(served);
  });
});

describe('filterChannels', () => {
  it('finds a name or description, ignoring accents and capitals', () => {
    const all = [channel('Càtering'), channel('Exams', 'Cambridge dates'), channel('Social')];
    expect(names(filterChannels(all, ' CATER '))).toEqual(['Càtering']);
    expect(names(filterChannels(all, 'cambridge'))).toEqual(['Exams']);
    expect(filterChannels(all, '  ')).toHaveLength(3);
    expect(filterChannels(all, 'zzz')).toEqual([]);
  });

  it('does not match across the end of a name and the start of its description', () => {
    expect(filterChannels([channel('Exams', 'Cambridge')], 'exams cam')).toEqual([]);
  });
});

describe('groupByLetter', () => {
  it('groups A to Z, accents with their letter and everything else under #', () => {
    const all = ['Àlgebra', 'Art', 'bus', '1st ESO', '¡Hola!'].map((n) => channel(n));
    expect(grouped(all)).toEqual([
      ['#', ['1st ESO', '¡Hola!']],
      ['A', ['Àlgebra', 'Art']],
      ['B', ['bus']],
    ]);
  });

  it('puts the groups in order whatever the Channels’ order, and keeps it within a group', () => {
    const all = ['Zumba', 'bus', 'Art', 'Bali', '1st ESO'].map((n) => channel(n));
    expect(grouped(all)).toEqual([
      ['#', ['1st ESO']],
      ['A', ['Art']],
      ['B', ['bus', 'Bali']],
      ['Z', ['Zumba']],
    ]);
  });
});
