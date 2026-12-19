// What a route that throws shows, and how the error is reported. TanStack Router wraps
// every route in an error boundary; without these options it draws an unstyled "Something
// went wrong!" and, in production, tells no one.
import { type ErrorComponentProps, isRedirect, useRouter } from '@tanstack/react-router';
import type { ErrorInfo } from 'react';
import { Button } from '#/components/ui/button';
import type { ReportError } from '#/lib/error-reporting';

/** The router's error options. `matchedRouteIds` reads the router's matches when it catches. */
export function routeErrorOptions(report: ReportError, matchedRouteIds: () => string[]) {
  return {
    defaultErrorComponent: RouteError,
    defaultOnCatch: (error: unknown, errorInfo: ErrorInfo) => {
      // The router rethrows notFound() before calling this; a redirect is navigation too.
      if (isRedirect(error)) return;
      const routeIds = matchedRouteIds();
      report(error, {
        ...(errorInfo.componentStack ? { componentStack: errorInfo.componentStack } : {}),
        ...(routeIds.length > 0 ? { routeId: routeIds.at(-1), routeIds } : {}),
      });
    },
  };
}

/** Ping's error screen, laid out like the not-found screen, with a retry. */
function RouteError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div
      role="alert"
      className="mx-auto my-16 grid max-w-md justify-items-center gap-3 px-6 text-center"
    >
      <h1 className="text-xl font-bold">Something went wrong</h1>
      <p className="text-muted-foreground">
        Ping couldn’t show this page. Try again, or reload if it keeps happening.
      </p>
      <Button
        onClick={() => {
          reset();
          void router.invalidate();
        }}
      >
        Try again
      </Button>
    </div>
  );
}
