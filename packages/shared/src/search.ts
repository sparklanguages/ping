// Search: the queries the search routes take, the SPA's search route, and the shapes the
// server answers with (product.md › Search, screens.md › Search).
import { z } from 'zod';
import type { ChannelVisibility } from './channel';
import { THREAD_PAGE_SIZE, type ThreadAuthor } from './thread';

export const SEARCH_TEXT_MAX = 200;

const searchText = z
  .string({ error: 'Type something to search for.' })
  .trim()
  .min(1, 'Type something to search for.')
  .max(SEARCH_TEXT_MAX, `Keep the search to ${SEARCH_TEXT_MAX} characters or fewer.`);

/** The Status chip: Resolved threads are included by default. */
const searchStatus = z.enum(['all', 'open', 'resolved'], {
  error: 'Choose All, Open or Resolved.',
});
export type SearchStatus = z.infer<typeof searchStatus>;

/**
 * Where search looks. My Channels: the Channels they're a member of, and the Threads shared
 * with them. The wider scope adds every Public channel.
 */
const searchScope = z.enum(['my_channels', 'my_channels_and_public'], {
  error: 'Choose My Channels or My Channels + Public.',
});
export type SearchScope = z.infer<typeof searchScope>;

/** How results are ordered: by how well they match, or by Latest activity. */
const searchSort = z.enum(['best_match', 'newest_first'], {
  error: 'Choose Best match or Newest first.',
});
export type SearchSort = z.infer<typeof searchSort>;

const channelId = z.uuid({ error: 'That isn’t a Channel.' });
const staffId = z.uuid({ error: 'That isn’t a Staff member.' });

/** GET /api/search/channels: Channels whose name or description match. */
export const searchChannelsQuery = z.object({
  q: searchText,
  scope: searchScope.default('my_channels'),
  sort: searchSort.default('best_match'),
});

export type SearchChannelsQuery = z.infer<typeof searchChannelsQuery>;

const pageSizeMessage = `Ask for 1 to ${THREAD_PAGE_SIZE} Threads.`;

/** How many Threads a page holds: the search dialog asks for a few, the search screen for 50. */
const searchPageSize = z.coerce
  .number({ error: pageSizeMessage })
  .int(pageSizeMessage)
  .min(1, pageSizeMessage)
  .max(THREAD_PAGE_SIZE, pageSizeMessage)
  .default(THREAD_PAGE_SIZE);

/** A Thread ID, then maybe a rank and a time, both within what Postgres can read back. */
const CURSOR =
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(_[0-9](\.[0-9]{1,20})?(e-[0-3]?[0-9])?_[0-9]{1,17})?$/i;

/**
 * Where the page before ended: its last Thread's ID. Under Best match it also carries that
 * Thread's place (its rank, and its Latest activity in microseconds), so the next page is
 * right even when the Thread has since been edited or deleted.
 */
const searchCursor = z
  .string()
  .regex(CURSOR, 'That isn’t a Thread.')
  .transform((cursor) => {
    const [threadId = '', rank, latestActivityMicros] = cursor.split('_');
    return {
      threadId,
      ...(rank && latestActivityMicros ? { place: { rank, latestActivityMicros } } : {}),
    };
  });

/**
 * GET /api/search/threads: Threads whose title, description or a Thread Response match,
 * narrowed by the chips. In overrides Scope. `after` is the `nextCursor` of the page before, for Load more;
 * `limit` is the page's size.
 */
export const searchThreadsQuery = z.object({
  q: searchText,
  in: channelId.optional(),
  from: staffId.optional(),
  status: searchStatus.default('all'),
  scope: searchScope.default('my_channels'),
  sort: searchSort.default('best_match'),
  after: searchCursor.optional(),
  limit: searchPageSize,
});

export type SearchThreadsQuery = z.infer<typeof searchThreadsQuery>;

const searchTab = z.enum(['all', 'channels', 'threads']);
export type SearchTab = z.infer<typeof searchTab>;

/**
 * The SPA's /search route. A shared link may be garbled, so each part falls back to its
 * default. `near` is the Channel search was opened from: In is only suggested for it,
 * never applied.
 */
export const searchRouteSearch = z.object({
  q: z.string().catch(''),
  tab: searchTab.catch('all'),
  in: channelId.optional().catch(undefined),
  from: staffId.optional().catch(undefined),
  status: searchStatus.catch('all'),
  scope: searchScope.catch('my_channels'),
  sort: searchSort.catch('best_match'),
  near: channelId.optional().catch(undefined),
});
export type SearchRouteSearch = z.infer<typeof searchRouteSearch>;

/** A Channel that matched. Times are ISO strings. */
export type ChannelSearchResult = {
  id: string;
  name: string;
  description: string;
  visibility: ChannelVisibility;
  isArchived: boolean;
  isMember: boolean;
  /** The latest activity of any of its Threads, or when it was created. */
  latestActivityAt: string;
};

export type ChannelSearchResults = { channels: ChannelSearchResult[] };

/** Part of a snippet: matched words are marked, never sent as HTML. */
export type SnippetPart = { text: string; match: boolean };

/** One Thread that matched, once, however many of its Thread Responses matched. */
export type ThreadSearchResult = {
  id: string;
  channelId: string;
  channelName: string;
  channelIsArchived: boolean;
  /** The Thread number in its Channel, shown as "#3". */
  number: number;
  title: string;
  author: ThreadAuthor | null;
  createdAt: string;
  latestActivityAt: string;
  resolvedAt: string | null;
  /**
   * The Thread Response that matched, when the Thread's own title and description didn't:
   * the snippet is from it, and opening the result scrolls to it.
   */
  response: { id: string; author: ThreadAuthor; createdAt: string } | null;
  snippet: SnippetPart[];
};

/** A page of Thread results, in the order the search asked for. */
export type ThreadSearchPage = {
  threads: ThreadSearchResult[];
  /** Pass as `after` to load the next page; null when this is the last. */
  nextCursor: string | null;
};

/** Someone the From chip can pick: every Staff member who has joined, Deactivated included. */
export type SearchPerson = { staffId: string; name: string; isDeactivated: boolean };

export type SearchPeople = { people: SearchPerson[] };
