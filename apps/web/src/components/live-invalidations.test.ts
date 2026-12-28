import { describe, expect, it } from 'vitest';
import { liveInvalidations, liveRemovals } from './live-invalidations';

const channelId = '00000000-0000-4000-8000-0000000000c1';
const threadId = '00000000-0000-4000-8000-0000000000d1';
const threadResponseId = '00000000-0000-4000-8000-0000000000e1';
const staffId = '00000000-0000-4000-8000-0000000000a1';

describe('liveInvalidations', () => {
  it('refetches the sidebar and Browse channels for a new Channel', () => {
    expect(liveInvalidations({ kind: 'channel.created', channelId })).toEqual([
      ['channels', 'mine'],
      ['channels', 'browse'],
    ]);
  });

  it('refetches the Channel everywhere, its Threads, and Ping and Saved counts, when it changes', () => {
    // Joining, leaving and archiving change what the viewer may do on its Threads. Losing
    // access to a Private channel drops its Pings and Saved Threads.
    expect(liveInvalidations({ kind: 'channel.changed', channelId })).toEqual([
      ['channels', 'detail', channelId],
      ['channels', 'mine'],
      ['channels', 'browse'],
      ['pings'],
      ['saved'],
      ['shared-threads'],
      ['threads', 'list', channelId],
      ['threads', 'detail', channelId],
      ['threads', 'responses', channelId],
      ['threads', 'mention-candidates', channelId],
    ]);
  });

  it('refetches every Channel, Thread, Ping and Saved view when a Channel turns Private', () => {
    // Non-members lose it everywhere at once: the sidebar, Browse, its feed, Pings, Saved.
    expect(liveInvalidations({ kind: 'channel.made_private', channelId })).toEqual([
      ['channels'],
      ['threads'],
      ['pings'],
      ['saved'],
      ['shared-threads'],
    ]);
  });

  it('refetches every view that could show a Channel when it’s deleted, Sections included', () => {
    expect(liveInvalidations({ kind: 'channel.deleted', channelId })).toEqual([
      ['channels'],
      ['threads'],
      ['sections', 'mine'],
      ['pings'],
      ['saved'],
      ['shared-threads'],
    ]);
  });

  it('refetches the Channel’s Thread feed for a new Thread', () => {
    expect(liveInvalidations({ kind: 'thread.created', channelId, threadId })).toEqual([
      ['threads', 'list', channelId],
    ]);
  });

  it('refetches the feed, the Thread view and the Pings and Saved views for a changed Thread', () => {
    // The Pings and Saved views list the Thread too: a new title, or Resolved.
    expect(liveInvalidations({ kind: 'thread.changed', channelId, threadId })).toEqual([
      ['threads', 'list', channelId],
      ['threads', 'detail', channelId, threadId],
      ['pings', 'list'],
      ['saved', 'list'],
      ['shared-threads'],
    ]);
  });

  it('refetches the feed, the Thread view, Pings and Saved for a deleted Thread', () => {
    // Deleting a Thread drops its Pings and every Saved copy of it.
    expect(liveInvalidations({ kind: 'thread.deleted', channelId, threadId })).toEqual([
      ['threads', 'list', channelId],
      ['threads', 'detail', channelId, threadId],
      ['pings'],
      ['saved'],
      ['shared-threads'],
    ]);
  });

  it('refetches the Thread Responses, the Thread view and the feed for a new Thread Response', () => {
    expect(
      liveInvalidations({ kind: 'thread_response.created', channelId, threadId, threadResponseId }),
    ).toEqual([
      ['threads', 'responses', channelId, threadId],
      ['threads', 'detail', channelId, threadId],
      ['threads', 'list', channelId],
      ['shared-threads', 'list'],
    ]);
  });

  it('refetches Saved too for a changed Thread Response', () => {
    // Saved shows its text, and deleting it takes it off the list and the count.
    expect(
      liveInvalidations({ kind: 'thread_response.changed', channelId, threadId, threadResponseId }),
    ).toEqual([
      ['threads', 'responses', channelId, threadId],
      ['threads', 'detail', channelId, threadId],
      ['threads', 'list', channelId],
      ['shared-threads', 'list'],
      ['saved'],
    ]);
  });

  it('refetches the Pings view, its counts, the feed and the Thread for a Ping change', () => {
    expect(liveInvalidations({ kind: 'ping.changed', channelId, threadId })).toEqual([
      ['pings'],
      ['shared-threads', 'list'],
      ['threads', 'list', channelId],
      ['threads', 'detail', channelId, threadId],
    ]);
  });

  it('refetches the Pings view, its counts and the feed when Pings change with no one Thread', () => {
    expect(liveInvalidations({ kind: 'ping.changed', channelId })).toEqual([
      ['pings'],
      ['shared-threads', 'list'],
      ['threads', 'list', channelId],
    ]);
  });

  it('refetches every Channel, Thread, Ping and Saved Thread when the Staff member’s own memberships change', () => {
    // Leaving a Private channel drops their Saved Threads in it.
    expect(liveInvalidations({ kind: 'membership.changed', staffId })).toEqual([
      ['channels'],
      ['threads'],
      ['pings'],
      ['saved'],
      ['shared-threads'],
    ]);
  });

  it('refetches the sidebar’s Sections when the Staff member’s own change', () => {
    expect(liveInvalidations({ kind: 'section.changed', staffId })).toEqual([['sections', 'mine']]);
  });

  it('refetches Saved, Pings and Threads when their Saved list changes', () => {
    // Saving Acknowledges a Ping, and Saved shows on Thread rows and the Thread.
    expect(liveInvalidations({ kind: 'attention.changed', staffId })).toEqual([
      ['saved'],
      ['pings'],
      ['threads'],
      ['shared-threads', 'list'],
    ]);
  });

  it('refetches Shared Threads, and Threads wherever they show, when one is shared with them or no longer', () => {
    // What they may do in the Thread changes too, and in a Private channel whether they see it.
    expect(liveInvalidations({ kind: 'share.changed', staffId })).toEqual([
      ['shared-threads'],
      ['threads'],
      ['channels'],
      ['pings'],
      ['saved'],
    ]);
  });

  it('refetches everything that shows Staff members when one changes', () => {
    expect(liveInvalidations({ kind: 'staff.changed', staffId })).toEqual([
      ['staff'],
      ['channels'],
      ['threads'],
    ]);
  });
});

describe('liveRemovals', () => {
  it('drops Threads that aren’t on show when the viewer may have lost them', () => {
    expect(liveRemovals({ kind: 'membership.changed', staffId })).toEqual([['threads']]);
    expect(liveRemovals({ kind: 'share.changed', staffId })).toEqual([['threads']]);
  });

  it('drops a deleted Channel and its Threads', () => {
    expect(liveRemovals({ kind: 'channel.deleted', channelId })).toEqual([
      ['channels', 'detail', channelId],
      ['threads', 'list', channelId],
      ['threads', 'detail', channelId],
      ['threads', 'responses', channelId],
    ]);
  });

  it('drops nothing for a change that hides nothing', () => {
    expect(liveRemovals({ kind: 'thread.changed', channelId, threadId })).toEqual([]);
  });
});
