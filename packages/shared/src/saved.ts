// Saved: the shapes the server answers with and the query the Saved view takes
// (product.md › Saved, screens.md › Pings and Saved views).
import { z } from 'zod';
import type { ThreadAuthor, ThreadRow } from './thread';

/** GET /api/saved. `after` is the last item of the page before, for Load more. */
export const listSavedQuery = z.object({
  after: z.uuid({ error: 'That isn’t a Thread or Thread Response.' }).optional(),
});

/** A Thread row in the Saved view: the same row as a Channel's feed, with the Channel's name. */
export type SavedThreadRow = ThreadRow & { channelName: string };

/** A Saved Thread Response: its own author and the start of its text, and the Thread it's in. */
export type SavedThreadResponseRow = {
  id: string;
  author: ThreadAuthor;
  createdAt: string;
  /** The start of its text, as plain text. */
  preview: string;
  thread: Pick<
    SavedThreadRow,
    'id' | 'channelId' | 'channelName' | 'number' | 'title' | 'resolvedAt'
  >;
};

/** One thing on the Saved list. */
export type SavedItem =
  | { kind: 'thread'; thread: SavedThreadRow }
  | { kind: 'thread_response'; response: SavedThreadResponseRow };

/** A page of the Staff member's Saved list, by when each was saved, newest first. */
export type SavedPage = {
  /**
   * Optional because an open tab can outlive its server: the release before this field
   * doesn't send it, after a rollback or during a deploy. Read it with `savedItems`.
   */
  items?: SavedItem[];
  /** The Threads among `items`: all that a tab opened before `items` existed reads. */
  threads: SavedThreadRow[];
  /** Pass as `after` to load the next page; null when this is the last. */
  nextCursor: string | null;
};

/** What a page lists, from a server that sends `items` or an older one that doesn't. */
export function savedItems(page: SavedPage): SavedItem[] {
  return page.items ?? page.threads.map((thread) => ({ kind: 'thread', thread }));
}

/**
 * How many Threads and Thread Responses the viewer has Saved, in all: the count on the home
 * screen. A separate answer because the Saved list comes a page at a time (THREAD_PAGE_SIZE).
 */
export type SavedSummary = {
  count: number;
};
