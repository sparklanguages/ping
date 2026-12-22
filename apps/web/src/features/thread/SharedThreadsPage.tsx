import type { SharedThreadsView } from '@ping/shared';
import { Button } from '#/components/ui/button';
import { SharedThreadRowsSkeleton } from '#/components/ViewSkeletons';
import { FormError } from '../../components/FormError';
import { useSharedThreads } from './api';
import { ChoiceMenu, RadioChoices } from './ChoiceMenu';
import { useSharedThreadsView } from './list-view';
import { SharedThreadRow } from './SharedThreadRow';
import { SORT_LABEL, STATUS_LABEL } from './ThreadListControls';

/** The Channel filter's choice for every Channel; the others are Channel IDs. */
const ALL_CHANNELS = 'all';

/**
 * The Shared Threads screen: the Threads shared with you, in Channels you aren't in, by
 * Status and Channel (screens.md › Shared Threads).
 */
export function SharedThreadsPage() {
  const [view, setView] = useSharedThreadsView();
  const threads = useSharedThreads(view);
  const rows = threads.data?.pages.flatMap((page) => page.threads) ?? [];
  // Kept from the last view while the next one loads, so the filter's menu doesn't empty.
  const channels = threads.data?.pages[0]?.channels ?? [];
  return (
    <div className="min-h-0 flex-1 overflow-auto px-4 py-4 md:px-6">
      <h1 className="text-lg font-bold">Shared Threads</h1>
      <SharedThreadsControls view={view} channels={channels} onChange={setView} />
      {threads.isPending || threads.isPlaceholderData ? (
        <SharedThreadRowsSkeleton label="Loading Shared Threads" />
      ) : !threads.data ? (
        <p className="py-10 text-center text-destructive" role="alert">
          {threads.error?.message}
        </p>
      ) : rows.length === 0 ? (
        <div className="mx-auto my-12 max-w-md text-center">
          <p className="font-semibold">No Shared Threads</p>
          <p className="text-muted-foreground">
            {channels.length > 0
              ? 'Nothing matches these choices. Try another Status or Channel.'
              : 'When you start a Thread in a Channel you’re not in, it shows up here.'}
          </p>
        </div>
      ) : (
        <>
          <ul className="grid gap-1.5">
            {rows.map((thread) => (
              <li key={thread.id}>
                <SharedThreadRow thread={thread} sort={view.sort} />
              </li>
            ))}
          </ul>
          {threads.hasNextPage ? (
            <div className="mt-3 flex justify-center">
              <Button
                variant="outline"
                disabled={threads.isFetchingNextPage}
                onClick={() => void threads.fetchNextPage()}
              >
                {threads.isFetchingNextPage ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          ) : null}
        </>
      )}
      {/* A failed Load more or refetch keeps the rows already loaded, with its error below. */}
      {threads.data && threads.isError && !threads.isFetchingNextPage ? (
        <FormError className="mt-3">{threads.error.message}</FormError>
      ) : null}
    </div>
  );
}

function SharedThreadsControls({
  view,
  channels,
  onChange,
}: {
  view: SharedThreadsView;
  channels: { id: string; name: string }[];
  onChange(next: Partial<SharedThreadsView>): void;
}) {
  const channelLabels: Record<string, string> = { [ALL_CHANNELS]: 'All' };
  for (const { id, name } of channels) channelLabels[id] = name;
  // A remembered Channel with nothing shared in it any more counts as All, as on the server.
  const channelId =
    view.channelId && view.channelId in channelLabels ? view.channelId : ALL_CHANNELS;
  return (
    <div className="mt-2 mb-3 flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <ChoiceMenu label="Status" summary={STATUS_LABEL[view.status]}>
        <RadioChoices
          labels={STATUS_LABEL}
          value={view.status}
          onChange={(status) => onChange({ status })}
        />
      </ChoiceMenu>
      <ChoiceMenu label="Channel" summary={channelLabels[channelId] ?? 'All'}>
        <RadioChoices
          labels={channelLabels}
          value={channelId}
          onChange={(next) => onChange({ channelId: next === ALL_CHANNELS ? null : next })}
        />
      </ChoiceMenu>
      <ChoiceMenu label="Sort" summary={SORT_LABEL[view.sort]}>
        <RadioChoices
          labels={SORT_LABEL}
          value={view.sort}
          onChange={(sort) => onChange({ sort })}
        />
      </ChoiceMenu>
    </div>
  );
}
