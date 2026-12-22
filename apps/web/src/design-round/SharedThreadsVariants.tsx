// THROWAWAY (#243), surface 2: the Shared Threads screen.
import { threadResponseCount } from '@ping/shared';
import { Link } from '@tanstack/react-router';
import { CircleCheckIcon, HashIcon } from 'lucide-react';
import { PostedAt } from '#/components/PostedAt';
import { Badge } from '#/components/ui/badge';
import { ThreadRow } from '#/features/thread/ThreadList';
import { threadCardClass } from '#/features/thread/thread-card';
import { cn } from '#/lib/utils';
import type { SharedRow } from './fake-data';
import {
  Choice,
  SharedEmpty,
  type SharedView,
  SORT,
  type Sort,
  STATUS,
  type Status,
  useSharedView,
} from './shared-view';

function Controls({ view }: { view: SharedView }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <Choice<Status>
        label="Status"
        labels={STATUS}
        value={view.status}
        onChange={view.setStatus}
      />
      <Choice
        label="Channel"
        labels={view.channels}
        value={view.channelId}
        onChange={view.setChannelId}
      />
      <Choice<Sort> label="Sort" labels={SORT} value={view.sort} onChange={view.setSort} />
    </div>
  );
}

function RowLink({ thread, className }: { thread: SharedRow; className?: string }) {
  return (
    <Link
      to="/channels/$channelId/threads/$threadId"
      params={{ channelId: thread.channelId, threadId: thread.id }}
      title={thread.title}
      className={cn('outline-none after:absolute after:inset-0 after:rounded-lg', className)}
    >
      {thread.title}
    </Link>
  );
}

/** 1: the Saved view's cards, with the controls on the title's line. */
export function SharedCards() {
  const view = useSharedView();
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="text-lg font-bold">Shared Threads</h1>
        <Controls view={view} />
      </div>
      {view.rows.length === 0 ? <SharedEmpty view={view} /> : null}
      <ul className="grid gap-2">
        {view.rows.map((thread) => (
          <li key={thread.id}>
            <ThreadRow thread={thread} open={false} channelName={thread.channelName} />
          </li>
        ))}
      </ul>
    </>
  );
}

/** 2: the Pings view's slim rows, for scanning a long list. */
export function SharedSlim() {
  const view = useSharedView();
  return (
    <>
      <h1 className="text-lg font-bold">Shared Threads</h1>
      <div className="mt-2 mb-3">
        <Controls view={view} />
      </div>
      {view.rows.length === 0 ? <SharedEmpty view={view} /> : null}
      <ul className="grid gap-1.5">
        {view.rows.map((thread) => (
          <li
            key={thread.id}
            className={cn(
              threadCardClass(thread),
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
                  <RowLink thread={thread} />
                </h2>
                {thread.mentionsYou ? <Badge variant="mention">@You</Badge> : null}
              </div>
              <div className="mt-0.5 flex min-w-0 items-center gap-x-1.5 text-xs text-muted-foreground max-md:flex-wrap">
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
                  at={view.sort === 'date_started' ? thread.createdAt : thread.latestActivityAt}
                  format="short"
                  className="shrink-0"
                />
              </div>
            </div>
            <RowState thread={thread} />
          </li>
        ))}
      </ul>
    </>
  );
}

function RowState({ thread }: { thread: SharedRow }) {
  if (thread.pingCount > 0) {
    return (
      <Badge variant="ping" className="min-w-7">
        {thread.pingCount} new
      </Badge>
    );
  }
  return thread.resolvedAt ? (
    <Badge variant="tag">
      <CircleCheckIcon aria-hidden="true" />
      Resolved
    </Badge>
  ) : null;
}

/** 3: a header bar with Status as tabs, and one ruled list with the Channel in its own column. */
export function SharedTable() {
  const view = useSharedView();
  return (
    <>
      <div className="sticky top-0 z-10 -mx-4 -mt-4 border-b bg-background px-4 pt-3 md:-mx-6 md:px-6">
        <h1 className="text-lg font-bold">Shared Threads</h1>
        <div className="mt-1.5 flex flex-wrap items-end justify-between gap-x-4">
          <div role="tablist" aria-label="Status" className="flex gap-4">
            {(Object.keys(STATUS) as Status[]).map((status) => (
              <button
                key={status}
                type="button"
                role="tab"
                aria-selected={view.status === status}
                onClick={() => view.setStatus(status)}
                className="cursor-pointer rounded-t-sm border-b-2 border-transparent pt-1 pb-1.5 text-small font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30 aria-selected:border-primary aria-selected:text-foreground max-md:py-2.5"
              >
                {STATUS[status]}
              </button>
            ))}
          </div>
          <div className="-mr-3 flex flex-wrap items-center pb-1 max-md:-ml-3">
            <Choice
              quiet
              label="Channel"
              labels={view.channels}
              value={view.channelId}
              onChange={view.setChannelId}
            />
            <Choice<Sort>
              quiet
              label="Sort"
              labels={SORT}
              value={view.sort}
              onChange={view.setSort}
            />
          </div>
        </div>
      </div>
      {view.rows.length === 0 ? (
        <SharedEmpty view={view} />
      ) : (
        <ul className="mt-4 divide-y overflow-hidden rounded-lg bg-card">
          {view.rows.map((thread) => (
            <li
              key={thread.id}
              className="relative isolate grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-0.5 px-4 py-3 transition-colors focus-within:ring-3 focus-within:ring-ring/50 focus-within:ring-inset hover:bg-muted/60 md:grid-cols-[10rem_minmax(0,1fr)_7rem]"
            >
              <span
                title={thread.channelName}
                className="truncate text-small font-medium text-muted-foreground max-md:col-span-2 max-md:text-xs"
              >
                <span aria-hidden="true"># </span>
                {thread.channelName}
              </span>
              <div className="min-w-0">
                <h2
                  className={cn(
                    '[overflow-wrap:anywhere] max-md:line-clamp-2 md:truncate',
                    thread.resolvedAt ? 'font-medium text-muted-foreground' : 'font-semibold',
                  )}
                >
                  <RowLink thread={thread} />
                </h2>
                <p className="truncate text-sm text-muted-foreground">
                  {thread.author?.name}: {thread.preview}
                </p>
              </div>
              <div className="grid justify-items-end gap-1 text-xs text-muted-foreground">
                <PostedAt
                  at={view.sort === 'date_started' ? thread.createdAt : thread.latestActivityAt}
                  format="short"
                />
                <RowState thread={thread} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
