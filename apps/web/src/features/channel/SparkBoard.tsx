import type { BrowseChannel } from '@ping/shared';
import type { ReactNode } from 'react';
import { Skeleton } from '#/components/ui/skeleton';
import { LoadingRegion } from '#/components/ViewSkeletons';
import { cn } from '#/lib/utils';
import { BrowseChannelName } from './BrowseChannelName';
import { JoinChannelButton } from './JoinChannelButton';
import { SPARK_CHANNEL_CHOSEN_BY } from './spark-channel';

const COLUMNS = 'mt-3 gap-x-8 @2xl:columns-2 @5xl:columns-3';
const ROW =
  'flex break-inside-avoid flex-wrap items-center gap-x-2 gap-y-1 border-b border-chrome-foreground/15 py-[0.3125rem]';

/** The navy board the Spark channels sit on, first on Browse channels. */
function Board({ children }: { children: ReactNode }) {
  return (
    <section className="rounded-lg border border-chrome bg-chrome px-4 pt-4 pb-5 text-chrome-foreground md:px-5 dark:border-border">
      <h2 className="text-xl font-bold">Spark channels</h2>
      <p className="text-chrome-foreground/75">{SPARK_CHANNEL_CHOSEN_BY}</p>
      {children}
    </section>
  );
}

/** The Spark channels, or those that match while filtering: with no match, no board. */
export function SparkBoard({
  channels,
  filtering,
}: {
  channels: BrowseChannel[];
  filtering: boolean;
}) {
  if (channels.length > 0) {
    return (
      <Board>
        <ul className={COLUMNS} aria-label="Spark channels">
          {channels.map((channel) => (
            <li key={channel.id} className={ROW}>
              <BrowseChannelName
                channel={channel}
                className="font-semibold focus-visible:ring-sidebar-ring"
              />
              <JoinChannelButton channel={channel} tone="chrome" />
            </li>
          ))}
        </ul>
      </Board>
    );
  }
  return filtering ? null : (
    <Board>
      <p className="mt-3">No Spark channels yet. An Admin chooses them in a Channel’s settings.</p>
    </Board>
  );
}

/** The name widths of the rows shown while the Channels load. */
const NAME_WIDTHS = ['w-32', 'w-24', 'w-40', 'w-28', 'w-36', 'w-20', 'w-44', 'w-30', 'w-26'];

/** The board while its Channels load. */
export function SparkBoardSkeleton() {
  return (
    <Board>
      <LoadingRegion label="Loading Channels" className={COLUMNS}>
        {NAME_WIDTHS.map((width) => (
          <div key={width} className={cn(ROW, 'justify-between')}>
            <Skeleton className={cn('h-3 bg-sidebar-accent', width)} />
            <Skeleton className="h-7 w-18 rounded-lg bg-sidebar-accent max-md:h-10" />
          </div>
        ))}
      </LoadingRegion>
    </Board>
  );
}
