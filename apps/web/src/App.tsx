import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { useState } from 'react';
import { ShellFrame, TopBarFrame, TopBarLogo, Wordmark } from './components/ShellFrame';
import { ScreenSkeleton, SidebarSkeleton } from './components/ShellSkeleton';
import { Sidebar, SidebarInset } from './components/ui/sidebar';
import { Skeleton } from './components/ui/skeleton';
import { Toaster } from './components/ui/toast';
import { useLiveUpdates } from './components/use-live-updates';
import {
  FORGOT_PASSWORD_PATH,
  ForgotPasswordPage,
} from './features/password-reset/ForgotPasswordPage';
import {
  RESET_PASSWORD_PATH,
  ResetPasswordPage,
} from './features/password-reset/ResetPasswordPage';
import {
  CONNECT_PATHS,
  ConnectConfirmPasswordPage,
  ConnectConsentPage,
} from './features/prototype-connect/ConnectPages';
import { AcceptInvitePage } from './features/staff/AcceptInvitePage';
import { CONFIRM_EMAIL_PATH, ConfirmEmailPage } from './features/staff/ConfirmEmailPage';
import { ACCEPT_INVITE_PATH } from './features/staff/invite-token';
import { api } from './lib/api';
import { call } from './lib/api-client';
import { authClient } from './lib/auth-client';
import { tokenFromHash } from './lib/link-token';
import { createQueryClient } from './lib/query-client';
import { restartFromSearch, restartMessage } from './lib/sign-in-error';
import { createAppRouter } from './router';
import { SignIn } from './SignIn';

const router = createAppRouter();

/**
 * Why the invite page sent the person to sign in, read once per page load: the invite
 * page's One-time password step timed out or ran out of sends (#154). The query is
 * removed, so a reload doesn't say it again. App forgets it once someone signs in.
 */
const initialRestartError = (() => {
  const restart = restartFromSearch(window.location.search);
  if (!restart) return null;
  const url = new URL(window.location.href);
  url.searchParams.delete('restart');
  window.history.replaceState(window.history.state, '', url);
  return restartMessage(restart);
})();

/**
 * The page a reset or email-change link, or the sign-in page's "Forgot password?" link,
 * opens, signed in or not. Like the invite page, they sit outside the router, which lives
 * inside the signed-in app. Their links out are plain, so leaving reloads the app.
 */
function linkPage():
  | { page: 'forgot' }
  | { page: 'reset'; token: string }
  | { page: 'confirm-email'; token: string }
  | { page: 'connect-sign-in' | 'connect-consent' | 'connect-password' }
  | null {
  // PROTOTYPE #273
  if (window.location.pathname === CONNECT_PATHS.signIn) return { page: 'connect-sign-in' };
  if (window.location.pathname === CONNECT_PATHS.consent) return { page: 'connect-consent' };
  if (window.location.pathname === CONNECT_PATHS.confirmPassword) {
    return { page: 'connect-password' };
  }
  if (window.location.pathname === FORGOT_PASSWORD_PATH) return { page: 'forgot' };
  if (window.location.pathname === RESET_PASSWORD_PATH) {
    return { page: 'reset', token: tokenFromHash(window.location.hash) };
  }
  // An email-change link works signed out too, as when opened on another device.
  if (window.location.pathname === CONFIRM_EMAIL_PATH) {
    return { page: 'confirm-email', token: tokenFromHash(window.location.hash) };
  }
  return null;
}

// The client for what anyone may ask before signing in: only whether the server answers.
const publicQueryClient = createQueryClient(() => undefined);

