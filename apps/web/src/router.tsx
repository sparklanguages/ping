// The SPA's routes: TanStack Router, code-based (ADR 0006). Navigation state lives in the
// URL. Params and search params are validated with the zod schemas in packages/shared; a
// path that fails them is not found. The server answers every non-API path with
// index.html, so a deep link loads the app and lands here.
import {
  browseRouteSearch,
  channelParams,
  searchRouteSearch,
  threadParams,
  threadRouteSearch,
} from '@ping/shared';
import {
  createRootRoute,
  createRoute,
  createRouter,
  notFound,
  Outlet,
  type RouterHistory,
  useParams,
} from '@tanstack/react-router';
import { AppShell } from './components/AppShell';
import { PageNotFound } from './components/NotFound';
import { RouteError, reportRouteErrors } from './components/RouteError';
import { AdminViewBanner } from './features/channel/AdminViewBanner';
import { useChannel } from './features/channel/api';
import { BrowseChannelsPage } from './features/channel/BrowseChannelsPage';
import { ChannelPage } from './features/channel/ChannelPage';
import { SearchPage } from './features/search/SearchPage';
import { useCurrentStaffMember } from './features/staff/api';
import { StaffMembersPage } from './features/staff/StaffMembersPage';
import { UserSettingsPage } from './features/staff/UserSettingsPage';
import { useThread } from './features/thread/api';
import { HomePage } from './features/thread/HomePage';
import { useThreadListView } from './features/thread/list-view';
import { PingsPage } from './features/thread/PingsPage';
import { SavedPage } from './features/thread/SavedPage';
import { SharedThreadsPage } from './features/thread/SharedThreadsPage';
import { StartThreadButton } from './features/thread/StartThreadDialog';
import { ThreadList } from './features/thread/ThreadList';
import { ThreadListControls } from './features/thread/ThreadListControls';
import { ThreadPanel } from './features/thread/ThreadPanel';
import { reportAppError } from './lib/error-reporting';

const rootRoute = createRootRoute({ component: AppShell, notFoundComponent: PageNotFound });

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: HomePage,
});

/** A Channel ID that fails the schema is not found. */
const channelRouteParams = {
  parse: (raw: Record<string, string>) => {
    const parsed = channelParams.safeParse(raw);
    if (!parsed.success) throw notFound();
    return parsed.data;
  },
  stringify: (params: { channelId: string }) => params,
};

// The Channel view, on its Threads tab. An open Thread is a child route, so the feed stays
// mounted (and scrolled) behind its panel.
const channelRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/channels/$channelId',
  params: channelRouteParams,
  component: ChannelRoute,
});

function ChannelRoute() {
  const { channelId } = channelRoute.useParams();
  // Keyed so each Channel reads its own kept Thread list view.
  return <ChannelThreads key={channelId} channelId={channelId} />;
}

/**
 * Whether to ask for the Admin view of a Private channel, for a company Admin who isn't in it but
 * has one of its Threads shared with them. That Thread opens through the share, with the little of
 * the Channel the share gives, and nothing is recorded. The Channel itself, or another of its
 * Threads, is the Admin view. With no share the server answers with the Admin view unasked, and
 * for everyone else this is false.
 */
function useAsAdmin(channelId: string, threadId?: string): boolean {
  const own = useChannel(channelId).data;
  const thread = useThread(channelId, threadId).data;
  if (!own?.can.viewAsAdmin || own.isAdminView) return false;
  return threadId === undefined || thread?.isAdminView === true;
}

function ChannelThreads({ channelId }: { channelId: string }) {
  const { threadId } = useParams({ strict: false });
  const [view, setView] = useThreadListView(channelId);
  // The Channel view asks for the same Channel, so this reads its query.
  const asAdmin = useAsAdmin(channelId, threadId);
  const channel = useChannel(channelId, asAdmin).data;
  return (
    <ChannelPage
      channelId={channelId}
      tab="threads"
      asAdmin={asAdmin}
      startThread={<StartThreadButton channelId={channelId} channel={channel} />}
      listControls={
        <ThreadListControls
          channelId={channelId}
          view={view}
          asAdmin={asAdmin}
          onChange={setView}
        />
      }
      panel={<Outlet />}
    >
      <ThreadList
        channelId={channelId}
        view={view}
        asAdmin={asAdmin}
        isAdminView={channel?.isAdminView ?? false}
        openThreadId={threadId}
      />
    </ChannelPage>
  );
}

