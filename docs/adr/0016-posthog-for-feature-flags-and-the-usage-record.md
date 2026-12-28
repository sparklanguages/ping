# PostHog runs feature flags and the Connected apps usage record

**Status:** accepted, not built yet

Patrick wants to ship a feature to prod switched off, let Doug preview it, and then switch it on. The first use is [Connected apps](../spec/connected-apps.md), which needs a switch for each AI app and each Staff member ([#271](https://github.com/sparklanguages/ping/issues/271)). It also needs a record of what AI apps search for, so that search can be improved ([#276](https://github.com/sparklanguages/ping/issues/276)).

## Decision

- **PostHog, on its EU Cloud,** does both jobs, so Ping adds one vendor and not two.
- **One function in Ping answers on, off or unknown,** and is the only code that asks PostHog about a flag. "Off" means `getFlag()` returned exactly `false`. Flags that didn't load, and deleted flags, are unknown: the feature is hidden, and an AI app is told to try again soon. A flag only decides whether something works right now. It never deletes anything.
- **The server decides, from a copy in memory** that it refreshes every 30 seconds. The browser gets its flags from Ping's own API, so the content security policy doesn't change.
- **PostHog never gets a name or email.** `strictLocalEvaluation: true` and `sendFeatureFlagEvent: false` stop the package sending Staff member IDs. PostHog holds only the IDs typed into a flag's rules.
- **The usage record is an allowlist.** `@posthog/mcp` runs with its default capture off, and a filter drops every field Ping didn't choose. Events name no Staff member and are kept for the shortest period PostHog offers, 1 month, which in practice is 31 to 64 days.
- **PostHog's own AI features stay off,** because they send data to other AI vendors.
- **Errors and server logs stay in Sentry.**

## Consequences

- A new vendor needs a data processing agreement and a place in the record of processing **before any real Staff member ID goes in**, and a place in the DPIA before real Threads do. The company is American, and its agreement also allows processing in the US.
- This revisits [ADR 0012](0012-server-logs-in-sentry-logs.md), which turned PostHog down for server logs because a new vendor means more paperwork. That still holds for logs. Here Sentry has no feature flags to offer, so the paperwork is worth it.
- PostHog's change log costs $250 a month, so there is no record of flag changes. Ping doesn't keep its own: noticing each change would need a table and a background check, and only Patrick can make one.
- After a deploy, flags are unknown until the first load. Flagged features are hidden for that moment.
- Going over the free allowance empties the flags. That hides every flagged feature until they load again.
- Expected cost is $0. A card has to be on file, for separate staging and prod projects and for the 1-month retention.
- Leaving is cheap for flags: change one function and type the rules in again.

**Not checked yet:** whether a rule accepts an ID PostHog has never seen, and how much memory both packages use on staging. If the first fails, ConfigCat takes over the flags.

## Considered options

- **ConfigCat:** the best on flags alone, and the fallback. Its free plan stops at 10 flags and the next is $110 a month, over Ping's €50 cap.
- **LaunchDarkly:** rejected. Its EU version takes only new Enterprise customers and trials.
- **Unleash:** rejected. $75 a month for one seat.
- **Flags in Ping's own database, switched with a command:** rejected. Switching off would be immediate and need no vendor, but Patrick wants one tool for previewing and releasing future features.
- **Sentry's MCP monitoring for the usage record:** rejected. It would delete after 30 days, but it can't say why a call was made, it needs tracing in a 256 MB server, and nobody has confirmed that its dashboards work on the free plan.
- **A table in Ping's own database for the usage record:** rejected, because a vendor already does the job, with dashboards.

Sources: [#283](https://github.com/sparklanguages/ping/issues/283), with its [findings](https://github.com/sparklanguages/ping/blob/research/feature-flag-tools/docs/research/feature-flag-tools.md), and [#286](https://github.com/sparklanguages/ping/issues/286).
