// The Thread feature's API: a query-key factory and hooks only. Components use these
// hooks and never call hc or read a response themselves.
import type {
  AttachmentView,
  EditThreadBody,
  MentionCandidateList,
  PingPage,
  PingSummary,
  ReactionList,
  ResolveThreadBody,
  SavedPage,
  SavedSummary,
  SharedThreadPage,
  SharedThreadSummary,
  SharedThreadsView,
  StartThreadBody,
  ThreadListView,
  ThreadPage,
  ThreadResponseBody,
  ThreadResponseList,
  ThreadResponseView,
  ThreadView,
} from '@ping/shared';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from '../../lib/api';
import { ApiError, call, callNoContent, sendFormWithProgress } from '../../lib/api-client';
import { uploadRetry } from '../../lib/query-client';

const threads = api.api.channels[':channelId'].threads;
const pings = api.api.pings;
const saved = api.api.saved;
const sharedThreads = api.api['shared-threads'];
const responses = threads[':threadId'].responses;
const mentionCandidates = api.api.channels[':channelId']['mention-candidates'];
const attachments = api.api.attachments;

/**
 * The query keys. Exported so live updates can refetch a Channel's Threads.
 */
export const threadKeys = {
  all: ['threads'] as const,
  /** Every view of a Channel's Thread list: invalidating this refetches them all. */
  list: (channelId: string) => [...threadKeys.all, 'list', channelId] as const,
  listView: (channelId: string, view: ThreadListView, asAdmin: boolean) =>
    [...threadKeys.list(channelId), view, { asAdmin }] as const,
  detail: (channelId: string, threadId: string) =>
    [...threadKeys.all, 'detail', channelId, threadId] as const,
  /** Every open Thread view in a Channel: invalidating this refetches them all. */
  detailsIn: (channelId: string) => [...threadKeys.all, 'detail', channelId] as const,
  responses: (channelId: string, threadId: string) =>
    [...threadKeys.all, 'responses', channelId, threadId] as const,
  /** Every Thread's Thread Responses in a Channel. */
  responsesIn: (channelId: string) => [...threadKeys.all, 'responses', channelId] as const,
  /** Who the @ picker offers in a Channel. */
  mentionCandidates: (channelId: string) =>
    [...threadKeys.all, 'mention-candidates', channelId] as const,
};

/**
 * Adds a file while writing in the Channel, with upload progress: it's pending until the
 * Thread or Thread Response is saved with its ID. It goes through XMLHttpRequest, because
 * fetch can't report upload progress; it's a mutation, so a 401 still returns to sign-in.
 */
export function useAddAttachment(channelId: string) {
  const mutation = useMutation({
    mutationFn: ({
      file,
      onProgress,
    }: {
      file: File;
      onProgress: (fraction: number) => void;
    }): Promise<AttachmentView> => {
      const form = new FormData();
      form.set('file', file);
      return sendFormWithProgress(
        `/api/channels/${encodeURIComponent(channelId)}/attachments`,
        form,
        onProgress,
      );
    },
    ...uploadRetry,
  });
  return (file: File, onProgress: (fraction: number) => void) =>
    mutation.mutateAsync({ file, onProgress });
}

/**
 * Who can be Mentioned in a Channel's Threads: the @ picker's list. It changes only as
 * people join, leave or are Deactivated, so a minute's staleness is fine.
 */
export function useMentionCandidates(channelId: string) {
  return useQuery({
    queryKey: threadKeys.mentionCandidates(channelId),
    queryFn: (): Promise<MentionCandidateList> =>
      call(() => mentionCandidates.$get({ param: { channelId } })),
    staleTime: 60_000,
    select: (list) => list.candidates,
  });
}

/**
 * The query keys for Pings. Everything that Acknowledges or Pings invalidates `all`, so the
 * Pings view, its badge and the sidebar counts refetch together. Live updates do too.
 */
export const pingKeys = {
  all: ['pings'] as const,
  list: () => [...pingKeys.all, 'list'] as const,
  summary: () => [...pingKeys.all, 'summary'] as const,
};

/**
 * The query keys for the Saved view and its count. Saving, removing and deleting a Thread or
 * Thread Response invalidate `all`; live updates do too.
 */
export const savedKeys = {
  all: ['saved'] as const,
  list: () => [...savedKeys.all, 'list'] as const,
  summary: () => [...savedKeys.all, 'summary'] as const,
};