export function App() {
  const { data: session, isPending, refetch } = authClient.useSession();
  // Better Auth marks a signed-out session pending again on every refetch, which its client
  // runs after each sign-in step. Only the first load hides the page: a refetch keeps the
  // sign-in page, and the One-time password step's state, mounted. The first fetch and a
  // refetch look the same (both pending and refetching, with no data), so App remembers
  // whether the session has answered once.
  const [answered, setAnswered] = useState(false);
  if (!isPending && !answered) setAnswered(true);
  const loading = !answered;
  // Shown on the first sign-in page only: after signing out, the page starts clean.
  const [restartError, setRestartError] = useState(initialRestartError);
  if (session && restartError) setRestartError(null);
  // An invite link opens the set-password page, signed in or not. It sits outside the
  // router on purpose: the router lives inside the signed-in app (one per Staff member),
  // and this page comes before anyone is signed in, like SignIn. Accepting signs the new
  // Staff member in and lands them on Browse channels (screens.md › Other flows).
  const [inviteToken, setInviteToken] = useState(() =>
    window.location.pathname === ACCEPT_INVITE_PATH ? tokenFromHash(window.location.hash) : null,
  );
  const [linkedPage] = useState(linkPage);
  return (
    <QueryClientProvider client={publicQueryClient}>
      <ServerUnreachableBanner />
      {linkedPage?.page === 'forgot' ? (
        <ForgotPasswordPage />
      ) : linkedPage?.page === 'reset' ? (
        <ResetPasswordPage token={linkedPage.token} />
      ) : linkedPage?.page === 'confirm-email' ? (
        <ConfirmEmailPage token={linkedPage.token} />
      ) : linkedPage?.page === 'connect-sign-in' ? (
        <SignIn />
      ) : linkedPage?.page === 'connect-consent' ? (
        <ConnectConsentPage />
      ) : linkedPage?.page === 'connect-password' ? (
        <ConnectConfirmPasswordPage />
      ) : inviteToken !== null ? (
        <AcceptInvitePage
          token={inviteToken}
          onAccepted={() => {
            // Through the router, whose history would miss a bare replaceState.
            void router.navigate({ to: '/browse', replace: true });
            setInviteToken(null);
            void refetch();
          }}
        />
      ) : loading ? (
        <LoadingPing />
      ) : session ? (
        // Keyed by Staff member: a new person gets a new, empty cache.
        <SignedIn key={session.user.id} onUnauthenticated={() => void refetch()} />
      ) : (
        <SignIn initialError={restartError} />
      )}
    </QueryClientProvider>
  );
}

/**
 * The signed-in app, with its own QueryClient (ADR 0006) and live-update stream. A 401
 * from any call refetches the session, which then finds none, so App falls back to sign-in.
 */
function SignedIn({ onUnauthenticated }: { onUnauthenticated(): void }) {
  // Both keep the first callback, so a re-render never reopens the stream.
  const [queryClient] = useState(() => createQueryClient(onUnauthenticated));
  const [onStreamRefused] = useState(() => onUnauthenticated);
  useLiveUpdates(queryClient, onStreamRefused);
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>
  );
}

/**
 * Shown while the first session check runs: the signed-in app's navy chrome at once, with
 * skeleton rows where the Channel list and the current screen will appear, so the switch to
 * the app moves nothing (DESIGN.md › Loading states). It reads the sidebar's stored width
 * and open state and follows AppShell's phone rule (the sidebar on Home, the screen
 * elsewhere) for the same reason. The chrome is inert and hidden from screen readers, which
 * hear only "Loading Ping".
 *
 * The check has no timeout, so after 10 s a note says what to do if it never answers. The
 * delay is CSS, not a timer, and the note is hidden from screen readers, which would
 * otherwise read it at once, before it shows. Fixed to the viewport, so the
 * server-unreachable banner, drawn over it, never makes the page scroll.
 */
function LoadingPing() {
  const isHome = window.location.pathname === '/';
  return (
    <div role="status" aria-label="Loading Ping" className="pointer-events-none fixed inset-0">
      <span className="sr-only">Loading Ping</span>
      <ShellFrame aria-hidden inert>
        <TopBarFrame>
          <Skeleton className="size-7 bg-sidebar-accent max-md:hidden" />
          <TopBarLogo>
            <Wordmark />
          </TopBarLogo>
          <Skeleton className="mx-auto h-7 w-full max-w-xl rounded-lg bg-sidebar-accent max-md:hidden" />
          <Skeleton className="ml-auto size-7 bg-sidebar-accent md:hidden" />
          <Skeleton className="size-8 bg-sidebar-accent" />
        </TopBarFrame>
        <div className="flex min-h-0">
          <Sidebar className={isHome ? undefined : 'max-md:hidden'}>
            <SidebarSkeleton />
          </Sidebar>
          <SidebarInset className={isHome ? 'max-md:hidden' : undefined}>
            <ScreenSkeleton />
          </SidebarInset>
        </div>
      </ShellFrame>
      <p
        aria-hidden
        className="absolute inset-x-0 bottom-6 mx-auto w-fit rounded-lg bg-popover px-3 py-2 text-popover-foreground text-sm shadow-md fill-mode-both animate-in fade-in delay-[10000ms] duration-300"
      >
        Still loading. Check your connection, then reload.
      </p>
    </div>
  );
}

function ServerUnreachableBanner() {
  const healthz = useQuery({
    queryKey: ['healthz'],
    queryFn: () => call(() => api.healthz.$get()),
  });
  return healthz.isError ? (
    // Positioned, so it draws over the loading skeleton, which is fixed to the viewport.
    <p
      className="relative z-10 bg-destructive-surface px-4 py-3 text-center text-destructive"
      role="alert"
    >
      Can’t reach the Ping server. Check your connection, then reload.
    </p>
  ) : null;
}
