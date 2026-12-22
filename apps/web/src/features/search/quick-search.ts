// The search dialog's pure parts (screens.md › Search): which rows it lists, how the
// arrow keys move between them, and which words of a title to mark.
import type { ChannelSearchResult, SnippetPart, ThreadSearchResult } from '@ping/shared';

/** How many of each the dialog lists; the search screen has the rest. */
const QUICK_CHANNELS = 3;
export const QUICK_THREADS = 5;

/** The Channel the dialog was opened from, which "Only in" narrows to. */
export type QuickScope = { channelId: string; channelName: string };

export type QuickRow =
  | { kind: 'all' }
  | ({ kind: 'only' } & QuickScope)
  | { kind: 'channel'; channel: ChannelSearchResult }
  | { kind: 'thread'; thread: ThreadSearchResult }
  | { kind: 'wider' };

/** All results, Only in or Search Public channels too: the rows that open the search screen. */
export const isActionRow = (row: QuickRow) =>
  row.kind === 'all' || row.kind === 'only' || row.kind === 'wider';

/**
 * The rows, in order: All results, Only in (when opened from a Channel), then the top
 * Channels and Threads, then Search Public channels too, last so it's never between Only in
 * and its Threads. While Only in is chosen, `threads` are that Channel's and the Channels
 * are left out.
 */
export function quickRows({
  scope,
  scoped,
  channels,
  threads,
}: {
  scope?: QuickScope | undefined;
  scoped: boolean;
  channels: ChannelSearchResult[];
  threads: ThreadSearchResult[];
}): QuickRow[] {
  return [
    { kind: 'all' },
    ...(scope ? [{ kind: 'only' as const, ...scope }] : []),
    ...(scoped ? [] : channels.slice(0, QUICK_CHANNELS)).map((channel) => ({
      kind: 'channel' as const,
      channel,
    })),
    ...threads.slice(0, QUICK_THREADS).map((thread) => ({ kind: 'thread' as const, thread })),
    { kind: 'wider' },
  ];
}

/** What tells a row apart from the others, whatever its place in the list. */
const rowKey = (row: QuickRow) => {
  switch (row.kind) {
    case 'channel':
      return `channel:${row.channel.id}`;
    case 'thread':
      return `thread:${row.thread.id}`;
    case 'all':
    case 'only':
    case 'wider':
      return row.kind;
  }
};

/**
 * The highlighted row, by key so it stays put as results arrive, and whether the list shows
 * only the Channel's Threads. Reaching Only in scopes the list and reaching All results
 * unscopes it; the rows between keep whichever was last, so arrowing past Only in doesn't
 * swap the list under the cursor.
 */
export type Highlight = { key: string; scoped: boolean };

export const FRESH_HIGHLIGHT: Highlight = { key: 'all', scoped: false };

/** Where the highlighted row is now: All results, the first row, once it's gone. */
export const highlightedIndex = ({ key }: Highlight, rows: QuickRow[]) =>
  Math.max(
    rows.findIndex((row) => rowKey(row) === key),
    0,
  );

/** Highlights `row`. */
export const highlightRow = (current: Highlight, row: QuickRow): Highlight => ({
  key: rowKey(row),
  scoped: row.kind === 'only' ? true : row.kind === 'all' ? false : current.scoped,
});

/** Moves the highlight by `delta` rows, wrapping at either end. */
export function moveHighlight(current: Highlight, rows: QuickRow[], delta: number): Highlight {
  const from = highlightedIndex(current, rows);
  const row = rows[(((from + delta) % rows.length) + rows.length) % rows.length];
  return row ? highlightRow(current, row) : FRESH_HIGHLIGHT;
}

const WORD = /[\p{L}\p{N}]+/gu;

/** A rough English stem, so "booking" marks "Booked" as the server's stemming finds it. */
const stem = (word: string) => {
  const bare = word.replace(/(ing|ed|es|s)$/, '');
  return bare.length >= 3 ? bare : word;
};

/**
 * The title, with the words that match the typed text marked: those starting with a typed
 * word, or sharing its stem. Never HTML: the parts are text.
 */
export function markTitle(title: string, typed: string): SnippetPart[] {
  const terms = typed.toLowerCase().match(WORD) ?? [];
  const matches = (word: string) => {
    const lower = word.toLowerCase();
    return terms.some((term) => lower.startsWith(term) || stem(lower) === stem(term));
  };
  const parts: SnippetPart[] = [];
  const push = (text: string, match: boolean) => {
    if (text === '') return;
    const last = parts.at(-1);
    if (last && last.match === match) last.text += text;
    else parts.push({ text, match });
  };
  let from = 0;
  for (const found of title.matchAll(WORD)) {
    push(title.slice(from, found.index), false);
    push(found[0], matches(found[0]));
    from = found.index + found[0].length;
  }
  push(title.slice(from), false);
  return parts.length > 0 ? parts : [{ text: title, match: false }];
}
