import {
  type SharedThreadRow as SharedThreadRowData,
  type SharedThreadsView,
  threadResponseCount,
} from '@ping/shared';
import { Link } from '@tanstack/react-router';
import { CircleCheckIcon, HashIcon } from 'lucide-react';
import { PostedAt } from '#/components/PostedAt';
import { Badge } from '#/components/ui/badge';
import { cn } from '#/lib/utils';
import { threadCardClass } from './thread-card';

/**
 * A row in the Shared Threads screen, as slim as the Pings view's: the title, where and
 * when, and what's new or that it's Resolved. The time is the one the list is sorted by. The
 * whole card opens the Thread in its Channel.
 */
export function SharedThreadRow({
  thread,
  sort,
}: {
  thread: SharedThreadRowData;
  sort: SharedThreadsView['sort'];
}) {
  return (
    <div
      className={cn(
        // Nobody starts a System thread, so none is shared.
        threadCardClass({ resolvedAt: thread.resolvedAt, isSystem: false }),
        'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2.25',
      )}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h2
            className={cn(
              'min-w-0 [overflow-wrap:anywhere] max-md:line-clamp-2 md:truncate',
              thread.resolvedAt ? 'font-medium text-muted-foreground' : 'font-semibold',
            )}
          >
            <Link
              to="/channels/$channelId/threads/$threadId"
              params={{ channelId: thread.channelId, threadId: thread.id }}
              // A long title is cut, so hovering shows all of it.
              title={thread.title}
              className="outline-none after:absolute after:inset-0 after:rounded-lg"
            >
              {thread.title}
            </Link>
          </h2>
          {thread.mentionsYou ? <Badge variant="mention">@You</Badge> : null}
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-x-1.5 text-xs text-muted-foreground max-md:flex-wrap">
          {/* On a phone the Channel name takes a line of its own, or the rest would cut it. */}
          <span className="flex min-w-0 items-center gap-1 font-semibold max-md:w-full">
            <HashIcon aria-hidden="true" className="size-3 shrink-0" />
            <span className="truncate">{thread.channelName}</span>
          </span>
          <span aria-hidden="true" className="max-md:hidden">
            ·
          </span>
          <span className="shrink-0">{threadResponseCount(thread.responseCount)}</span>
          <span aria-hidden="true">·</span>
          <PostedAt
            at={sort === 'date_started' ? thread.createdAt : thread.latestActivityAt}
            format="short"
            className="shrink-0"
          />
        </div>
      </div>
      {thread.pingCount > 0 ? (
        <Badge variant="ping" className="min-w-7">
          {thread.pingCount} new
          {/* The flat card says it to everyone else. */}
          {thread.resolvedAt ? <span className="sr-only">, Resolved</span> : null}
        </Badge>
      ) : thread.resolvedAt ? (
        <Badge variant="tag">
          <CircleCheckIcon aria-hidden="true" />
          Resolved
        </Badge>
      ) : null}
    </div>
  );
}
