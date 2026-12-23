// Shared Threads: the shapes the server answers with and the query the Shared Threads screen
// takes (product.md › Shared Threads, screens.md › Shared Threads).
import { z } from 'zod';
import { listThreadsQuery, type ThreadRow, threadListView } from './thread';

/** The screen's choices: Status, one Channel (null for all) and what it's sorted by. */
export const sharedThreadsView = threadListView.pick({ status: true, sort: true }).extend({
  channelId: z.uuid().toLowerCase().nullable().catch(null),
});
export type SharedThreadsView = z.infer<typeof sharedThreadsView>;

export const DEFAULT_SHARED_THREADS_VIEW: SharedThreadsView = sharedThreadsView.parse({});

/**
 * GET /api/shared-threads. A Channel with nothing shared in it any more counts as all of
 * them, because the screen remembers its choice. `after` is the last Thread of the page
 * before, for Load more.
 */
export const listSharedThreadsQuery = listThreadsQuery
  .pick({ status: true, sort: true, after: true })
  .extend({ channelId: z.uuid({ error: 'That isn’t a Channel.' }).toLowerCase().optional() });

/** A slim row: the Thread's title, where it is, and what's new in it for the viewer. */
export type SharedThreadRow = Pick<
  ThreadRow,
  | 'id'
  | 'channelId'
  | 'title'
  | 'createdAt'
  | 'latestActivityAt'
  | 'resolvedAt'
  | 'responseCount'
  | 'pingCount'
  | 'mentionsYou'
> & { channelName: string };

/** A page of the Threads shared with the viewer, newest first. */
export type SharedThreadPage = {
  threads: SharedThreadRow[];
  /** Pass as `after` to load the next page; null when this is the last. */
  nextCursor: string | null;
  /**
   * The Channels the filter offers, by name: every one with a Thread shared with the viewer,
   * whatever the filters are. Empty when nothing is shared with them.
   */
  channels: { id: string; name: string }[];
};

/** How many Open Threads are shared with the viewer: the count in the sidebar. */
export type SharedThreadSummary = { openCount: number };
