import { savedItems } from '@ping/shared';
import { Button } from '#/components/ui/button';
import { ThreadCardsSkeleton } from '#/components/ViewSkeletons';
import { FormError } from '../../components/FormError';
import { useSaved } from './api';
import { SavedThreadResponseRow } from './SavedThreadResponseRow';
import { ThreadRow } from './ThreadList';

/**
 * The Saved view: the Threads and Thread Responses you Saved to come back to, together,
 * newest saved first. A Thread is the same row a Channel's feed shows, with the Channel
 * name (screens.md › Pings and Saved views).
 */
export function SavedPage() {
  const saved = useSaved();
  const rows = saved.data?.pages.flatMap(savedItems) ?? [];
  return (
    <div className="min-h-0 flex-1 overflow-auto px-4 py-4 md:px-6">
      <h1 className="mb-3 text-lg font-bold">Saved</h1>
      {saved.isPending ? (
        <ThreadCardsSkeleton label="Loading Saved" variant="across-channels" />
      ) : !saved.data ? (
        <p className="py-10 text-center text-destructive" role="alert">
          {saved.error.message}
        </p>
      ) : rows.length === 0 ? (
        <div className="mx-auto my-12 max-w-md text-center">
          <p className="font-semibold">Nothing Saved yet</p>
          <p className="text-muted-foreground">
            Save a Thread or Thread Response to read it later, respond to it or act on it. Only you
            see this list.
          </p>
        </div>
      ) : (
        <>
          <ul className="grid gap-2">
            {rows.map((item) =>
              item.kind === 'thread' ? (
                <li key={item.thread.id}>
                  <ThreadRow
                    thread={item.thread}
                    open={false}
                    channelName={item.thread.channelName}
                  />
                </li>
              ) : (
                <li key={item.response.id}>
                  <SavedThreadResponseRow response={item.response} />
                </li>
              ),
            )}
          </ul>
          {saved.hasNextPage ? (
            <div className="mt-3 flex justify-center">
              <Button
                variant="outline"
                disabled={saved.isFetchingNextPage}
                onClick={() => void saved.fetchNextPage()}
              >
                {saved.isFetchingNextPage ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          ) : null}
        </>
      )}
      {/* A failed Load more or refetch keeps the rows already loaded, with its error below. */}
      {saved.data && saved.isError && !saved.isFetchingNextPage ? (
        <FormError className="mt-3">{saved.error.message}</FormError>
      ) : null}
    </div>
  );
}