// An open Thread: a panel beside the feed on a laptop, full screen on a phone. Its IDs
// must pass the schema, or it's not found.
const threadRoute = createRoute({
  getParentRoute: () => channelRoute,
  path: 'threads/$threadId',
  params: {
    parse: (raw: Record<string, string>) => {
      const parsed = threadParams.safeParse(raw);
      if (!parsed.success) throw notFound();
      return { threadId: parsed.data.threadId };
    },
    stringify: (params: { threadId: string }) => params,
  },
  // A search result opens a Thread at its matched Thread Response.
  validateSearch: (raw: Record<string, unknown>) => threadRouteSearch.parse(raw),
  component: ThreadRoute,
});

function ThreadRoute() {
  const { channelId, threadId } = threadRoute.useParams();
  const { response } = threadRoute.useSearch();
  // The Channel view has already asked for its Channel, so this reads the same query.
  const channel = useChannel(channelId, useAsAdmin(channelId, threadId)).data;
  return (
    <ThreadPanel
      key={threadId}
      channelId={channelId}
      threadId={threadId}
      scrollToResponseId={response}
      channel={channel}
      adminBanner={<AdminViewBanner channelId={channelId} />}
    />
  );
}

// The same Channel view, on its Members tab.
const channelMembersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/channels/$channelId/members',
  params: channelRouteParams,
  component: ChannelMembersRoute,
});

function ChannelMembersRoute() {
  const { channelId } = channelMembersRoute.useParams();
  const asAdmin = useAsAdmin(channelId);
  return <ChannelPage key={channelId} channelId={channelId} tab="members" asAdmin={asAdmin} />;
}

// Browse channels: the Spark channels, with the other Public ones, the Archived ones or, for
// Admins, the Private ones opened under them. The open list and the filter live in the URL, so Back closes the list, and coming back
// from a Channel returns to the same results. Accepting an invite lands here.
const browseRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/browse',
  validateSearch: (raw: Record<string, unknown>) => browseRouteSearch.parse(raw),
  component: BrowseRoute,
});

function BrowseRoute() {
  // Only to hide what Admins alone may see; the server decides who may.
  const me = useCurrentStaffMember();
  return <BrowseChannelsPage canSeePrivate={me.data?.role === 'admin'} />;
}

// The Pings view: Threads with a Ping for the Staff member, from the sidebar.
const pingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/pings',
  component: PingsPage,
});

// The Saved view: the Staff member's Saved Threads, from the sidebar.
const savedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/saved',
  component: SavedPage,
});

// The Shared Threads screen: Threads shared with the Staff member, from the sidebar.
const sharedThreadsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/shared',
  component: SharedThreadsPage,
});

// Search: Channels and Threads the Staff member can read. The text, tab and chips live in
// the URL, so Back returns to the same results.
const searchRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/search',
  validateSearch: (raw: Record<string, unknown>) => searchRouteSearch.parse(raw),
  component: SearchPage,
});

// The Admins' Staff members screen, from the avatar menu. A Member who opens it gets the
// server's refusal.
const staffRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/staff',
  component: StaffMembersPage,
});

// The User settings page: the Staff member's own display name and email, from the avatar menu.
const userSettingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: UserSettingsPage,
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  browseRoute,
  pingsRoute,
  savedRoute,
  sharedThreadsRoute,
  searchRoute,
  channelRoute.addChildren([threadRoute]),
  channelMembersRoute,
  staffRoute,
  userSettingsRoute,
]);

/**
 * The browser's router by default; tests pass a memory history. A route that throws
 * shows Ping's error screen and is reported to Sentry with its route ID.
 */
export function createAppRouter(history?: RouterHistory) {
  const router = createRouter({
    routeTree,
    trailingSlash: 'preserve',
    ...(history ? { history } : {}),
    defaultErrorComponent: RouteError,
  });
  reportRouteErrors(router, reportAppError);
  return router;
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
