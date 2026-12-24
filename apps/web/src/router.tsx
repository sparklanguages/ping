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
import { useChannel } from './features/channel/api';
import { BrowseChannelsPage } from './features/channel/BrowseChannelsPage';
import { ChannelPage } from './features/channel/ChannelPage';
import { SearchPage } from './features/search/SearchPage';
import { StaffMembersPage } from './features/staff/StaffMembersPage';
import { UserSettingsPage } from './features/staff/UserSettingsPage';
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

function ChannelThreads({ channelId }: { channelId: string }) {
  const { threadId } = useParams({ strict: false });
  const [view, setView] = useThreadListView(channelId);
  // The Channel view asks for the same Channel, so this reads its query.
  const channel = useChannel(channelId).data;
  return (
    <ChannelPage
      channelId={channelId}
      tab="threads"
      startThread={<StartThreadButton channelId={channelId} channel={channel} />}
      listControls={<ThreadListControls channelId={channelId} view={view} onChange={setView} />}
      panel={<Outlet />}
    >
      <ThreadList channelId={channelId} view={view} openThreadId={threadId} />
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
  const channel = useChannel(channelId).data;
  return (
    <ThreadPanel
      key={threadId}
      channelId={channelId}
      threadId={threadId}
      scrollToResponseId={response}
      channel={channel}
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
  return <ChannelPage key={channelId} channelId={channelId} tab="members" />;
}

// Browse channels: the Spark channels, with the other Public or the Archived ones opened under
// them. The open list and the filter live in the URL, so Back closes the list, and coming back
// from a Channel returns to the same results. Accepting an invite lands here.
const browseRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/browse',
  validateSearch: (raw: Record<string, unknown>) => browseRouteSearch.parse(raw),
  component: BrowseChannelsPage,
});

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
