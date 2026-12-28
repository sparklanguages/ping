// Leaving a Channel that was just deleted (product.md › Deleting a Channel): both the Admin
// who deleted it and everyone else who has it open are sent to Browse channels and told, instead
// of being left on "Channel not found".
import type { ChannelView } from '@ping/shared';
import type { QueryClient } from '@tanstack/react-query';
import type { RegisteredRouter } from '@tanstack/react-router';
import { toast } from '#/components/ui/toast';
import { channelKeys } from './api';

/**
 * Leaves the Channel's screens, a Thread of it included, when one is open. Call it before
 * dropping the Channel from the cache: the note names the Channel from there. The Admin who
 * deleted it hears it twice, from the answer and from live updates, so the note has one ID.
 */
export async function leaveDeletedChannel(
  router: RegisteredRouter,
  queryClient: QueryClient,
  channelId: string,
): Promise<void> {
  const path = `/channels/${channelId}`;
  const { pathname } = router.state.location;
  if (pathname !== path && !pathname.startsWith(`${path}/`)) return;
  const known =
    queryClient.getQueryData<ChannelView>(channelKeys.detail(channelId)) ??
    queryClient.getQueryData<ChannelView>(channelKeys.adminView(channelId));
  toast.add({
    id: `channel-deleted-${channelId}`,
    title: `${known?.name ?? 'This Channel'} was deleted`,
    type: 'success',
  });
  await router.navigate({ to: '/browse', replace: true });
}
