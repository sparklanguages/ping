import type { ThreadView } from '@ping/shared';

type Dated = { createdAt: string };

/** What's new in a Thread since the viewer's Ping began (screens.md › Thread view). */
export type WhatsNew = {
  /** The Ping began with the Thread itself, so the Thread is tinted and nothing scrolls. */
  threadIsNew: boolean;
  /** The first Thread Response under the "N new" divider, or -1 for none. */
  firstNewIndex: number;
  /**
   * How many Thread Responses sit under the divider. Not the Ping's count, which also
   * counts Mentions, reactions and new Threads.
   */
  newResponseCount: number;
};

/**
 * Thread Responses from the Ping's `firstAt` on are new, and the Thread is too when it
 * was started at or after it. A Ping that began after every Thread Response (a Mention
 * added in an edit, a reaction, or being added to the Thread) marks nothing new.
 */
export function whatsNew(thread: Dated, responses: Dated[], ping: ThreadView['ping']): WhatsNew {
  if (!ping) return { threadIsNew: false, firstNewIndex: -1, newResponseCount: 0 };
  const since = Date.parse(ping.firstAt);
  const firstNewIndex = responses.findIndex((r) => Date.parse(r.createdAt) >= since);
  return {
    threadIsNew: Date.parse(thread.createdAt) >= since,
    firstNewIndex,
    newResponseCount: firstNewIndex < 0 ? 0 : responses.length - firstNewIndex,
  };
}

/**
 * The Thread Response a Thread opens at: the first new one, under the divider. Null opens
 * at the top: with nothing new, when the Thread itself is new, or when a search result or
 * Thread Response link names its own target, which wins.
 */
export function openAtResponseId(
  responses: { id: string }[],
  news: WhatsNew,
  linkedResponseId: string | undefined,
): string | null {
  if (linkedResponseId || news.threadIsNew) return null;
  return responses[news.firstNewIndex]?.id ?? null;
}

/** How far from the bottom still counts as at the bottom, for rounding and a stray pixel. */
const BOTTOM_SLACK_PX = 16;

/** Whether a scroll container shows its end, so a Thread Response arriving live follows. */
export function isAtBottom(box: {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}): boolean {
  return box.scrollHeight - box.scrollTop - box.clientHeight <= BOTTOM_SLACK_PX;
}
