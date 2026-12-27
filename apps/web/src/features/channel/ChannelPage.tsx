import type { ChannelView } from '@ping/shared';
import { Link } from '@tanstack/react-router';
import { ArchiveIcon, ChevronLeftIcon, LockIcon, SettingsIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import {
  ButtonSkeleton,
  LoadingRegion,
  SkeletonLine,
  THREAD_CARD_WIDTHS,
  ThreadCardSkeleton,
} from '#/components/ViewSkeletons';
import { cn } from '#/lib/utils';
import { FormError } from '../../components/FormError';
import { NotFound } from '../../components/NotFound';
import { ApiError } from '../../lib/api-client';
import { AdminViewBanner } from './AdminViewBanner';
import { useChannel, useJoinChannel } from './api';
import { ChannelSettingsDialog } from './ChannelSettingsDialog';
import { MembersSkeleton, MembersTab } from './MembersTab';

type ChannelTab = 'threads' | 'members';

/**
 * The Channel view: its Channel bar above the Thread feed or the Members tab, with an
 * open Thread's panel beside them. The Thread pieces come from the router, because one
 * feature never imports another: `startThread` is the + New Thread control, `listControls`
 * the Thread list controls beside the tabs, `children` the feed, and `panel` the open
 * Thread. `asAdmin` asks for a company Admin's view of the whole Private channel (`useChannel`).
 */
export function ChannelPage({
  channelId,
  tab,
  asAdmin,
  startThread,
  listControls,
  children,
  panel,
}: {
  channelId: string;
  tab: ChannelTab;
  asAdmin: boolean;
  startThread?: ReactNode;
  listControls?: ReactNode;
  children?: ReactNode;
  panel?: ReactNode;
}) {
  const channel = useChannel(channelId, asAdmin);
  if (channel.isPending) {
    return (
      <ChannelFrame banner={null} panel={panel}>
        <ChannelSkeleton tab={tab} />
      </ChannelFrame>
    );
  }
  if (channel.isError) {
    return channel.error instanceof ApiError && channel.error.status === 404 ? (
      <ChannelNotFound />
    ) : (
      <p className="px-6 py-10 text-center text-destructive" role="alert">
        {channel.error.message}
      </p>
    );
  }
  return (
    <ChannelFrame
      banner={channel.data.isAdminView ? <AdminViewBanner channelId={channelId} /> : null}
      panel={panel}
    >
      <ChannelBar
        channel={channel.data}
        tab={tab}
        startThread={startThread}
        listControls={listControls}
      />
      {tab === 'members' ? (
        <MembersTab channel={channel.data} asAdmin={asAdmin} />
      ) : (
        <section className="px-4 pt-3 pb-20 md:px-5" aria-label="Threads">
          {children}
        </section>
      )}
    </ChannelFrame>
  );
}

/**
 * The Channel beside its open Thread's panel, under a banner across both. One frame for loading
 * and loaded, so the panel stays mounted as the Channel arrives.
 */
function ChannelFrame({
  banner,
  panel,
  children,
}: {
  banner: ReactNode;
  panel: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      {banner}
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-auto">{children}</div>
        {panel}
      </div>
    </div>
  );
}

/**
 * The Channel bar and the open tab's rows, drawn while the Channel loads. The feed's rows
 * match ThreadList's own skeleton, so nothing moves when the Channel arrives and the feed
 * starts loading.
 */
function ChannelSkeleton({ tab }: { tab: ChannelTab }) {
  return (
    <LoadingRegion label="Loading Channel">
      <div className="border-b px-4 pt-2.5 md:px-5 md:pt-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <div className="md:hidden">
            <SkeletonLine className="text-sm" width="w-20" />
          </div>
          <SkeletonLine className="text-lg" width="w-40" />
          <div className="ml-auto">
            <SkeletonLine className="text-small" width="w-20" />
          </div>
          {/* + New Thread shows on the Threads tab only. */}
          {tab === 'threads' ? <ButtonSkeleton width="w-32" /> : null}
          <ButtonSkeleton width="w-24 max-md:w-10" />
        </div>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-x-4">
          <div className="flex gap-4 pb-2">
            <SkeletonLine className="text-small" width="w-14" />
            <SkeletonLine className="text-small" width="w-16" />
          </div>
          {tab === 'threads' ? (
            // The Thread list controls: Status, Pings and Sort.
            <div className="ml-auto flex flex-wrap gap-x-2 gap-y-1.5 py-2">
              <ButtonSkeleton size="sm" width="w-32" />
              <ButtonSkeleton size="sm" width="w-24" />
              <ButtonSkeleton size="sm" width="w-64" />
            </div>
          ) : null}
        </div>
      </div>
      <div className="px-4 pt-3 pb-20 md:px-5">
        {tab === 'members' ? (
          <MembersSkeleton />
        ) : (
          <div className="grid gap-2">
            {THREAD_CARD_WIDTHS.map((widths) => (
              <ThreadCardSkeleton key={widths.title} widths={widths} />
            ))}
          </div>
        )}
      </div>
    </LoadingRegion>
  );
}

const TAB_CLASS =
  'border-b-2 border-transparent pb-1.5 text-small font-semibold text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground';

function ChannelBar({
  channel,
  tab,
  startThread,
  listControls,
}: {
  channel: ChannelView;
  tab: ChannelTab;
  startThread: ReactNode;
  listControls: ReactNode;
}) {
  const isPrivate = channel.visibility === 'private';
  // Someone here through a Shared Thread, who takes part in it and in nothing else, or a company
  // Admin only reading.
  const isOutside = isPrivate && !channel.isMember;
  // The Channel name and the Settings button open the one dialog.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const openSettings = () => setSettingsOpen(true);
  return (
    <section
      className="sticky top-0 z-10 border-b bg-background px-4 pt-2.5 md:px-5 md:pt-3"
      aria-label="Channel"
    >
      {/* Wraps when an open Thread's panel leaves the bar narrow. */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
        {/* Phone only: the sidebar is the home screen, so the Channel view needs a way back. */}
        <Link
          className="-ml-1 inline-flex shrink-0 items-center text-sm font-semibold text-primary md:hidden"
          to="/"
        >
          <ChevronLeftIcon aria-hidden="true" className="size-4" />
          Channels
        </Link>
        {/* The name stays the page's heading and opens Channel settings, a shortcut for the
            Settings button. A plain button, not Button, so it keeps the heading's type at
            rest; block and truncate on it keep the ellipsis, and the focus ring is inset
            so the truncation doesn't clip it. */}
        <h1 className="min-w-0 text-lg font-bold">
          <button
            type="button"
            className="block max-w-full cursor-pointer truncate rounded-md text-left outline-none hover:underline focus-visible:underline focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:ring-inset"
            aria-label={`${channel.name}, Channel settings`}
            title="Channel settings"
            onClick={openSettings}
          >
            {channel.name}
          </button>
        </h1>
        {isPrivate ? (
          <Badge variant="tag">
            <LockIcon aria-hidden="true" />
            Private
          </Badge>
        ) : null}
        {channel.isArchived ? (
          <Badge variant="tag">
            <ArchiveIcon aria-hidden="true" />
            Archived
          </Badge>
        ) : null}
        <span className="ml-auto shrink-0 text-small text-muted-foreground">
          {channel.memberCount} {channel.memberCount === 1 ? 'member' : 'members'}
        </span>
        <ChannelActions
          channel={channel}
          startThread={isOutside || channel.isArchived ? null : startThread}
          onOpenSettings={openSettings}
        />
      </div>
      {settingsOpen ? (
        <ChannelSettingsDialog channel={channel} onClose={() => setSettingsOpen(false)} />
      ) : null}
      {channel.isArchived ? (
        <p className="mt-0.5 text-sm text-muted-foreground">
          Archived: you can read it, but nobody can start Threads, respond or react until it’s
          unarchived.
        </p>
      ) : null}
      {/* The router marks the current tab with aria-current="page". Threads matches its
          open Threads' paths too, but only exactly on the Members tab, whose path it
          would also match. The Thread list controls sit at the far right, and wrap under
          the tabs when the bar is narrow. */}
      <div className="mt-2 flex flex-wrap items-end justify-between gap-x-4">
        <nav className="flex gap-4" aria-label="Channel tabs">
          <Link
            to="/channels/$channelId"
            params={{ channelId: channel.id }}
            activeOptions={{ exact: tab === 'members' }}
            className={TAB_CLASS}
          >
            Threads
          </Link>
          <Link
            to="/channels/$channelId/members"
            params={{ channelId: channel.id }}
            activeOptions={{ exact: true }}
            className={TAB_CLASS}
          >
            Members
          </Link>
        </nav>
        {tab === 'threads' && listControls ? (
          <div className="ml-auto min-w-0">{listControls}</div>
        ) : null}
      </div>
    </section>
  );
}

/**
 * The Channel bar's buttons: + New Thread, which needs no joining; Join, in a Public channel
 * you're reading but aren't in, after which the Channel shows in your sidebar; and Settings,
 * for everyone who can read the Channel (Archive, Unarchive and Leave live inside).
 *
 * Members and non-members share one element tree, so an open New Thread dialog, with what's
 * written and attached in it, survives its writer being added to the Channel or removed.
 */
function ChannelActions({
  channel,
  startThread,
  onOpenSettings,
}: {
  channel: ChannelView;
  startThread: ReactNode;
  onOpenSettings(): void;
}) {
  const join = useJoinChannel();
  const canJoin = !channel.isArchived && !channel.isMember && channel.visibility === 'public';
  return (
    <>
      {/* With Join, the buttons take a row of their own on a phone, which + New Thread fills.
          The Members tab has none, so nothing grows. */}
      <div
        className={cn(
          canJoin ? 'flex shrink-0 items-center gap-2 max-md:w-full' : 'contents',
          canJoin && startThread && 'max-md:[&>:first-child]:flex-1',
        )}
      >
        {startThread}
        {canJoin ? (
          <Button
            variant="outline"
            disabled={join.isPending}
            onClick={() => join.mutate(channel.id)}
          >
            {join.isPending ? 'Joining…' : 'Join'}
          </Button>
        ) : null}
        <SettingsAction onOpen={onOpenSettings} />
      </div>
      {canJoin && join.isError ? (
        <FormError className="basis-full">{join.error.message}</FormError>
      ) : null}
    </>
  );
}

/**
 * Opens Channel settings, for everyone who can read the Channel: read-only unless they may
 * change them. The Channel bar owns the dialog, which the Channel name opens too.
 */
function SettingsAction({ onOpen }: { onOpen(): void }) {
  return (
    // On a phone the bar is tight, so only the icon shows; the name stays for screen readers.
    <Button
      variant="outline"
      className="shrink-0 max-md:[&>span]:sr-only"
      title="Channel settings"
      onClick={onOpen}
    >
      <SettingsIcon aria-hidden="true" />
      <span>Settings</span>
    </Button>
  );
}

/** A missing Channel and a Private one the Staff member isn't in look the same. */
function ChannelNotFound() {
  return (
    <NotFound
      title="Channel not found"
      note="Check the link. If it’s a Private channel, ask one of its Channel admins to add you."
    />
  );
}
