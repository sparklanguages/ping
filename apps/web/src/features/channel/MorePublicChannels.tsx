import type { BrowseChannel } from '@ping/shared';
import { Link } from '@tanstack/react-router';
import { useId } from 'react';
import { buttonVariants } from '#/components/ui/button';
import { cn } from '#/lib/utils';
import { BrowseChannelName } from './BrowseChannelName';
import { groupByLetter } from './browse-directory';
import { JoinChannelButton } from './JoinChannelButton';

/**
 * The Public channels that aren't Spark channels: closed behind a link that says how many there
 * are, or opened A to Z. While filtering, the matches always show. Left out when there are none.
 */
export function MorePublicChannels({
  channels,
  open,
  filtering,
}: {
  channels: BrowseChannel[];
  open: boolean;
  filtering: boolean;
}) {
  const id = useId();
  if (channels.length === 0) return null;
  return (
    <section className="grid grid-cols-1 gap-3" aria-labelledby={id}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div>
          <h2 id={id} className="text-lg font-bold">
            More Public channels
          </h2>
          <p className="text-sm text-muted-foreground">
            For a class, trip, team or task. Anyone can create one.
          </p>
        </div>
        {filtering ? null : (
          <Link
            className={cn(buttonVariants({ variant: 'outline' }))}
            to="/browse"
            search={(prev) => ({ ...prev, list: open ? undefined : 'public' })}
            resetScroll={false}
            // Without this, the link that closes the list counts as the current page.
            activeOptions={{ explicitUndefined: true }}
            aria-expanded={open}
          >
            {open ? 'Hide them' : `See all ${channels.length}, A to Z`}
          </Link>
        )}
      </div>
      {open || filtering ? (
        <div className="gap-x-8 @2xl:columns-2 @5xl:columns-3">
          {groupByLetter(channels).map(({ letter, channels: grouped }) => (
            <div key={letter} className="break-inside-avoid pb-4">
              <h3 id={`${id}-${letter}`} className="border-b pb-1 text-sm font-bold">
                {letter}
              </h3>
              <ul aria-labelledby={`${id}-${letter}`}>
                {grouped.map((channel) => (
                  <li
                    key={channel.id}
                    className="flex flex-wrap items-center gap-x-2 gap-y-1 py-0.5"
                  >
                    <BrowseChannelName channel={channel} className="text-sm" />
                    <JoinChannelButton channel={channel} tone="panel" />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
