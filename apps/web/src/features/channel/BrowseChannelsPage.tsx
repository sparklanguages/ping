import type { BrowseChannel, BrowseList } from '@ping/shared';
import { Link, useSearch } from '@tanstack/react-router';
import { CheckIcon, ChevronLeftIcon, HashIcon } from 'lucide-react';
import { Button, buttonVariants } from '#/components/ui/button';
import {
  ButtonSkeleton,
  LoadingRegion,
  SkeletonLine,
  TableRowSkeleton,
  TableSkeleton,
} from '#/components/ViewSkeletons';
import { cn } from '#/lib/utils';
import { FormError } from '../../components/FormError';
import { useBrowseChannels, useJoinChannel } from './api';

/** What each list says about itself, and the button that swaps it for the other one. */
const LISTS: Record<
  BrowseList,
  { name: string; intro: string; empty: string; swap: { label: string; list?: BrowseList } }
> = {
  communal: {
    name: 'Communal channels',
    intro: 'Communal channels are for most Staff members. Join one to see it in your sidebar.',
    empty: 'No Communal channels yet. Press See local channels for the other Public channels.',
    swap: { label: 'See local channels', list: 'local' },
  },
  local: {
    name: 'Local channels',
    intro: 'Local channels are for one class, team or task. Join one to see it in your sidebar.',
    empty: 'No Local channels yet. Create one from the sidebar.',
    // No list in the URL is the Communal one.
    swap: { label: 'See communal channels' },
  },
};

/**
 * Browse channels (screens.md › Browse channels): the Communal channels, or the Local ones one
 * step further, each with its member count and a Join button, or "Joined". The sidebar lists
 * only Channels you're in, so this is how the rest are found. Accepting an invite lands here.
 */
export function BrowseChannelsPage() {
  const { list = 'communal' } = useSearch({ from: '/browse' });
  const { name, intro, empty, swap } = LISTS[list];
  const channels = useBrowseChannels(list);
  return (
    <>
      <section
        className="sticky top-0 z-10 border-b bg-background px-4 py-2.5 md:px-5 md:py-3"
        aria-label="Browse channels"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {/* Phone only: the sidebar is the home screen, so this page needs a way back. */}
          <Link
            className="-ml-1 inline-flex shrink-0 items-center text-sm font-semibold text-primary md:hidden"
            to="/"
          >
            <ChevronLeftIcon aria-hidden="true" className="size-4" />
            Channels
          </Link>
          <h1 className="min-w-0 truncate text-lg font-bold">Browse channels</h1>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="text-sm text-muted-foreground">{intro}</p>
          <Link
            className={cn(buttonVariants({ variant: 'outline' }))}
            to="/browse"
            search={{ list: swap.list }}
          >
            {swap.label}
          </Link>
        </div>
      </section>
      <section className="px-4 pt-3 pb-20 md:px-5">
        {channels.isPending ? (
          <LoadingRegion label="Loading Channels">
            <TableSkeleton>
              {BROWSE_ROW_WIDTHS.map(([name, detail]) => (
                <TableRowSkeleton key={name}>
                  <div className="grid min-w-0 flex-1">
                    <SkeletonLine className="text-base" width={name} />
                    <SkeletonLine className="text-small" width={detail} />
                  </div>
                  <ButtonSkeleton width="w-20" />
                </TableRowSkeleton>
              ))}
            </TableSkeleton>
          </LoadingRegion>
        ) : channels.isError ? (
          <p className="py-10 text-center text-destructive" role="alert">
            {channels.error.message}
          </p>
        ) : channels.data.length === 0 ? (
          <p className="py-10 text-center text-muted-foreground">{empty}</p>
        ) : (
          <ul className="divide-y rounded-lg border bg-background" aria-label={name}>
            {channels.data.map((channel) => (
              <BrowseRow key={channel.id} channel={channel} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** The name and member-count widths of the rows shown while the Channels load. */
const BROWSE_ROW_WIDTHS = [
  ['w-32', 'w-56'],
  ['w-24', 'w-40'],
  ['w-40', 'w-64'],
  ['w-28', 'w-20'],
  ['w-36', 'w-48'],
] as const;

function BrowseRow({ channel }: { channel: BrowseChannel }) {
  const join = useJoinChannel();
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <div className="grid min-w-0 flex-1">
        <Link
          className="inline-flex min-w-0 items-center gap-1.5 font-semibold hover:underline"
          to="/channels/$channelId"
          params={{ channelId: channel.id }}
        >
          <HashIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{channel.name}</span>
        </Link>
        <span className="truncate text-small text-muted-foreground">
          {channel.memberCount} {channel.memberCount === 1 ? 'member' : 'members'}
          {channel.description ? ` · ${channel.description}` : null}
        </span>
      </div>
      {channel.isMember ? (
        <span className="inline-flex h-8 w-20 shrink-0 items-center justify-center gap-1 text-sm font-medium text-muted-foreground max-md:h-10">
          <CheckIcon aria-hidden="true" className="size-4" />
          Joined
        </span>
      ) : (
        <Button
          variant="outline"
          className="w-20 shrink-0"
          disabled={join.isPending}
          onClick={() => join.mutate(channel.id)}
          aria-label={`Join ${channel.name}`}
        >
          {join.isPending ? 'Joining…' : 'Join'}
        </Button>
      )}
      {join.isError ? <FormError className="w-full">{join.error.message}</FormError> : null}
    </li>
  );
}
