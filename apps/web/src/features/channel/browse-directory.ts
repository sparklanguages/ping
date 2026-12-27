// What Browse channels shows: the Channels by name, those matching what's been typed, and
// their A to Z groups.
import type { BrowseChannel } from '@ping/shared';
import { foldText } from '#/lib/fold-text';

/**
 * The Channels by name, as a reader would sort them. The database sorts by byte, which puts
 * lower-case and accented names after all the others.
 */
export function sortByName<T extends { name: string }>(channels: readonly T[]): T[] {
  return [...channels].sort((a, b) => a.name.localeCompare(b.name));
}

/** Channels whose name or description contains the text. Empty text keeps them all. */
export function filterChannels(channels: readonly BrowseChannel[], text: string): BrowseChannel[] {
  const wanted = foldText(text.trim());
  return channels.filter(
    ({ name, description }) =>
      foldText(name).includes(wanted) || foldText(description).includes(wanted),
  );
}

/** Groups by the name's first letter, A to Z, with "#" first for anything that isn't A to Z. */
export function groupByLetter(
  channels: readonly BrowseChannel[],
): { letter: string; channels: BrowseChannel[] }[] {
  const groups = new Map<string, BrowseChannel[]>();
  for (const channel of channels) {
    const first = foldText(channel.name).charAt(0);
    const letter = /[a-z]/.test(first) ? first.toUpperCase() : '#';
    const group = groups.get(letter);
    if (group) group.push(channel);
    else groups.set(letter, [channel]);
  }
  // "#" comes before "A" in code unit order, so one comparison puts it first.
  return [...groups]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([letter, grouped]) => ({ letter, channels: grouped }));
}
