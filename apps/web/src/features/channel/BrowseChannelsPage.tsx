import type { BrowseChannel, BrowseList } from '@ping/shared';
import { Link, useSearch } from '@tanstack/react-router';
import { CheckIcon, ChevronLeftIcon, HashIcon, LockIcon } from 'lucide-react';
import type { ReactNode } from 'react';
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

/** What each list says about itself, and the button that swaps the page to it. */
const LISTS: Record<BrowseList, { name: string; intro: string; empty: string; see: string }> = {
  communal: {
    name: 'Communal channels',
    intro: 'Communal channels are for most Staff members. Join one to see it in your sidebar.',
    empty: 'No Communal channels yet. Press See local channels for the other Public channels.',
    see: 'See communal channels',
  },
  local: {
    name: 'Local channels',
    intro: 'Local channels are for one class, team or task. Join one to see it in your sidebar.',
    empty: 'No Local channels yet. Create one from the sidebar.',
    see: 'See local channels',
  },
  archived: {
    name: 'Archived channels',
    intro: 'Archived channels are closed to new activity, but you can still read them.',
    empty: 'No Archived channels.',
    see: 'See archived channels',
  },
};

/** The order the buttons come in. Each list shows the buttons for the others. */
const LIST_ORDER = ['communal', 'local', 'archived'] as const satisfies readonly BrowseList[];

/**
 * Browse channels (screens.md › Browse channels): the Communal channels, or the Local or
 * Archived ones one step further, each with its member count and a Join button, or "Joined".
 * Nobody can join an Archived channel, so those have no Join. The sidebar lists only open
 * Channels you're in, so this is how the rest are found. Accepting an invite lands here.
 */
export function BrowseChannelsPage() {
  const { list = 'communal' } = useSearch({ from: '/browse' });
  const { name, intro, empty } = LISTS[list];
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
          <div className="flex flex-wrap gap-2">
            {LIST_ORDER.filter((other) => other !== list).map((other) => (
              <Link
                key={other}
                className={cn(buttonVariants({ variant: 'outline' }))}
                to="/browse"
                // No list in the URL is the Communal one.
                search={{ list: other === 'communal' ? undefined : other }}
              >
                {LISTS[other].see}
              </Link>
            ))}
          </div>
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
                  {list === 'archived' ? null : <ButtonSkeleton width="w-20" />}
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
              <BrowseRow key={channel.id} channel={channel}>
                {channel.isMember ? (
                  <Joined />
                ) : list === 'archived' ? null : (
                  <JoinButton channel={channel} />
                )}
              </BrowseRow>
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

/** A Channel's row, with what the viewer can do about it as its children. */
function BrowseRow({ channel, children }: { channel: BrowseChannel; children: ReactNode }) {
  const isPrivate = channel.visibility === 'private';
  const Icon = isPrivate ? LockIcon : HashIcon;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <div className="grid min-w-0 flex-1">
        <Link
          className="inline-flex min-w-0 items-center gap-1.5 font-semibold hover:underline"
          to="/channels/$channelId"
          params={{ channelId: channel.id }}
          aria-label={isPrivate ? `${channel.name}, Private` : undefined}
        >
          <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{channel.name}</span>
        </Link>
        <span className="truncate text-small text-muted-foreground">
          {channel.memberCount} {channel.memberCount === 1 ? 'member' : 'members'}
          {channel.description ? ` · ${channel.description}` : null}
        </span>
      </div>
      {children}
    </li>
  );
}

function Joined() {
  return (
    <span className="inline-flex h-8 w-20 shrink-0 items-center justify-center gap-1 text-sm font-medium text-muted-foreground max-md:h-10">
      <CheckIcon aria-hidden="true" className="size-4" />
      Joined
    </span>
  );
}

/** Join, with why it failed on a line of its own under the row. */
function JoinButton({ channel }: { channel: BrowseChannel }) {
  const join = useJoinChannel();
  return (
    <>
      <Button
        variant="outline"
        className="w-20 shrink-0"
        disabled={join.isPending}
        onClick={() => join.mutate(channel.id)}
        aria-label={`Join ${channel.name}`}
      >
        {join.isPending ? 'Joining…' : 'Join'}
      </Button>
      {join.isError ? <FormError className="w-full">{join.error.message}</FormError> : null}
    </>
  );
}
