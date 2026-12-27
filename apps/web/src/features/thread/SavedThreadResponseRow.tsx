import type { SavedThreadResponseRow as SavedThreadResponseRowData } from '@ping/shared';
import { Link } from '@tanstack/react-router';
import { HashIcon } from 'lucide-react';
import { ThreadNumber } from '#/components/ThreadNumber';
import { cn } from '#/lib/utils';
import { Byline } from './Byline';
import { SaveThreadResponseButton } from './SaveButton';
import { ResolvedBadge } from './ThreadList';
import { threadCardClass } from './thread-card';

/**
 * A Saved Thread Response in the Saved view: who wrote it, its text, and under it the Thread
 * and Channel it's in (screens.md › Pings and Saved views). The whole card opens the Thread at
 * that Thread Response, as its link does.
 */
export function SavedThreadResponseRow({ response }: { response: SavedThreadResponseRowData }) {
  const { thread } = response;
  return (
    <div className={cn(threadCardClass({ ...thread, isSystem: false }), 'py-3')}>
      <div className="flex items-center gap-2">
        <Byline author={response.author} at={response.createdAt} format="short" />
        {thread.resolvedAt ? <ResolvedBadge /> : null}
      </div>
      <p className="mt-1.5 line-clamp-3 text-sm [overflow-wrap:anywhere]">
        <Link
          to="/channels/$channelId/threads/$threadId"
          params={{ channelId: thread.channelId, threadId: thread.id }}
          search={{ response: response.id }}
          className="outline-none after:absolute after:inset-0 after:rounded-lg"
        >
          {response.preview}
        </Link>
      </p>
      <div className="mt-1.5 flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          <span className="min-w-0 [overflow-wrap:anywhere]">
            Thread Response in <ThreadNumber number={thread.number} />
            <span className="font-semibold">{thread.title}</span>
          </span>
          {/* On a phone the Channel name takes a line of its own, as in the Pings view. */}
          <span aria-hidden="true" className="max-md:hidden">
            ·
          </span>
          <span className="flex min-w-0 items-center gap-1 font-semibold max-md:w-full">
            <HashIcon aria-hidden="true" className="size-3 shrink-0" />
            <span className="truncate">{thread.channelName}</span>
          </span>
        </div>
        <SaveThreadResponseButton
          response={{
            id: response.id,
            channelId: thread.channelId,
            threadId: thread.id,
            authorName: response.author.name,
          }}
          isSaved
          className="relative z-10 md:mr-2"
        />
      </div>
    </div>
  );
}
