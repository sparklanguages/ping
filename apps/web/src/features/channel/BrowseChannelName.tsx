import type { BrowseChannel } from '@ping/shared';
import { Link } from '@tanstack/react-router';
import { useId } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip';
import { cn } from '#/lib/utils';

/**
 * A Channel's name, as a link to it, with what the Channel is for in a tooltip. A phone or a
 * touch tablet has no hover, so there the description is a line under the name instead.
 * Everywhere else that line stays for screen readers, which don't hear the tooltip.
 */
export function BrowseChannelName({
  channel,
  className,
}: {
  channel: BrowseChannel;
  className?: string;
}) {
  const descriptionId = useId();
  const hasDescription = channel.description !== '';
  const link = (
    <Link
      className={cn(
        'block w-fit max-w-full truncate rounded-sm underline-offset-2 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/30',
        className,
      )}
      to="/channels/$channelId"
      params={{ channelId: channel.id }}
      aria-describedby={hasDescription ? descriptionId : undefined}
    >
      {channel.name}
    </Link>
  );
  return (
    // Positioned, so the screen-reader line is placed from here and can't stretch the page.
    <div className="relative min-w-0 flex-1">
      {hasDescription ? (
        <>
          <Tooltip>
            <TooltipTrigger render={link} />
            {/* The arrow, its last child, is drawn for the dark tooltip. */}
            <TooltipContent
              side="bottom"
              align="start"
              className="pointer-events-none rounded-lg border bg-popover text-small wrap-anywhere text-popover-foreground shadow-lg max-md:hidden pointer-coarse:hidden [&>:last-child]:hidden"
            >
              {channel.description}
            </TooltipContent>
          </Tooltip>
          <span
            id={descriptionId}
            className="block truncate text-small opacity-75 md:not-pointer-coarse:sr-only"
          >
            {channel.description}
          </span>
        </>
      ) : (
        link
      )}
    </div>
  );
}
