// Reporting the errors React and the router catch. Sentry's global handlers only see what
// nothing caught, so a route that throws, or a render error outside any route, is sent from
// here. With no DSN (local dev, tests) Sentry isn't initialised and captureException sends
// nothing. Tests inject their own function in place of `sendToSentry`.
import * as Sentry from '@sentry/browser';
import type { RootOptions } from 'react-dom/client';

export interface ErrorDetails {
  /** The React component stack, from the error boundary. */
  componentStack?: string;
  /** The deepest matched route when the error was caught, such as `/channels/$channelId`. */
  routeId?: string;
  /** Every matched route, root first. */
  routeIds?: string[];
}

export type ReportError = (error: unknown, details: ErrorDetails) => void;

const sendToSentry: ReportError = (error, { componentStack, routeId, routeIds }) => {
  Sentry.captureException(error, {
    ...(routeId ? { tags: { route: routeId } } : {}),
    contexts: {
      ...(componentStack ? { react: { componentStack } } : {}),
      ...(routeIds ? { router: { routeIds } } : {}),
    },
  });
};

/**
 * Sends each thrown object once. A route error reaches both the router's `onCatch` (with
 * the route) and React's `onCaughtError`; whichever comes first wins.
 */
export function reportOnce(send: ReportError): ReportError {
  const sent = new WeakSet<object>();
  return (error, details) => {
    if (typeof error === 'object' && error !== null) {
      if (sent.has(error)) return;
      sent.add(error);
    }
    send(error, details);
  };
}

/** The app's reporter, shared by the router and the React root so neither sends twice. */
export const reportAppError: ReportError = reportOnce(sendToSentry);

/**
 * `createRoot`'s error options: errors outside any route. Overriding React's defaults
 * drops its console logging, so both log as well.
 */
export function rootErrorOptions(
  report: ReportError,
): Pick<RootOptions, 'onCaughtError' | 'onUncaughtError'> {
  return {
    onCaughtError: (error, { componentStack }) => {
      console.error(error);
      // React calls this before the boundary's componentDidCatch, where the router reports
      // with the route. Waiting a microtask lets that report win.
      queueMicrotask(() => report(error, componentStack ? { componentStack } : {}));
    },
    onUncaughtError: (error, { componentStack }) => {
      console.error(error);
      report(error, componentStack ? { componentStack } : {});
    },
  };
}
