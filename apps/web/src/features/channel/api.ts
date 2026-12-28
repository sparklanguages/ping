// The Channel feature's API: a query-key factory and hooks only. Components use these
// hooks and never call hc or read a response themselves. A mutation invalidates by key,
// so every screen showing that data refetches; live updates do the same.
import type {
  BrowseChannel,
  ChannelMembers,
  ChannelView,
  CreateChannelBody,
  DeleteChannelBody,
  MemberCandidate,
  PrivateChannel,
  UpdateChannelBody,
} from '@ping/shared';
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { call, callNoContent } from '../../lib/api-client';
import { sortByName } from './browse-directory';

const channels = api.api.channels;

/**
 * The query keys. Exported so other code can refetch "Channel X everywhere": live updates
 * invalidate by these keys.
 */
export const channelKeys = {
  all: ['channels'] as const,
  mine: () => [...channelKeys.all, 'mine'] as const,
  browse: () => [...channelKeys.all, 'browse'] as const,
  browsePublic: () => [...channelKeys.browse(), 'public'] as const,
  browseArchived: () => [...channelKeys.browse(), 'archived'] as const,
  browsePrivate: () => [...channelKeys.browse(), 'private'] as const,
  detail: (channelId: string) => [...channelKeys.all, 'detail', channelId] as const,
  /** The Channel once a company Admin asks for the whole of it (`useChannel`). */
  adminView: (channelId: string) => [...channelKeys.detail(channelId), 'admin-view'] as const,
  members: (channelId: string, asAdmin: boolean) =>
    [...channelKeys.detail(channelId), 'members', { asAdmin }] as const,
  candidates: (channelId: string) => [...channelKeys.detail(channelId), 'candidates'] as const,
};

/** The Channels the signed-in Staff member is a member of, for the sidebar. */
export function useMyChannels() {
  return useQuery({ queryKey: channelKeys.mine(), queryFn: () => call(() => channels.$get()) });
}

/**
 * One Channel. A Private channel the Staff member isn't in fails with a 404, except for a company
 * Admin, who gets it read-only. `asAdmin` asks for that Admin view when one of its Threads is
 * shared with them too, which otherwise shows only what the share gives (`useAsAdmin`).
 */
export function useChannel(channelId: string, asAdmin = false) {
  return useQuery({
    queryKey: asAdmin ? channelKeys.adminView(channelId) : channelKeys.detail(channelId),
    queryFn: () =>
      call(() => channels[':channelId'].$get({ param: { channelId }, query: viewQuery(asAdmin) })),
  });
}

const viewQuery = (asAdmin: boolean) => (asAdmin ? { view: 'admin' as const } : {});

export function useCreateChannel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateChannelBody) => call(() => channels.$post({ json: body })),
    onSuccess: (channel: ChannelView) => {
      queryClient.setQueryData(channelKeys.detail(channel.id), channel);
      return queryClient.invalidateQueries({ queryKey: channelKeys.mine() });
    },
  });
}

/**
 * Every open Public channel by name, Spark channels included, and whether the Staff member is in
 * each.
 */
export function useBrowseChannels() {
  return useQuery({
    queryKey: channelKeys.browsePublic(),
    queryFn: (): Promise<BrowseChannel[]> => call(() => channels.browse.$get({ query: {} })),
    select: sortByName,
  });
}

/** The Archived channels the Staff member can read, by name. */
export function useArchivedChannels() {
  return useQuery({
    queryKey: channelKeys.browseArchived(),
    queryFn: (): Promise<BrowseChannel[]> =>
      call(() => channels.browse.$get({ query: { list: 'archived' } })),
    select: sortByName,
  });
}

/** Every Private channel with its members, by name, for company Admins. */
export function usePrivateChannels() {
  return useQuery({
    queryKey: channelKeys.browsePrivate(),
    queryFn: (): Promise<PrivateChannel[]> => call(() => channels.private.$get()),
    select: sortByName,
  });
}

/** Joins a Public channel. It then shows in the sidebar's default Channels section. */
export function useJoinChannel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (channelId: string): Promise<ChannelView> =>
      call(() => channels[':channelId'].join.$post({ param: { channelId } })),
    onSuccess: (channel) => {
      queryClient.setQueryData(channelKeys.detail(channel.id), channel);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: channelKeys.mine() }),
        queryClient.invalidateQueries({ queryKey: channelKeys.browse() }),
      ]);
    },
  });
}

/**
 * Leaves a Channel. A Public one stays readable, so its view refetches. A Private one is
 * gone at once: `onLeft` runs first, so the screen can move off it, then its cached view
 * is dropped rather than refetched into a 404.
 */
export function useLeaveChannel({ onLeft }: { onLeft(): void }) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (channel: Pick<ChannelView, 'id' | 'visibility'>): Promise<void> => {
      await callNoContent(() =>
        channels[':channelId'].leave.$post({ param: { channelId: channel.id } }),
      );
    },
    onSuccess: (_nothing, channel) => {
      onLeft();
      const detail = channelKeys.detail(channel.id);
      if (channel.visibility === 'private') queryClient.removeQueries({ queryKey: detail });
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: channelKeys.mine() }),
        queryClient.invalidateQueries({ queryKey: channelKeys.browse() }),
        channel.visibility === 'private'
          ? undefined
          : queryClient.invalidateQueries({ queryKey: detail }),
      ]);
    },
  });
}

