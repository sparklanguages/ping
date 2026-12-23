import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SHARED_THREADS_VIEW,
  listSharedThreadsQuery,
  sharedThreadsView,
} from './shared-thread';

const channelId = '00000000-0000-4000-8000-0000000000c1';
const after = '00000000-0000-4000-8000-0000000000d1';

describe('sharedThreadsView', () => {
  it('defaults to Open threads in every Channel, by Latest activity', () => {
    expect(DEFAULT_SHARED_THREADS_VIEW).toEqual({
      status: 'open',
      sort: 'latest_activity',
      channelId: null,
    });
  });

  it('keeps a Channel, and reads a garbled one as every Channel', () => {
    expect(sharedThreadsView.parse({ channelId }).channelId).toBe(channelId);
    expect(sharedThreadsView.parse({ channelId: channelId.toUpperCase() }).channelId).toBe(
      channelId,
    );
    expect(sharedThreadsView.parse({ channelId: 'teaching' }).channelId).toBeNull();
  });
});

describe('listSharedThreadsQuery', () => {
  it('fills in the defaults', () => {
    expect(listSharedThreadsQuery.parse({})).toEqual({ status: 'open', sort: 'latest_activity' });
  });

  it('takes every choice and the last Thread of the page before', () => {
    const query = { status: 'resolved', sort: 'date_started', channelId, after };
    expect(listSharedThreadsQuery.parse(query)).toEqual(query);
  });

  it('reads a Channel ID in capitals as the same Channel', () => {
    expect(listSharedThreadsQuery.parse({ channelId: channelId.toUpperCase() }).channelId).toBe(
      channelId,
    );
  });

  it('refuses a Channel that isn’t an ID', () => {
    const result = listSharedThreadsQuery.safeParse({ channelId: 'teaching' });
    expect(result.error?.issues).toMatchObject([
      { path: ['channelId'], message: 'That isn’t a Channel.' },
    ]);
  });
});
