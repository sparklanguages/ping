// The Thread list controls' choices (Status, Pings, sort and direction), kept per Channel,
// and the Shared Threads screen's (Status, Channel and sort). Both are kept in this browser
// only, so a new device starts from the defaults (product.md › A Channel's Thread list). Storage can be missing or blocked; the page works without it.
import {
  DEFAULT_SHARED_THREADS_VIEW,
  DEFAULT_THREAD_LIST_VIEW,
  type SharedThreadsView,
  sharedThreadsView,
  type ThreadListView,
  threadListView,
} from '@ping/shared';
import { useState } from 'react';
import { readStored, writeStored } from '#/lib/storage';

export const threadListViewKey = (channelId: string) => `ping:thread-list:${channelId}`;

/** The Channel's kept view, or the defaults when there's none or it can't be read. */
export function readThreadListView(channelId: string): ThreadListView {
  return readView(threadListViewKey(channelId), threadListView, DEFAULT_THREAD_LIST_VIEW);
}

/** What's kept under `key`, or `fallback` when there's nothing or it can't be read. */
function readView<T>(key: string, schema: { parse(value: unknown): T }, fallback: T): T {
  const raw = readStored(key);
  if (raw === null) return fallback;
  try {
    return schema.parse(JSON.parse(raw));
  } catch {
    return fallback;
  }
}

export function saveThreadListView(channelId: string, view: ThreadListView) {
  writeStored(threadListViewKey(channelId), JSON.stringify(view));
}

/**
 * The Channel's view and a setter that keeps each change. Read once when the Channel
 * opens; the caller remounts per Channel.
 */
export function useThreadListView(channelId: string) {
  const [view, setView] = useState(() => readThreadListView(channelId));
  const change = (next: Partial<ThreadListView>) =>
    setView((last) => {
      const merged = { ...last, ...next };
      // Saving the same value twice (React may call an updater twice) does no harm.
      saveThreadListView(channelId, merged);
      return merged;
    });
  return [view, change] as const;
}

export const SHARED_THREADS_VIEW_KEY = 'ping:shared-threads';

/** The Shared Threads screen's kept view, or the defaults. */
export function readSharedThreadsView(): SharedThreadsView {
  return readView(SHARED_THREADS_VIEW_KEY, sharedThreadsView, DEFAULT_SHARED_THREADS_VIEW);
}

export function saveSharedThreadsView(view: SharedThreadsView) {
  writeStored(SHARED_THREADS_VIEW_KEY, JSON.stringify(view));
}

/** The Shared Threads screen's view and a setter that keeps each change. */
export function useSharedThreadsView() {
  const [view, setView] = useState(readSharedThreadsView);
  const change = (next: Partial<SharedThreadsView>) =>
    setView((last) => {
      const merged = { ...last, ...next };
      saveSharedThreadsView(merged);
      return merged;
    });
  return [view, change] as const;
}