/**
 * The query keys for the Shared Threads screen and its count. What changes who a Thread is
 * shared with, or whether it's Resolved, invalidates `all`; live updates do too.
 */
export const sharedThreadKeys = {
  all: ['shared-threads'] as const,
  /** Every view of the list: invalidating this refetches them all. */
  list: () => [...sharedThreadKeys.all, 'list'] as const,
  listView: (view: SharedThreadsView) => [...sharedThreadKeys.list(), view] as const,
  summary: () => [...sharedThreadKeys.all, 'summary'] as const,
};

/** How many Open Threads are shared with the Staff member: the count in the sidebar. */
export function useSharedThreadSummary() {
  return useQuery({
    queryKey: sharedThreadKeys.summary(),
    queryFn: (): Promise<SharedThreadSummary> => call(() => sharedThreads.summary.$get()),
  });
}

/**
 * One view of the Threads shared with the Staff member, 50 at a time. The last view stays as
 * placeholder data while the next one loads.
 */
export function useSharedThreads(view: SharedThreadsView) {
  const { status, sort, channelId } = view;
  return useInfiniteQuery({
    queryKey: sharedThreadKeys.listView(view),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }): Promise<SharedThreadPage> =>
      call(() =>
        sharedThreads.$get({
          query: {
            status,
            sort,
            ...(channelId ? { channelId } : {}),
            ...(pageParam ? { after: pageParam } : {}),
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

/**
 * Refetches what shows who a Thread is shared with, or what the viewer may do in it once that
 * includes, or stops including, them.
 */
function useRefreshShares(channelId: string, threadId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: sharedThreadKeys.all }),
      queryClient.invalidateQueries({ queryKey: threadKeys.detail(channelId, threadId) }),
      queryClient.invalidateQueries({ queryKey: threadKeys.responses(channelId, threadId) }),
      queryClient.invalidateQueries({ queryKey: threadKeys.list(channelId) }),
    ]);
}

/** Adds the viewer to the Thread, without joining its Channel. */
export function useAddMe(channelId: string, threadId: string) {
  return useMutation({
    mutationFn: (): Promise<void> =>
      callNoContent(() => threads[':threadId'].share.$put({ param: { channelId, threadId } })),
    onSuccess: useRefreshShares(channelId, threadId),
  });
}

/** Adds someone else to the Thread. `onAdded` runs before the refetch that shows them in it. */
export function useAddToThread(
  channelId: string,
  threadId: string,
  { onAdded }: { onAdded(): void },
) {
  const refresh = useRefreshShares(channelId, threadId);
  return useMutation({
    mutationFn: (staffId: string): Promise<void> =>
      callNoContent(() =>
        threads[':threadId'].share[':staffId'].$put({ param: { channelId, threadId, staffId } }),
      ),
    onSuccess: () => {
      onAdded();
      return refresh();
    },
  });
}

/**
 * Stops the Thread being shared with someone, the viewer included. `onRemoved` runs before
 * the refetch that takes their row away. `hidesFrom` is the viewer in a Private channel, who
 * can't read the Thread once they remove themself: what's cached of it is dropped rather than
 * refetched into a 404, and their Pings and Saved list refetch without it.
 */
export function useUnshare(
  channelId: string,
  threadId: string,
  { hidesFrom, onRemoved }: { hidesFrom: string | null; onRemoved(staffId: string): void },
) {
  const queryClient = useQueryClient();
  const refresh = useRefreshShares(channelId, threadId);
  return useMutation({
    mutationFn: (staffId: string): Promise<void> =>
      callNoContent(() =>
        threads[':threadId'].share[':staffId'].$delete({
          param: { channelId, threadId, staffId },
        }),
      ),
    onSuccess: (_data, staffId) => {
      onRemoved(staffId);
      if (staffId !== hidesFrom) return refresh();
      queryClient.removeQueries({ queryKey: threadKeys.detail(channelId, threadId) });
      queryClient.removeQueries({ queryKey: threadKeys.responses(channelId, threadId) });
      // The Channel's list is still on screen here, and may 404 from now on.
      const channelList = { queryKey: threadKeys.list(channelId), refetchType: 'none' } as const;
      void queryClient.invalidateQueries(channelList);
      return Promise.all(
        [sharedThreadKeys.all, pingKeys.all, savedKeys.all].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
  });
}

/** How many Threads and Thread Responses are Saved: the Saved count on the home screen. */
export function useSavedSummary() {
  return useQuery({
    queryKey: savedKeys.summary(),
    queryFn: (): Promise<SavedSummary> => call(() => saved.summary.$get()),
  });
}

/** The Saved view: the Staff member's Saved list, newest saved first, 50 at a time. */
export function useSaved() {
  return useInfiniteQuery({
    queryKey: savedKeys.list(),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }): Promise<SavedPage> =>
      call(() => saved.$get({ query: pageParam ? { after: pageParam } : {} })),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/**
 * Saves a Thread, or one of its Thread Responses when `threadResponseId` names one, or removes
 * it from Saved. Saving either Acknowledges the Thread's Ping. Refetches what shows it: the
 * Saved view, the Thread, its Thread Responses, its row, and the Pings.
 */
export function useSave() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      channelId,
      threadId,
      threadResponseId,
      save,
    }: {
      channelId: string;
      threadId: string;
      threadResponseId?: string;
      save: boolean;
    }): Promise<void> => {
      if (threadResponseId) {
        const route = responses[':threadResponseId'].saved;
        const param = { channelId, threadId, threadResponseId };
        return callNoContent(() => (save ? route.$put({ param }) : route.$delete({ param })));
      }
      const route = threads[':threadId'].saved;
      const param = { channelId, threadId };
      return callNoContent(() => (save ? route.$put({ param }) : route.$delete({ param })));
    },
    onSuccess: (_data, { channelId, threadId }) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: savedKeys.all }),
        queryClient.invalidateQueries({ queryKey: pingKeys.all }),
        queryClient.invalidateQueries({ queryKey: sharedThreadKeys.list() }),
        queryClient.invalidateQueries({ queryKey: threadKeys.list(channelId) }),
        queryClient.invalidateQueries({ queryKey: threadKeys.detail(channelId, threadId) }),
        queryClient.invalidateQueries({ queryKey: threadKeys.responses(channelId, threadId) }),
      ]),
  });
}

