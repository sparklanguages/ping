# Server logs go to Sentry Logs

**Status:** accepted

Ping's server logs lived only in Fly's log stream, whose log search keeps 7 days ([#138](https://github.com/sparklanguages/ping/issues/138)). An incident nobody looks at for a week loses the info and warn lines that explain it, such as a skipped email send. Sentry already gets errors, but not those lines.

## Decision

- **Sentry Logs, in the existing `ping` project.** Logs from staging and prod carry the same `environment` and `release` as the errors. Sentry keeps logs for 30 days, and the free plan includes 5 GB a month.
- **Only the text of a console line ships.** A small integration in `apps/server/src/sentry.ts` wraps `console.log`, `info`, `warn` and `error`, and sends the first argument when it is a string. Further arguments, objects and errors stay in Fly's stream. Sentry's own `consoleLoggingIntegration` was not used, because it serialises every argument into the line, so an object that held a message body would ship.
- **Redaction before sending.** `beforeSendLog` runs `scrubSentryLog` from `packages/shared/src/sentry-scrub.ts`: the same email and failed-query redaction as Sentry events, URLs cut before their query string or fragment (Better Auth's warnings can quote a callback URL), and only the SDK's own attributes kept (`sentry.*` metadata and `user.id`, never console arguments or the user's email or name).
- **The server only, not the CLIs.** `initSentry` ships console lines only when the server asks (`consoleLines: true`). The CLIs, such as `bootstrap-admin`, print things meant for one terminal, like a live invite link, and still report errors.
- **Staging ships too.** Its volume is tiny and its logs help when a change misbehaves before promotion.

## Consequences

- No new vendor, DPA, DPIA entry, CSP origin or cost. Sentry is already EU-region and in the DPA list.
- Logs are still shipped from inside the 256 MB process, in batches, by the SDK that is already loaded. `Sentry.close` on shutdown flushes the last batch.
- The lines that ship: the start-up line, skipped and failed email sends, unhandled errors, one line per sweeper run and quota check, and one per live-update stream opened and closed ([#190](https://github.com/sparklanguages/ping/issues/190)). Nothing is logged per live-update event or heartbeat.
- A line Ping wants kept must be a string in the first argument. Interpolate values into it; never pass an object.
- The rule that logs never hold message bodies is still kept by the code first: no call site logs a body. The redaction only catches email addresses and failed-query parameters.

## Considered options

- **Better Stack Logs**, already in the DPA list for uptime: rejected. Its free plan keeps logs for 3 days, shorter than Fly's own search.
- **Fly's log search alone**: rejected. 7 days, best-effort, and no way to extend retention.
- **Fly Log Shipper to a log store**: rejected. Another Machine, which the Free plan's allowance doesn't cover, and a new vendor.
- **PostHog or Coralogix**: rejected in the issue. A new vendor means another DPA and DPIA entry.
