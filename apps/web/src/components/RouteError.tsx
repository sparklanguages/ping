// What a route that throws shows, and how the error is reported. TanStack Router wraps
// every route in an error boundary; without these options it draws an unstyled "Something
// went wrong!" and, in production, tells no one.
import { type AnyRouter, type ErrorComponentProps, useRouter } from '@tanstack/react-router';
import type { ErrorInfo } from 'react';
import { Button } from '#/components/ui/button';
import { isNavigation, type ReportError } from '#/lib/error-reporting';
import { ScreenMessage } from './NotFound';

type RouteOnCatch = (error: unknown, errorInfo: ErrorInfo) => void;

/**
 * Gives every route of `router` an `onCatch` that reports with its own route ID. The
 * router's `defaultOnCatch` isn't told which route's boundary caught the error, and the
 * deepest matched route is the wrong one when a parent throws with a child open. It sets
 * the routes' options in place, so calling it again for the same route tree is harmless.
 */
export function reportRouteErrors(router: AnyRouter, report: ReportError): void {
  for (const route of Object.values(router.routesById)) {
    const onCatch: RouteOnCatch = (error, errorInfo) => {
      // The router rethrows notFound() before calling this; a redirect is navigation too.
      if (isNavigation(error)) return;
      report(error, { componentStack: errorInfo.componentStack ?? undefined, routeId: route.id });
    };
    // The router passes errorInfo as well (Match.js); its route type leaves it out.
    (route.options as { onCatch?: RouteOnCatch }).onCatch = onCatch;
  }
}

/** Ping's error screen, with a retry: the router's `defaultErrorComponent`. */
export function RouteError({ reset }: ErrorComponentProps) {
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
