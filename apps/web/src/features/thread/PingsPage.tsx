import { Button } from '#/components/ui/button';
import { PingRowsSkeleton } from '#/components/ViewSkeletons';
import { FormError } from '../../components/FormError';
import { usePings } from './api';
import { PingRow } from './PingRow';

/**
 * The Pings view: the Threads with a Ping for you, as slimmer rows than a Channel's feed,
 * by when each Ping last changed (screens.md › Pings and Saved views).
 */
export function PingsPage() {
  const pings = usePings();
  const rows = pings.data?.pages.flatMap((page) => page.threads) ?? [];
  return (
    <div className="min-h-0 flex-1 overflow-auto px-4 py-4 md:px-6">
      <h1 className="mb-3 text-lg font-bold">Pings</h1>
      {pings.isPending ? (
        <PingRowsSkeleton label="Loading Pings" />
      ) : !pings.data ? (
        <p className="py-10 text-center text-destructive" role="alert">
          {pings.error.message}
        </p>
      ) : rows.length === 0 ? (
        <div className="mx-auto my-12 max-w-md text-center">
          <p className="font-semibold">You’re all caught up</p>
          <p className="text-muted-foreground">New activity in your Threads shows up here.</p>
        </div>
      ) : (
        <>
          <ul className="grid gap-1.5">
            {rows.map((thread) => (
              <li key={thread.id}>
                <PingRow thread={thread} />
              </li>
            ))}
          </ul>
          {pings.hasNextPage ? (
            <div className="mt-3 flex justify-center">
              <Button
                variant="outline"
                disabled={pings.isFetchingNextPage}
                onClick={() => void pings.fetchNextPage()}
              >
                {pings.isFetchingNextPage ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          ) : null}
        </>
      )}
      {/* A failed Load more or refetch keeps the rows already loaded, with its error below. */}
      {pings.data && pings.isError && !pings.isFetchingNextPage ? (
        <FormError className="mt-3">{pings.error.message}</FormError>
      ) : null}
    </div>
  );
}