/** The Pings view: Threads with a Ping, by when it last changed, 50 at a time. */
export function usePings() {
  return useInfiniteQuery({
    queryKey: pingKeys.list(),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }): Promise<PingPage> =>
      call(() => pings.$get({ query: pageParam ? { after: pageParam } : {} })),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** How many Threads have a Ping: the badge, and each Channel's count. */
export function usePingSummary() {
  return useQuery({
    queryKey: pingKeys.summary(),
    queryFn: (): Promise<PingSummary> => call(() => pings.summary.$get()),
  });
}

/** Marks a Thread read, which Acknowledges its Ping. */
export function useMarkRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ channelId, threadId }: { channelId: string; threadId: string }): Promise<void> =>
      callNoContent(() => threads[':threadId'].ping.$delete({ param: { channelId, threadId } })),
    onSuccess: (_data, { channelId, threadId }) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: pingKeys.all }),
        queryClient.invalidateQueries({ queryKey: sharedThreadKeys.list() }),
        queryClient.invalidateQueries({ queryKey: threadKeys.list(channelId) }),
        queryClient.invalidateQueries({ queryKey: threadKeys.detail(channelId, threadId) }),
      ]),
  });
}

/**
 * One view of a Channel's Thread list, as the Thread list controls choose, 50 at a time
 * with Load more. `asAdmin` asks for a company Admin's view of the whole Private channel, when one
 * of its Threads is shared with them too.
 */
export function useThreads(channelId: string, view: ThreadListView, asAdmin: boolean) {
  return useInfiniteQuery({
    queryKey: threadKeys.listView(channelId, view, asAdmin),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }): Promise<ThreadPage> =>
      call(() =>
        threads.$get({
          param: { channelId },
          query: {
            ...view,
            ...(pageParam ? { after: pageParam } : {}),
            ...(asAdmin ? { view: 'admin' } : {}),
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/**
 * One Thread. A missing one, or one in a hidden Channel, fails with a 404. With no Thread open it
 * asks for nothing.
 */
export function useThread(channelId: string, threadId: string | undefined) {
  return useQuery({
    queryKey: threadKeys.detail(channelId, threadId ?? ''),
    queryFn: (): Promise<ThreadView> =>
      call(() => threads[':threadId'].$get({ param: { channelId, threadId: threadId ?? '' } })),
    enabled: threadId !== undefined,
  });
}

/** All of a Thread's Thread Responses, oldest first, placeholders included. */
export function useThreadResponses(channelId: string, threadId: string) {
  return useQuery({
    queryKey: threadKeys.responses(channelId, threadId),
    queryFn: (): Promise<ThreadResponseList> =>
      call(() => responses.$get({ param: { channelId, threadId } })),
  });
}

/** Starts a Thread. It then heads its Channel's list, and opens without a refetch. */
export function useStartThread(channelId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: StartThreadBody): Promise<ThreadView> =>
      call(() => threads.$post({ param: { channelId }, json: body })),
    onSuccess: (thread) => {
      queryClient.setQueryData(threadKeys.detail(channelId, thread.id), thread);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: threadKeys.list(channelId) }),
        // It's shared with someone who starts it without being a member.
        queryClient.invalidateQueries({ queryKey: sharedThreadKeys.all }),
      ]);
    },
  });
}