/** A Channel's Members tab: its members, and which member controls to show. */
export function useChannelMembers(channelId: string, asAdmin: boolean) {
  return useQuery({
    queryKey: channelKeys.members(channelId, asAdmin),
    queryFn: (): Promise<ChannelMembers> =>
      call(() =>
        channels[':channelId'].members.$get({ param: { channelId }, query: viewQuery(asAdmin) }),
      ),
  });
}

/** The add-members picker: active Staff members who aren't in the Channel. */
export function useMemberCandidates(channelId: string) {
  return useQuery({
    queryKey: channelKeys.candidates(channelId),
    queryFn: (): Promise<MemberCandidate[]> =>
      call(() => channels[':channelId']['member-candidates'].$get({ param: { channelId } })),
  });
}

/**
 * After a membership change the Channel refetches, and with it (by key prefix) its
 * members, the picker and the member count. So do the sidebar and Browse channels, where
 * a company Admin who made themself Channel admin now shows as a member.
 */
function refetchAfterMembershipChange(
  queryClient: ReturnType<typeof useQueryClient>,
  channelId: string,
) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: channelKeys.detail(channelId) }),
    queryClient.invalidateQueries({ queryKey: channelKeys.mine() }),
    queryClient.invalidateQueries({ queryKey: channelKeys.browse() }),
  ]);
}

/** Adds an active Staff member to the Channel as a plain member. */
export function useAddChannelMember(channelId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (staffId: string): Promise<void> => {
      await callNoContent(() =>
        channels[':channelId'].members.$post({ param: { channelId }, json: { staffId } }),
      );
    },
    onSuccess: () => refetchAfterMembershipChange(queryClient, channelId),
  });
}

/** Removes someone from the Channel (Channel admins only). */
export function useRemoveChannelMember(channelId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (staffId: string): Promise<void> => {
      await callNoContent(() =>
        channels[':channelId'].members[':staffId'].$delete({ param: { channelId, staffId } }),
      );
    },
    onSuccess: () => refetchAfterMembershipChange(queryClient, channelId),
  });
}

function setChannelAdmin(
  channelId: string,
  { staffId, isChannelAdmin }: { staffId: string; isChannelAdmin: boolean },
): Promise<void> {
  return callNoContent(() =>
    channels[':channelId'].members[':staffId'].$patch({
      param: { channelId, staffId },
      json: { isChannelAdmin },
    }),
  );
}

/** Appoints someone as Channel admin, or removes the role. */
export function useSetChannelAdmin(channelId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { staffId: string; isChannelAdmin: boolean }) =>
      setChannelAdmin(channelId, input),
    onSuccess: () => refetchAfterMembershipChange(queryClient, channelId),
  });
}

/**
 * A company Admin makes themself Channel admin. That changes what they can do in the Channel and
 * in every Thread of it, open ones included, so everything on screen refetches.
 */
export function useMakeMeChannelAdmin(channelId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (staffId: string) => setChannelAdmin(channelId, { staffId, isChannelAdmin: true }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}

/**
 * Changes a Channel's settings (Channel admins only, except that only a company Admin chooses
 * whether a Public channel is a Spark channel), or turns a Public channel Private.
 * The answer is the Channel as it now is. Its name shows in the sidebar and Browse
 * channels too; a new System thread reaches the feed over live updates.
 */
export function useUpdateChannel(channelId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateChannelBody): Promise<ChannelView> =>
      call(() => channels[':channelId'].$patch({ param: { channelId }, json: body })),
    onSuccess: (channel) => {
      queryClient.setQueryData(channelKeys.detail(channel.id), channel);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: channelKeys.mine() }),
        queryClient.invalidateQueries({ queryKey: channelKeys.browse() }),
      ]);
    },
  });
}

/** After archiving or unarchiving: the answer is the Channel as it now is. */
function afterArchiveChange(queryClient: ReturnType<typeof useQueryClient>, channel: ChannelView) {
  queryClient.setQueryData(channelKeys.detail(channel.id), channel);
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: channelKeys.mine() }),
    queryClient.invalidateQueries({ queryKey: channelKeys.browse() }),
  ]);
}

/**
 * Archives a Channel (Channel admins, and company Admins on a Public channel or a Private
 * one they're in). Its Threads, and archiving's System thread, refetch over live updates.
 */
export function useArchiveChannel(channelId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (): Promise<ChannelView> =>
      call(() => channels[':channelId'].archived.$put({ param: { channelId } })),
    onSuccess: (channel) => afterArchiveChange(queryClient, channel),
  });
}

/** Unarchives a Channel: the same people as archiving. */
export function useUnarchiveChannel(channelId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (): Promise<ChannelView> =>
      call(() => channels[':channelId'].archived.$delete({ param: { channelId } })),
    onSuccess: (channel) => afterArchiveChange(queryClient, channel),
  });
}

/**
 * Deletes a Channel with everything in it (company Admins, on a Public channel or a Private one
 * they're in). `onDeleted` runs first, with the cache still holding the Channel, and moves the
 * screen off it; then it's dropped, and
 * everything on screen refetches, since its Threads could show anywhere.
 */
export function useDeleteChannel(
  channelId: string,
  { onDeleted }: { onDeleted(queryClient: QueryClient): Promise<void> },
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: DeleteChannelBody): Promise<void> =>
      callNoContent(() => channels[':channelId'].$delete({ param: { channelId }, json: body })),
    onSuccess: async () => {
      await onDeleted(queryClient);
      queryClient.removeQueries({ queryKey: channelKeys.detail(channelId), type: 'inactive' });
      return queryClient.invalidateQueries();
    },
  });
}
