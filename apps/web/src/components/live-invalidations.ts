// What a live update refetches. An event names what changed, never its content, so open
// screens refetch it through the ordinary API: each event invalidates the query keys of
// every screen that shows it, and only screens on show refetch.
import type { LiveEvent } from '@ping/shared';
import type { QueryKey } from '@tanstack/react-query';
import { channelKeys } from '../features/channel/api';
import { sectionKeys } from '../features/section/api';
import { staffKeys } from '../features/staff/api';
import { pingKeys, savedKeys, sharedThreadKeys, threadKeys } from '../features/thread/api';

export function liveInvalidations(event: LiveEvent): QueryKey[] {
  switch (event.kind) {
    case 'channel.created':
      return [channelKeys.mine(), channelKeys.browse()];
    case 'channel.changed':
      // Includes losing access, which drops the Channel's Pings and Saved items. Joining,
      // leaving and archiving change what the viewer may do on its Threads (react, respond,
      // edit), and which of them count as Shared Threads.
      return [
        channelKeys.detail(event.channelId),
        channelKeys.mine(),
        channelKeys.browse(),
        pingKeys.all,
        savedKeys.all,
        sharedThreadKeys.all,
        threadKeys.list(event.channelId),
        threadKeys.detailsIn(event.channelId),
        threadKeys.responsesIn(event.channelId),
        // Who is a member decides who can be added to a Thread instead.
        threadKeys.mentionCandidates(event.channelId),
      ];
    case 'membership.changed':
      // Left or removed: the Channel may now be hidden, wherever it shows. Leaving a Private
      // channel drops what they Saved in it.
      return [channelKeys.all, threadKeys.all, pingKeys.all, savedKeys.all, sharedThreadKeys.all];
    case 'channel.made_private':
      // Non-members lose it everywhere at once: the sidebar, Browse, its feed, Pings, Saved,
      // Shared Threads.
      return [channelKeys.all, threadKeys.all, pingKeys.all, savedKeys.all, sharedThreadKeys.all];
    case 'channel.deleted':
      // Everything in it is gone, and so is its place in the viewer's Sections.
      return [
        channelKeys.all,
        threadKeys.all,
        sectionKeys.mine(),
        pingKeys.all,
        savedKeys.all,
        sharedThreadKeys.all,
      ];
    case 'thread.created':
      return [threadKeys.list(event.channelId)];
    case 'thread.changed':
      // The Pings, Saved and Shared Threads views list the Thread too: a new title, or
      // Resolved, which Shared Threads doesn't count.
      return [
        threadKeys.list(event.channelId),
        threadKeys.detail(event.channelId, event.threadId),
        pingKeys.list(),
        savedKeys.list(),
        sharedThreadKeys.all,
      ];
    case 'thread.deleted':
      // Deleting a Thread drops its Pings, every Saved copy of it and who it's shared with.
      return [
        threadKeys.list(event.channelId),
        threadKeys.detail(event.channelId, event.threadId),
        pingKeys.all,
        savedKeys.all,
        sharedThreadKeys.all,
      ];
    case 'thread_response.created':
    case 'thread_response.changed':
      return [
        threadKeys.responses(event.channelId, event.threadId),
        threadKeys.detail(event.channelId, event.threadId),
        threadKeys.list(event.channelId),
        sharedThreadKeys.list(),
        // Saved shows a Thread Response's text, and a deleted one leaves it.
        ...(event.kind === 'thread_response.changed' ? [savedKeys.all] : []),
      ];
    case 'ping.changed':
      return [
        pingKeys.all,
        sharedThreadKeys.list(),
        threadKeys.list(event.channelId),
        ...(event.threadId ? [threadKeys.detail(event.channelId, event.threadId)] : []),
      ];
    case 'section.changed':
      return [sectionKeys.mine()];
    case 'attention.changed':
      // Saving Acknowledges a Ping, and Saved shows on Thread rows, the Thread and its Thread
      // Responses.
      return [savedKeys.all, pingKeys.all, threadKeys.all, sharedThreadKeys.list()];
    case 'share.changed':
      // A Thread shared with them, or no longer: what they may do in it changes wherever it
      // shows. In a Private channel, whether they can read the Thread, and see the Channel, does
      // too, and losing it drops their Ping and Saved row.
      return [sharedThreadKeys.all, threadKeys.all, channelKeys.all, pingKeys.all, savedKeys.all];
    case 'staff.changed':
      // Names and roles show in the Staff members list, member lists and bylines.
      return [staffKeys.all, channelKeys.all, threadKeys.all];
  }
}

/**
 * What an event drops from the cache where it isn't on show. After losing a Channel or a
 * Thread, a Shared Thread may still open the Channel, and invalidating alone would show the
 * Threads cached before it until the refetch arrives. A deleted Channel goes with its Threads.
 */
export function liveRemovals(event: LiveEvent): QueryKey[] {
  if (event.kind === 'channel.deleted') {
    return [
      channelKeys.detail(event.channelId),
      threadKeys.list(event.channelId),
      threadKeys.detailsIn(event.channelId),
      threadKeys.responsesIn(event.channelId),
    ];
  }
  return event.kind === 'membership.changed' || event.kind === 'share.changed'
    ? [threadKeys.all]
    : [];
}
