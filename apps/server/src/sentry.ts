// Server-side Sentry (platform.md › Monitoring): EU region, no PII, request bodies and
// email addresses scrubbed. Errors, plus the server's console lines as Sentry Logs, which
// keeps them for 30 days. No tracing and no OpenTelemetry: prod runs in 256 MB.
import {
  SENTRY_DATA_COLLECTION,
  scrubSentryBreadcrumb,
  scrubSentryEvent,
  scrubSentryLog,
} from '@ping/shared';
import * as Sentry from '@sentry/node';
import type { ErrorRoute } from './app';
import type { SentrySettings } from './config';

type Integration = Extract<NonNullable<Sentry.NodeOptions['integrations']>, unknown[]>[number];

const CONSOLE_LEVELS = { log: 'info', info: 'info', warn: 'warn', error: 'error' } as const;

/**
 * Ships each console line's first argument, when it is text, as a Sentry log. Sentry's own
 * consoleLoggingIntegration ships every argument, objects included, which could carry a
 * message body; here further arguments and non-text lines stay in Fly's log stream only.
 * beforeSendLog then redacts email addresses and failed-query parameters from the text.
 */
function consoleLinesIntegration(): Integration {
  return {
    name: 'PingConsoleLines',
    setup(client) {
      let shipping = false;
      const originals = Object.keys(CONSOLE_LEVELS).map((method) => {
        const name = method as keyof typeof CONSOLE_LEVELS;
        const original = console[name];
        console[name] = (...args: unknown[]) => {
          original.apply(console, args);
          const [line] = args;
          // The SDK can write to the console while it ships a line; that write isn't shipped.
          if (typeof line !== 'string' || shipping) return;
          shipping = true;
          try {
            Sentry.logger[CONSOLE_LEVELS[name]](line);
          } catch {
            // Logging never throws into the caller: the line is already in Fly's stream.
          } finally {
            shipping = false;
          }
        };
        return [name, original] as const;
      });
      client.on('close', () => {
        for (const [name, original] of originals) console[name] = original;
      });
    },
  };
}

type SentryOptions = {
  /**
   * Ship console lines as Sentry logs. Only the server turns this on: the CLIs print
   * things meant for one terminal only, such as bootstrap-admin's invite link.
   */
  consoleLines?: boolean;
  /** Replaces Sentry's HTTP transport, for tests. */
  transport?: Sentry.NodeOptions['transport'];
};

export function initSentry(
  config: SentrySettings | undefined,
  { consoleLines = false, transport }: SentryOptions = {},
): void {
  if (!config) return;
  Sentry.init({
    ...(transport && { transport }),
    dsn: config.dsn,
    environment: config.environment,
    release: config.release,
    dataCollection: SENTRY_DATA_COLLECTION,
    enableOpenTelemetrySetup: false,
    enableRuntimeChannelInjection: false,
    // Error capture and console logs only: the default set adds HTTP, console-breadcrumb
    // and OpenTelemetry instrumentation that Ping doesn't use.
    defaultIntegrations: false,
    integrations: [
      Sentry.onUncaughtExceptionIntegration(),
      Sentry.onUnhandledRejectionIntegration(),
      Sentry.linkedErrorsIntegration(),
      Sentry.nodeContextIntegration(),
      ...(consoleLines ? [consoleLinesIntegration()] : []),
    ],
    beforeSend: (event) => scrubSentryEvent(event),
    beforeBreadcrumb: scrubSentryBreadcrumb,
    beforeSendLog: scrubSentryLog,
  });
}

/** Sends an error the app caught to Sentry, with the route but no request data. */
export function captureError(error: unknown, route: ErrorRoute): void {
  Sentry.captureException(error, { contexts: { route } });
}

/** Sends anything queued before the process exits. */
export function flushSentry(): Promise<boolean> {
  return Sentry.close(2000);
}
