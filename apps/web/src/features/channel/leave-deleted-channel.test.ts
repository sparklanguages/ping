import { QueryClient } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from '#/components/ui/toast';
import { createAppRouter } from '../../router';
import { channelKeys } from './api';
import { leaveDeletedChannel } from './leave-deleted-channel';

const channelId = '00000000-0000-4000-8000-0000000000c1';
const otherId = '00000000-0000-4000-8000-0000000000c2';
const threadId = '00000000-0000-4000-8000-0000000000d1';

/**
 * Opens `path`, hears that the Channel was deleted, and says where that sends the tab, if
 * anywhere. The navigation is a spy: in Node the router acts as a server and never navigates
 * (e2e/delete-channel.spec.ts covers the real one).
 */
async function hearDeletedAt(path: string, cachedAs?: readonly unknown[]) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ['/', path] }));
  await router.load();
  const navigate = vi.spyOn(router, 'navigate').mockResolvedValue();
  const queryClient = new QueryClient();
  if (cachedAs) queryClient.setQueryData(cachedAs, { name: 'Front desk' });
  await leaveDeletedChannel(router, queryClient, channelId);
  return navigate.mock.calls[0]?.[0].to;
}

describe('leaveDeletedChannel', () => {
  const add = vi.spyOn(toast, 'add');
  beforeEach(() => {
    add.mockReset();
  });

  it.each([
    ['its Thread list', `/channels/${channelId}`],
    ['its Members tab', `/channels/${channelId}/members`],
    ['one of its Threads', `/channels/${channelId}/threads/${threadId}`],
  ])('leaves %s for Browse channels, saying which Channel went', async (_where, path) => {
    expect(await hearDeletedAt(path, channelKeys.detail(channelId))).toBe('/browse');
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ title: 'Front desk was deleted' }));
  });

  it('names a Private channel an Admin is only viewing', async () => {
    await hearDeletedAt(`/channels/${channelId}`, channelKeys.adminView(channelId));
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ title: 'Front desk was deleted' }));
  });

  it('still leaves when the Channel hadn’t loaded', async () => {
    expect(await hearDeletedAt(`/channels/${channelId}`)).toBe('/browse');
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'This Channel was deleted' }),
    );
  });

  it.each([`/channels/${otherId}`, '/pings'])('stays on %s, and says nothing', async (path) => {
    expect(await hearDeletedAt(path, channelKeys.detail(channelId))).toBeUndefined();
    expect(add).not.toHaveBeenCalled();
  });
});
