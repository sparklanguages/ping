import { type PingRow as PingRowData, threadResponseCount } from '@ping/shared';
import { Link } from '@tanstack/react-router';
import { HashIcon } from 'lucide-react';
import { PostedAt } from '#/components/PostedAt';
import { Badge } from '#/components/ui/badge';
import { cn } from '#/lib/utils';
import { MarkReadButton } from './MarkReadButton';
import { threadCardClass } from './thread-card';

/**
 * A row in the Pings view: how much is new, the title, and where and when, with Mark read
 * as its only action (screens.md › Pings and Saved views). The time is the Ping's own,
 * which the view sorts by. The whole card opens the Thread, as in the feed.
 */
export function PingRow({ thread }: { thread: PingRowData }) {
  return (
    <div
      className={cn(
        threadCardClass(thread),
        'grid grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-2.25 md:grid-cols-[2.25rem_minmax(0,1fr)_auto]',
      )}
    >
      <Badge variant="ping" className="min-w-7 justify-self-center">
        {thread.pingCount}
        <span className="sr-only"> new</span>
      </Badge>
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
          {thread.resolvedAt ? <span className="sr-only">Resolved</span> : null}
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
            at={thread.pingLastAt ?? thread.latestActivityAt}
            format="short"
            className="shrink-0"
          />
        </div>
      </div>
      {/* Above the title's link. A disabled button lets clicks through, and this catches them. */}
      <div className="relative z-10 max-md:col-span-2">
        <MarkReadButton thread={thread} className="max-md:w-full" />
      </div>
    </div>
  );
}