/** Edits a Thread's title and description. Its row shows the new title. */
export function useEditThread(channelId: string, threadId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: EditThreadBody): Promise<ThreadView> =>
      call(() => threads[':threadId'].$patch({ param: { channelId, threadId }, json: body })),
    onSuccess: (thread) => {
      queryClient.setQueryData(threadKeys.detail(channelId, threadId), thread);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: threadKeys.list(channelId) }),
        queryClient.invalidateQueries({ queryKey: sharedThreadKeys.list() }),
      ]);
    },
  });
}

/**
 * After resolving or reopening: the Thread shows in, or leaves, its Channel's views of Open
 * and Resolved threads, and the Thread Response saying so joins its Thread Responses.
 */
function useOnResolvedChange(channelId: string, threadId: string) {
  const queryClient = useQueryClient();
  return (thread: ThreadView) => {
    queryClient.setQueryData(threadKeys.detail(channelId, threadId), thread);
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: threadKeys.list(channelId) }),
      queryClient.invalidateQueries({ queryKey: threadKeys.responses(channelId, threadId) }),
      // Shared Threads counts the Open ones.
      queryClient.invalidateQueries({ queryKey: sharedThreadKeys.all }),
      // Either one Acknowledges the actor's own Ping, so the counts change with the Pings view.
      queryClient.invalidateQueries({ queryKey: pingKeys.all }),
      // The Saved view shows Resolved threads too, marked.
      queryClient.invalidateQueries({ queryKey: savedKeys.list() }),
    ]);
  };
}

/** Resolves a Thread, with an optional reason the Thread Response it posts carries. */
export function useResolveThread(channelId: string, threadId: string) {
  return useMutation({
    mutationFn: (body: ResolveThreadBody): Promise<ThreadView> =>
      call(() =>
        threads[':threadId'].resolved.$put({ param: { channelId, threadId }, json: body }),
      ),
    onSuccess: useOnResolvedChange(channelId, threadId),
  });
}

/** Reopens a Resolved Thread. */
export function useReopenThread(channelId: string, threadId: string) {
  return useMutation({
    mutationFn: (): Promise<ThreadView> =>
      call(() => threads[':threadId'].resolved.$delete({ param: { channelId, threadId } })),
    onSuccess: useOnResolvedChange(channelId, threadId),
  });
}

/** Deletes a Thread and its Thread Responses. `onDeleted` moves off it first. */
export function useDeleteThread(
  channelId: string,
  threadId: string,
  { onDeleted }: { onDeleted(): void },
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (): Promise<void> =>
      callNoContent(() => threads[':threadId'].$delete({ param: { channelId, threadId } })),
    onSuccess: () => {
      onDeleted();
      queryClient.removeQueries({ queryKey: threadKeys.detail(channelId, threadId) });
      queryClient.removeQueries({ queryKey: threadKeys.responses(channelId, threadId) });
      void queryClient.invalidateQueries({ queryKey: pingKeys.all });
      void queryClient.invalidateQueries({ queryKey: savedKeys.all });
      void queryClient.invalidateQueries({ queryKey: sharedThreadKeys.all });
      return queryClient.invalidateQueries({ queryKey: threadKeys.list(channelId) });
    },
  });
}

/**
 * Refetches what a Thread Response change touches: the Thread's Thread Responses, its row
 * (count and Latest activity), and the Saved view, which shows a Saved one's text.
 */
