# Which feature flag tool should Ping use?

Research for [#283](https://github.com/sparklanguages/ping/issues/283), part of [#263](https://github.com/sparklanguages/ping/issues/263). Checked on 2026-12-24 against vendor pages and SDK source code. No vendor account was opened, so nothing about a dashboard was tried. Prices and limits change often, so check them again before signing up.

SDK behaviour marked **tested** was run on a laptop against a fake local vendor server, with the SDK versions named here: `posthog-node` 6.13.5, `@configcat/sdk` 1.1.0, `@launchdarkly/node-server-sdk` 9.18.1 (in polling mode, not its default streaming) and `unleash-client` 6.12.2.

## Decision

**Patrick chose PostHog on 2026-12-24.** The comparison below looked at feature flags alone, and put ConfigCat first. Three things outweighed that:

- **PostHog also has MCP analytics**, which could take over the usage record for Connected apps. Its TypeScript package reached 1.0 on 2026-11-06 [[npm](https://registry.npmjs.org/@posthog/mcp)] and is listed as supported. [[Installation](https://posthog.com/docs/mcp-analytics/installation.md)] Whether to use it is a separate decision, because PostHog keeps data for 1 year on the free plan and 2 years with a card [[Pricing](https://posthog.com/pricing.md)], not the 30 days Ping agreed.
- **No flag limit was found**, against ConfigCat's 10.
- **EU hosting and the DPA are confirmed on the free plan.** For ConfigCat, neither is.

PostHog's change log costs from $250 a month, so Ping records a flag change in `audit_event` when it notices one. Only Patrick can change flags, so who did it is known.

## Short answer, on feature flags alone

**ConfigCat's free plan came first, and PostHog second.**

- **ConfigCat is the only one of the four that covers the [first use](https://github.com/sparklanguages/ping/issues/271) without an upgrade.** Its free plan has separate prod and staging environments and a signed webhook that says who changed which flag. It also has an EU-only setting. ConfigCat says free has the same features as paid, and no page limits that setting, but this wasn't confirmed in a dashboard. Its SDK sends no user data and gives different error codes for "flags not loaded" and "flag unknown".
- **Its weak point is 10 flags.** Connected apps needs about four (a main flag and one for each AI app), which leaves about six for features in progress. The next plan is $110 a month, over the [€50 cap for all of Ping](../spec/platform.md#cost).
- **PostHog is also free, with no flag limit found.** But its change log and its webhook for flag changes start at $250 a month, staging and prod share one project unless a card is added, and two SDK defaults send Staff member IDs.
- **LaunchDarkly misses the EU requirement at a small price.** Its EU version takes only new Enterprise customers and trials.
- **Unleash fits technically, but costs $75 a month for one seat.** That is also over the cap.
- **All four can tell "off" from "not loaded"**, but only if Ping asks the right way. The simple yes/no call returns `false` for both. See [the rule for ending connections](#the-rule-for-ending-connections).
- **The browser should get its flags from Ping's own API**, whichever tool is chosen.

**Before real Staff member IDs go in**, do both of these:

1. Get ConfigCat's data processing agreement (DPA) signed. ConfigCat says it signs them, but doesn't say whether that includes the free plan.
2. Switch on EU Only, in the dashboard and in the SDK. IDs in targeting rules are part of the files that ConfigCat's delivery servers hold, and those servers are worldwide by default.

**What would change the answer:** needing more than about six other flags at once, or the free plan turning out not to include a DPA or EU Only. Any of these points to PostHog.

## Comparison

"Suitable plan" is the cheapest one that could work for Ping.

| | ConfigCat | PostHog | LaunchDarkly | Unleash (cloud) |
| - | - | - | - | - |
| Suitable plan | Free | Free, or pay-as-you-go with a card | Enterprise, for the EU | Pay-as-you-go |
| Price for Ping | $0 | $0 within the free allowance | Custom quote. The US version is $0 | $75 a month for one seat |
| EU hosting | Yes, with the EU Only setting. **Free plan not confirmed** | Yes, Frankfurt | Yes, Frankfurt, **Enterprise only** | Yes, Frankfurt |
| DPA | Offered. **Free plan not confirmed** | Yes, free plan included | Yes, part of the contract | Yes, part of the terms |
| Seats | Unlimited | Unlimited | Unlimited | Billed per seat |
| Flags | **10 per product**, 2 products | No limit found | Unlimited | Unlimited |
| Prod and staging | 2 environments | Free: 1 project. With a card: 6 | 3 environments on the free US plan | Unlimited, within resource limits |
| Refresh by default | Polls every 60 s, can be 1 s | Polls every 30 s, minimum 5 s | Streams. Polling is 30 s at the fastest | Polls every 15 s |
| Ping's use of the allowance | 172,800 of 5M downloads | 172,800 of 1M requests | 2 of 5 connections (free US plan) | 345,600 of 53M requests |
| "Not loaded" is distinct from "off" | Yes, own error code | Yes, `undefined`, not `false` | Yes, own error code | Yes, with two extra checks |
| "Not loaded" is distinct from "unknown" | Yes | Only with a separate check | Yes | Only with a separate check |
| User data sent by default | **None** | Staff member ID, in two cases | Staff member ID | None. Counts only |
| Who changed a flag | 7 days, by screen and API | **From $250 a month** | 30 days on the free US plan | Up to 2 years |
| Webhook on a flag change | Yes, signed | **From $250 a month** | Not on the free US plan | Yes |
| OpenFeature provider for Node | Community | Official | Official | Official |

## The rule for ending connections

Only a flag that is really off may end connections. The simple call doesn't show this: `isEnabled()` or its equivalent returned `false` in every tool when the vendor was unreachable on a cold start (**tested**).

| Tool | "Really off" for this Staff member | Not loaded | Flag unknown or deleted |
| - | - | - | - |
| ConfigCat | `getValueDetailsAsync()` gives `value === false` and `errorCode` `None` | `ConfigJsonNotAvailable` | `SettingKeyMissing` |
| PostHog | `getFlag()` is exactly `false` | `undefined`, and `isLocalEvaluationReady()` is false | `undefined` |
| LaunchDarkly | `variationDetail()` gives `false`, and the reason isn't `ERROR` | `CLIENT_NOT_READY` | `FLAG_NOT_FOUND` |
| Unleash | `isEnabled()` is `false`, `isSynchronized()` is true and the flag's definition exists | `isSynchronized()` is false | The definition is `undefined` |

All rows were **tested**. Advice that follows from them:

- Put the check behind one small function in Ping with three answers: on, off or unknown. Only "off" ends connections. "Unknown" hides the feature and changes nothing.
- Treat a deleted flag as unknown, so deleting one by mistake doesn't end anyone's connection. To retire a feature on purpose, switch it off first.
- Always pass the Staff member's ID. In ConfigCat a missing ID makes a rule not match, so the answer is a normal-looking "off" (**tested**).
- After a successful load, ConfigCat and PostHog kept their last copy when the vendor went away (**tested**). LaunchDarkly and Unleash document or implement the same. None of the four keeps that copy across a Fly redeploy without extra work, which matches the decision in #271.

## ConfigCat

**Hosting and DPA**

- The company is in Budapest. Its main infrastructure and database are in the EU, and its delivery servers are global by default. [[FAQ](https://configcat.com/docs/faq/)]
- An organisation admin can choose **EU Only**, and the SDK must be told the same. ConfigCat says the data then "will never leave the EU". [[Data governance](https://configcat.com/docs/advanced/data-governance/)] No plan restriction is given.
- That covers the flag files, not everything. The subprocessor list includes US companies that may handle the contact details of people who use the dashboard. [[Subprocessors](https://configcat.com/policies/subprocessors/)]
- ConfigCat signs DPAs. [[FAQ](https://configcat.com/docs/faq/)], [[Trust Center](https://configcat.com/trust-center/)] The sample covers personal data the customer puts in targeting rules, and lets the customer ask in writing for no transfers outside the EU, EEA, UK and Switzerland, on a "reasonable efforts" basis. [[DPA sample](https://configcat.com/assets/files/ConfigCat%20Data%20Processing%20Agreement-202607v1.pdf)]
- **Unknown:** whether it signs for free customers.

**Price and limits**

- Free: 10 flags per product, 2 products, 2 environments, 1 webhook, 7 days of audit log, 4 targeting rules per flag, 5 million downloads and 20 GB a month, unlimited seats. The company says free has the same features as the paid plans. Pro is $110 a month for 100 flags and 3 environments. [[Pricing](https://configcat.com/pricing/)], [[Limits](https://configcat.com/docs/subscription-plan-limits/)]
- **Pages differ:** pricing says "10 Feature Flags" and "1 webhook". The limits page says 10 flags per product and 1 webhook per environment.
- Every poll counts as one download, however many flags are checked. [[Downloads](https://configcat.com/docs/requests/)] Polling every 30 seconds for 30 days: `2 × 60 × 24 × 30 = 86,400`. Prod plus an always-on staging is **172,800, or 3.5%** of the allowance. Staging sleeps when unused, so this is a ceiling.
- Going over doesn't cut off flags. ConfigCat gets in touch. [[Downloads](https://configcat.com/docs/requests/)]

**How the SDK behaves**

- It polls every 60 seconds by default and waits at most 5 seconds at startup. [[Node SDK](https://configcat.com/docs/sdk-reference/js/node/)] The interval can go down to 1 second. [[Polling](https://configcat.com/docs/advanced/caching/)] Set it to 30 to match #271.
- With the vendor unreachable on a cold start, it reports `NoFlagData` and keeps trying at each poll. Each check then returns the default with `ConfigJsonNotAvailable`. [[Error codes](https://unpkg.com/@configcat/sdk@1.1.0/lib/esm/RolloutEvaluator.js)], [[Polling source](https://unpkg.com/@configcat/sdk@1.1.0/lib/esm/AutoPollConfigService.js)] (**tested**)
- A failed poll keeps the last copy, even when the key is rejected. [[Source](https://unpkg.com/@configcat/sdk@1.1.0/lib/esm/ConfigServiceBase.js)]
- The older `configcat-node` package is no longer supported. Use `@configcat/sdk`. [[npm](https://registry.npmjs.org/configcat-node/latest)]

**User data**

- Checks happen inside Ping, and the SDK only downloads. [[FAQ](https://configcat.com/docs/faq/)] In the test the only traffic was the download, with no ID in it. There are no usage events to turn off.
- The IDs Patrick types into a targeting rule are stored by ConfigCat. That is true of all four tools.

**Change log and webhook**

- Each audit log entry has the time, the person's name and email, what changed and an optional reason. The management API can read it. [[API spec](https://api.configcat.com/docs/v1/swagger.json)]
- The webhook can carry who made the change, which flags changed, and their old and new values. It is signed, and is retried up to 5 times. [[Webhooks](https://configcat.com/docs/advanced/notifications-webhooks/)]
- Ping can use the webhook twice: to write the change to `audit_event`, and to refresh its flags at once rather than at the next poll. Keep polling, because a webhook can be lost.

**Local, tests and staging:** flags can be set in code with `LocalOnly` overrides, which make no network calls. [[Node SDK](https://configcat.com/docs/sdk-reference/js/node/)] Staging and prod take the two environments.

## PostHog

**Hosting and DPA**

- EU Cloud is in Frankfurt, chosen at sign-up. [[FAQ](https://posthog.com/faq.md)] Cloudflare handles data in transit at edge locations worldwide. [[Subprocessors](https://posthog.com/subprocessors)]
- A DPA is available on any plan, the free one included, and is self-serve. [[Privacy](https://posthog.com/docs/privacy.md)] The processor is a US company, and the DPA also authorises processing in the US. [[DPA](https://posthog.com/dpa)]

**Price and limits**

- Free: 1 million flag requests a month, unlimited team members, 1 project, and use stops at the limit. With a card on file: the same free allowance and 6 projects. Projects share one allowance. [[Pricing](https://posthog.com/pricing)]
- PostHog says separate staging and prod projects need a paid plan. [[Projects](https://posthog.com/docs/settings/projects.md)] That means pay-as-you-go, which costs $0 inside the allowance.
- A poll costs 1 request if nothing changed and 10 if something did, or if the server just started. [[Cutting costs](https://posthog.com/docs/feature-flags/cutting-costs.md)] At the default 30 seconds: `2 × 60 × 24 × 30 = 86,400` a month. Prod plus an always-on staging is **172,800, or 17%** of the allowance, plus 9 more for each change or restart. Checks inside the server are free.
- If every poll were charged at 10, the two would use 1,728,000 and go over. Current SDK versions avoid that, so watch the usage page in the first week.

**How the SDK behaves**

- `getFlag()` returns `false` only for a flag that was checked and is off, and `undefined` otherwise. [[Source](https://unpkg.com/posthog-node@6.13.5/src/feature-flag-evaluations.ts)] (**tested**) Never use `isEnabled()` to end connections.
- **Going over the allowance empties the flags.** On a 402 response the SDK drops its last copy, so flags become `undefined`. [[Source](https://unpkg.com/posthog-node@6.13.5/src/extensions/feature-flags/feature-flags.ts)] In the test they stayed empty after the limit was lifted, because the SDK still sent its old version tag, was told "nothing changed" and had nothing left to use. A flag change or a restart would clear that. Whether PostHog's real server answers the same way is unknown. Connections would be safe, but every flagged feature would disappear.

**User data**

By default an ID leaves the server in two cases, both seen in the test:

1. **Fallback checks.** When the SDK can't answer from its own copy, it sends the ID to PostHog. Set `strictLocalEvaluation: true`. [[Node SDK](https://posthog.com/docs/libraries/node.md)]
2. **Usage events.** The first check of each flag and value for each person sends `$feature_flag_called` with the ID. Set `sendFeatureFlagEvent: false`. [[Client source](https://unpkg.com/posthog-node@6.13.5/src/client.ts)]

With both set, the only traffic seen was the download of flag definitions.

**Targeting:** a flag can target `distinct_id`, which the SDK fills in with the ID Ping passes. The value field searches people PostHog already knows. [[Creating flags](https://posthog.com/docs/feature-flags/creating-feature-flags.md)] With events off it knows nobody. **Unknown:** whether the field accepts an ID it has never seen.

**Change log and webhook**

- The packages page lists Activity logs from Boost, $250 a month, with 7 days of history. [[Packages](https://posthog.com/platform-packages)] PostHog's source confirms it: the [log API](https://github.com/PostHog/posthog/blob/91bf421c3992a75773e7b2a5194978f76b57fa22/posthog/api/advanced_activity_logs/viewset.py), the [history shown on each flag](https://github.com/PostHog/posthog/blob/91bf421c3992a75773e7b2a5194978f76b57fa22/frontend/src/lib/components/ActivityLog/ActivityLog.tsx) and the [webhook for changes](https://github.com/PostHog/posthog/blob/91bf421c3992a75773e7b2a5194978f76b57fa22/frontend/src/scenes/hog-functions/list/NotificationsPane.tsx) all check for that feature.
- **Pages differ:** the [Activity logs guide](https://posthog.com/docs/settings/activity-logs.md) describes a History tab and webhooks without saying a package is needed.
- **Possible way round, not tried:** a separate flag-activity endpoint has no such check in the [source](https://github.com/PostHog/posthog/blob/91bf421c3992a75773e7b2a5194978f76b57fa22/products/feature_flags/backend/api/feature_flag.py), and each flag also shows its version and who last changed it. PostHog could close the first at any time.

**Local, tests and staging:** `overrideFeatureFlags()` sets flags in code. [[Node SDK](https://posthog.com/docs/libraries/node.md)] Staging needs its own project, so a card, or a separate rule or flag in the shared project.

## LaunchDarkly

- **EU: requirement not met at a small price.** The EU version runs in Frankfurt but "only supports net new Enterprise plan accounts and LaunchDarkly trials". Its monitoring and delivery network still run from the US. [[EU docs](https://launchdarkly.com/docs/home/infrastructure/eu.md)] Enterprise prices are by quote. [[Pricing](https://launchdarkly.com/pricing/)]
- **DPA:** part of the customer agreement, with standard contractual clauses. [[DPA](https://launchdarkly.com/policies/data-processing-addendum/)]
- **Free plan, US only:** unlimited seats and flags, 1 project, 3 environments and 5 service connections. [[Pricing](https://launchdarkly.com/pricing/)] Going over repeatedly makes the account read-only. [[Billing](https://launchdarkly.com/docs/home/account/calculating-billing.md)]
- **Billing:** by connected time, not by checks or polls. One server connected for a month is 1 connection. [[Service connections](https://launchdarkly.com/docs/home/account/service-connections.md)] Prod plus an always-on staging is `1 + 1 = 2`, inside the free 5. Beyond that, connections are $12 each, billed monthly.
- **Speed:** changes are streamed. Polling is optional, at 30 seconds or slower. [[SDK source](https://unpkg.com/@launchdarkly/js-server-sdk-common@2.28.1/dist/index.cjs)]
- **Cold start:** `variationDetail()` says `CLIENT_NOT_READY` or `FLAG_NOT_FOUND`. [[SDK source](https://unpkg.com/@launchdarkly/js-server-sdk-common@2.28.1/dist/index.cjs)] (**tested**)
- **User data:** by default the SDK sends each ID it checks, plus counts and details of its own setup. `sendEvents: false` stopped all of it in the test. Private attributes don't help here, because they hide attributes such as email, not the ID itself. [[Private attributes](https://launchdarkly.com/docs/sdk/features/private-attributes.md)] LaunchDarkly's list of people and its flag status pages then stop working. [[Events](https://launchdarkly.com/docs/sdk/concepts/events.md)]
- **Change log:** 30 days on the free plan. [[Change history](https://launchdarkly.com/docs/home/releases/change-history.md)] Signed webhooks exist [[Webhooks](https://launchdarkly.com/docs/home/infrastructure/webhooks.md)], but not on the free plan. [[Pricing](https://launchdarkly.com/pricing/)] The EU version adds integrations on request, and generic webhooks aren't on its list, so their availability there is **unknown**.
- **Pages differ:** the EU page lists the Billing page as supported. The [Billing page](https://launchdarkly.com/docs/home/account/billing-page.md) says the EU version doesn't have it.
- **Local and tests:** [test data sources](https://launchdarkly.com/docs/sdk/features/test-data-sources.md) and [offline mode](https://launchdarkly.com/docs/sdk/features/offline-mode.md).

## Unleash

- **Hosting:** the customer picks Frankfurt or US East. Support and session-recording tools are in the US. [[Subprocessors](https://www.getunleash.io/subprocessors)]
- **DPA:** built into the [terms](https://www.getunleash.io/terms-of-service). [[DPA](https://www.getunleash.io/data-processing-agreement)]
- **Price: over the cap.** $75 per seat a month, with no seat minimum in the cloud. There is no free cloud plan, only a 14-day trial. [[Billing](https://docs.getunleash.io/support/billing.md)] The free open source version must be self-hosted, which adds a service and a database to run.
- **Billing:** 53 million requests a month are included. At the default 15 seconds: `4 × 60 × 24 × 30 = 172,800` a month. Prod plus an always-on staging is **345,600, or 0.7%**. The default usage reports add 43,200 for each server.
- **Cold start:** `isEnabled()` returns `false` when nothing has loaded, and also for an unknown flag. [[Source](https://unpkg.com/unleash-client@6.12.2/lib/unleash.js)] (**tested**) Use `isSynchronized()`, not the `ready` event, because `ready` also fires for an old copy saved on disk. [[Node SDK](https://docs.getunleash.io/sdks/node.md)]
- **User data:** none. It sends counts for each flag, and the server's name. `disableMetrics: true` stops both. [[Node SDK](https://docs.getunleash.io/sdks/node.md)] (**tested**)
- **Change log and webhook:** up to 2 years of audit logs, and generic webhooks. [[Pricing](https://www.getunleash.io/pricing)] The webhook includes who made the change. [[Webhook](https://docs.getunleash.io/integrate/webhook.md)]
- **Local and tests:** flags can be loaded from a file or an object with `bootstrap`. [[Node SDK](https://docs.getunleash.io/sdks/node.md)]

## Others ruled out

| Tool | Why |
| - | - |
| Flagsmith | Stores user data in the UK and copies application data to 8 regions, the US included. [[Terms](https://www.flagsmith.com/terms-of-service)] The free plan has 1 seat and 50,000 requests, and audit logs start at $300 a month, or $250 paid yearly. [[Pricing](https://www.flagsmith.com/pricing)] |
| GrowthBook | Its cloud hosting and database are in the US. [[Subprocessors](https://www.growthbook.io/legal/subprocessors)] |
| Statsig | No EU hosting option was found on its [pricing page](https://www.statsig.com/pricing) or in its [docs index](https://docs.statsig.com/llms.txt). Unknown, not a confirmed no. |

## What this means for Ping

These are conclusions from the sources above, not vendor statements.

**Browser.** Ping's [security headers](../../apps/server/src/security-headers.ts) let scripts connect only to Ping. The simplest route is for the server to check the flags for the signed-in Staff member and send the results in its own API. No browser SDK, CSP change or extra vendor traffic is needed, and the browser never sees flags or IDs meant for others. The server must still check the flag on every protected call, because hiding a screen isn't access control. A vendor's browser SDK would need a new CSP origin or a proxy through Ping, and it adds nothing at this size.

**Previews for Doug.** The steps are the same in every tool: ship the feature switched off, add Doug's Staff member ID to the flag in prod, and Doug sees it when he next loads Ping. He needs no vendor account. Dashboards will show an ID rather than a name, so keep the list of who is who outside the vendor.

**How fast a switch-off arrives.** Up to about 30 seconds with 30-second polling, or sooner if ConfigCat's webhook triggers a refresh, which wasn't measured. An open screen changes only when the browser asks Ping again, unless Ping sends the change over its live-update stream.

**Audit log.** The webhook names the vendor account, not the Staff member. Ping would map that account to Patrick before writing to `audit_event`. A vendor's own log is too short to be the record.

**Leaving later.** Moving should be cheap if the rest of Ping calls only its own small function. Flag rules would be typed in again, which is little work for ten flags. All four have an [OpenFeature](https://openfeature.dev) provider for Node, a shared interface over several vendors, but it isn't needed on day one and can hide the difference Ping cares about. In the tests:

| Provider | Not loaded | Unknown flag |
| - | - | - |
| ConfigCat, `@openfeature/config-cat-provider` 0.8.0 | `PROVIDER_NOT_READY` | `FLAG_NOT_FOUND` |
| LaunchDarkly, `@launchdarkly/openfeature-node-server` 2.1.16 | `PROVIDER_NOT_READY` | `FLAG_NOT_FOUND` |
| PostHog, `@posthog/openfeature-node-provider` 0.3.1 | `FLAG_NOT_FOUND` | `FLAG_NOT_FOUND` |
| Unleash, `@unleash/openfeature-node-provider` 1.0.1 | `PROVIDER_NOT_READY` | **No error, looks like "off"** |

**Memory.** Prod has 256 MB. `@configcat/sdk` has no dependencies, which is a good sign, but the memory used by each SDK wasn't measured. Measure on staging.

**Paperwork.** Any of these is a new vendor, so it needs a DPA, a DPIA entry and a line in the vendor list. That was part of why [ADR 0012](../adr/0012-server-logs-in-sentry-logs.md) turned PostHog down for logs. ConfigCat keeps the entry small, because the SDK sends nothing about Staff members and the vendor holds only the IDs typed into rules. The choice deserves its own ADR.

## Hard requirements not met

| Tool | Requirement |
| - | - |
| ConfigCat | None found, if the free plan includes both the DPA and EU Only |
| PostHog | Flag changes with who made them, unless Ping pays $250 a month or uses the untested way round |
| LaunchDarkly | EU hosting without an Enterprise contract |
| Unleash | The cost cap |

## Unknowns

| Question | How to settle it |
| - | - |
| Does ConfigCat sign a DPA for a free customer? | Ask through its DPA request form before entering real IDs |
| Is ConfigCat's EU Only setting available on the free plan? | Look for it in the dashboard. No page limits it |
| Can free ConfigCat hold 20 flags across 2 products? | The limits page suggests so. Check in the dashboard |
| Does PostHog's targeting field accept an ID it has never seen? | Try it in a PostHog project |
| Is PostHog's flag-activity endpoint open on the free plan? | Call it with a free project's key |
| Do PostHog's flags come back by themselves after a 402? | Ask PostHog, or report the SDK behaviour |
| What does LaunchDarkly Enterprise cost for one server? | Ask its sales team |
| How much memory does the SDK add? | Measure on staging |
