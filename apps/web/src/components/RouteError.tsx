// What a route that throws shows, and how the error is reported. TanStack Router wraps
// every route in an error boundary; without these options it draws an unstyled "Something
// went wrong!" and, in production, tells no one.
import { type ErrorComponentProps, useRouter } from '@tanstack/react-router';
import type { ErrorInfo } from 'react';
import { Button } from '#/components/ui/button';
import { isNavigation, type ReportError } from '#/lib/error-reporting';
import { ScreenMessage } from './NotFound';

/** The router's error options. `matchedRouteIds` reads the router's matches when it catches. */
export function routeErrorOptions(report: ReportError, matchedRouteIds: () => string[]) {
  return {
    defaultErrorComponent: RouteError,
    defaultOnCatch: (error: unknown, errorInfo: ErrorInfo) => {
      // The router rethrows notFound() before calling this; a redirect is navigation too.
      if (isNavigation(error)) return;
      const routeIds = matchedRouteIds();
      report(error, {
        componentStack: errorInfo.componentStack ?? undefined,
        routeId: routeIds.at(-1),
        routeIds,
      });
    },
  };
}

/** Ping's error screen, with a retry. */
function RouteError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <ScreenMessage
      role="alert"
      title="Something went wrong"
      note="Ping couldn’t show this page. Try again, or reload if it keeps happening."
    >
      <Button
        onClick={() => {
          reset();
          void router.invalidate();
        }}
      >
        Try again
      </Button>
    </ScreenMessage>
  );
}
