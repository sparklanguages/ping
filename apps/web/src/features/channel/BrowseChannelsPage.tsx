import { Link, useSearch } from '@tanstack/react-router';
import { ChevronLeftIcon } from 'lucide-react';
import { useRef } from 'react';
import { Button } from '#/components/ui/button';
import { TooltipProvider } from '#/components/ui/tooltip';
import { ArchivedChannels } from './ArchivedChannels';
import { useBrowseChannels } from './api';
import { filterChannels } from './browse-directory';
import { ChannelFilter } from './ChannelFilter';
import { useChannelFilterText } from './channel-filter-text';
import { MorePublicChannels } from './MorePublicChannels';
import { SparkBoard, SparkBoardSkeleton } from './SparkBoard';

/**
 * Browse channels (screens.md › Browse channels): the Spark channels on a navy board, then the
 * other Public channels and the Archived ones, each behind a link that opens them here. The box
 * at the top filters the Public ones. The sidebar lists only open Channels you're in, so this is
 * how the rest are found. Accepting an invite lands here.
 */
export function BrowseChannelsPage() {
  const { list } = useSearch({ from: '/browse' });
  const [text, changeText, writeTextNow] = useChannelFilterText();
  const boxRef = useRef<HTMLInputElement>(null);
  const channels = useBrowseChannels();

  const filtering = text.trim() !== '';
  const matching = filterChannels(channels.data ?? [], text);
  const noMatch = `No Channel matches “${text.trim()}”. Private channels aren’t listed here.`;
  const found =
    matching.length === 0
      ? noMatch
      : matching.length === 1
        ? '1 Channel matches.'
        : `${matching.length} Channels match.`;
  return (
    <TooltipProvider delay={200}>
      <div className="@container min-h-full">
        <section
          className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-background px-4 py-2.5 md:px-5 md:py-3"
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
          <ChannelFilter
            text={text}
            onChange={changeText}
            onBlur={writeTextNow}
            inputRef={boxRef}
          />
          {/* Always here, because screen readers often skip a status that arrives with its text. */}
          <div className="sr-only" role="status">
            {filtering && channels.isSuccess ? found : ''}
          </div>
        </section>
        <div className="grid grid-cols-1 gap-6 px-4 pt-5 pb-20 md:px-5">
          {channels.isPending ? (
            <SparkBoardSkeleton />
          ) : channels.isError ? (
            <p className="py-10 text-center text-destructive" role="alert">
              {channels.error.message}
            </p>
          ) : filtering && matching.length === 0 ? (
            <div className="grid justify-items-center gap-3 py-12 text-center">
              <p className="max-w-full wrap-anywhere text-muted-foreground">{noMatch}</p>
              <Button
                variant="outline"
                onClick={() => {
                  changeText('');
                  boxRef.current?.focus();
                }}
              >
                Clear
              </Button>
            </div>
          ) : (
            <>
              <SparkBoard
                channels={matching.filter((channel) => channel.isSparkChannel)}
                filtering={filtering}
              />
              <MorePublicChannels
                channels={matching.filter((channel) => !channel.isSparkChannel)}
                open={list === 'public'}
                filtering={filtering}
              />
            </>
          )}
          {/* After the first load, so what loads above doesn't push the link down. */}
          {filtering || channels.isPending ? null : <ArchivedChannels open={list === 'archived'} />}
        </div>
      </div>
    </TooltipProvider>
  );
}
