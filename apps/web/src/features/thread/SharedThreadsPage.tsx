import { SharedSlim } from '#/design-round/SharedThreadsVariants';

/** THROWAWAY (#243): the Shared Threads screen, as Patrick picked it. */
export function SharedThreadsPage() {
  return (
    <div className="shared-threads min-h-0 flex-1 overflow-auto px-4 py-4 md:px-6">
      <SharedSlim />
    </div>
  );
}
