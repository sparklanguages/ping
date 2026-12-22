import { useSharedView } from '#/design-round/shared-view';
import { ThreadRow } from './ThreadList';

/** THROWAWAY (#243): the plain Shared Threads screen the variants start from. */
export function SharedThreadsPage() {
  const { rows } = useSharedView();
  return (
    <div className="shared-threads min-h-0 flex-1 overflow-auto px-4 py-4 md:px-6">
      <h1 className="mb-3 text-lg font-bold">Shared Threads</h1>
      <ul className="grid gap-2">
        {rows.map((thread) => (
          <li key={thread.id}>
            <ThreadRow thread={thread} open={false} channelName={thread.channelName} />
          </li>
        ))}
      </ul>
    </div>
  );
}
