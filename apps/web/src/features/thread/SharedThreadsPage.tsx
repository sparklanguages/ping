import { SharedCards, SharedSlim, SharedTable } from '#/design-round/SharedThreadsVariants';
import { useSharedView } from '#/design-round/shared-view';
import { ThreadRow } from './ThreadList';

/** THROWAWAY (#243): the plain Shared Threads screen the variants start from. */
export function SharedThreadsPage() {
  const { rows } = useSharedView();
  return (
    <div className="shared-threads min-h-0 flex-1 overflow-auto px-4 py-4 md:px-6">
      <SharedSlim />
    </div>
  );
}