function useRefreshResponses(channelId: string, threadId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: threadKeys.responses(channelId, threadId) }),
      queryClient.invalidateQueries({ queryKey: threadKeys.list(channelId) }),
      queryClient.invalidateQueries({ queryKey: threadKeys.detail(channelId, threadId) }),
      queryClient.invalidateQueries({ queryKey: pingKeys.all }),
      queryClient.invalidateQueries({ queryKey: savedKeys.all }),
      queryClient.invalidateQueries({ queryKey: sharedThreadKeys.list() }),
    ]);
}

/**
 * Sends a Thread Response. `onLocked` is called when it's refused because someone resolved
 * the Thread first, with when they did, once the Thread shows as Resolved.
 */
export function useSendThreadResponse(
  channelId: string,
  threadId: string,
  { onLocked }: { onLocked(resolvedAt: string): void },
) {
  const queryClient = useQueryClient();
  const refresh = useRefreshResponses(channelId, threadId);
  return useMutation({
    mutationFn: (body: ThreadResponseBody): Promise<ThreadResponseView> =>
      call(() => responses.$post({ param: { channelId, threadId }, json: body })),
    onSuccess: refresh,
    onError: async (error) => {
      if (!(error instanceof ApiError) || error.status !== 403) return;
      const queryKey = threadKeys.detail(channelId, threadId);
      await queryClient.invalidateQueries({ queryKey });
      const now = queryClient.getQueryData<ThreadView>(queryKey);
      if (now?.canRespondOnceReopened && now.resolvedAt) onLocked(now.resolvedAt);
    },
  });
}

/** Edits a Thread Response's body. */
export function useEditThreadResponse(
  channelId: string,
  threadId: string,
  threadResponseId: string,
) {
  const refresh = useRefreshResponses(channelId, threadId);
  return useMutation({
    mutationFn: (body: ThreadResponseBody): Promise<ThreadResponseView> =>
      call(() =>
        responses[':threadResponseId'].$patch({
          param: { channelId, threadId, threadResponseId },
          json: body,
        }),
      ),
    onSuccess: refresh,
  });
}

/** Deletes a Thread Response, leaving its placeholder. */
export function useDeleteThreadResponse(
  channelId: string,
  threadId: string,
  threadResponseId: string,
) {
  const refresh = useRefreshResponses(channelId, threadId);
  return useMutation({
    mutationFn: (): Promise<void> =>
      callNoContent(() =>
        responses[':threadResponseId'].$delete({
          param: { channelId, threadId, threadResponseId },
        }),
      ),
    onSuccess: refresh,
  });
}

/**
 * Removes an Attachment from the Thread or one of its Thread Responses, leaving its
 * placeholder. Refetches what shows it: the Thread, its Thread Responses and its row.
 */
export function useRemoveAttachment(channelId: string, threadId: string) {
  const refresh = useRefreshResponses(channelId, threadId);
  return useMutation({
    mutationFn: (attachmentId: string): Promise<void> =>
      callNoContent(() => attachments[':attachmentId'].$delete({ param: { attachmentId } })),
    onSuccess: refresh,
  });
}

/** What a reaction is on: the Thread itself, or one of its Thread Responses. */
export type ReactionTarget = { threadResponseId?: string };

/**
 * Adds or takes back the viewer's reaction to a Thread, or to a Thread Response when
 * `target` names one. Refetches what shows reactions: the Thread, its Thread Responses and
 * its row in the list.
 */
export function useReact(channelId: string, threadId: string, target: ReactionTarget = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ emoji, add }: { emoji: string; add: boolean }): Promise<ReactionList> => {
      const { threadResponseId } = target;
      if (threadResponseId) {
        const param = { channelId, threadId, threadResponseId, emoji };
        const route = responses[':threadResponseId'].reactions[':emoji'];
        return call(() => (add ? route.$put({ param }) : route.$delete({ param })));
      }
      const param = { channelId, threadId, emoji };
      const route = threads[':threadId'].reactions[':emoji'];
      return call(() => (add ? route.$put({ param }) : route.$delete({ param })));
    },
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: threadKeys.detail(channelId, threadId) }),
        queryClient.invalidateQueries({ queryKey: threadKeys.responses(channelId, threadId) }),
        queryClient.invalidateQueries({ queryKey: threadKeys.list(channelId) }),
        queryClient.invalidateQueries({ queryKey: pingKeys.all }),
        queryClient.invalidateQueries({ queryKey: sharedThreadKeys.list() }),
      ]),
  });
}
