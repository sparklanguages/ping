# A portable, near-zero-cost EU stack: Neon Postgres + one Hono Node app on Fly.io Frankfurt

**Status:** accepted

Ping is a side project run by one person, and its threads hold employee and child PII. Every choice is therefore weighed against three principles: minimal cost (close to €0, hard cap €50/month), portability (plain open pieces we can leave without a rewrite), and security with EU data residency.

## Decision

- **Database:** Postgres on Neon, Frankfurt (`aws-eu-central-1`), free plan.
- **App:** one TypeScript Node container built on Hono. It serves the API, the live updates and the static Vite + React SPA. It runs on Fly.io in Frankfurt as exactly one `shared-cpu-1x` Machine, with high availability and autostop both turned off.
- **Auth:** the Better Auth library. Auth data lives in our own Postgres tables.
- **Data access:** Drizzle, with SQL migrations.
- **Live updates:** Server-Sent Events, fanned out in memory by that single instance.
- **Email:** any SMTP provider set through config. We start with Brevo.
- **Repo:** a pnpm TypeScript monorepo: `apps/web`, `apps/server`, `packages/shared`.

## Considered options

- **Supabase:** rejected. Its free plan has no backups and pauses after a week of inactivity, so it really means Pro at about €25–30/month. Its auth, realtime and storage APIs also lock us in.
- **Cloudflare Workers + D1:** rejected. Highest lock-in, and its CPU limits clash with password hashing.
- **Next.js on Vercel:** rejected. The free plan is non-commercial only, functions default to the US, and short-lived functions are a poor fit for long-lived SSE connections.
- **Resend for email:** rejected. It stores account data and logs in the US.
- **Other hosts:**
  - Northflank: EU region and DPA unconfirmed.
  - Render Starter: $7/month from day one.
  - A self-managed Hetzner or OVH VPS: patching and TLS would become our security burden.
  - Oracle Always Free: reclaims idle instances.

## Consequences

- **Run exactly one instance.** Live updates are fanned out in memory, so a second instance would silently miss users. Scaling out later needs a message relay between instances.
- **Keep the server streaming.** The server sends an SSE heartbeat every 20–30 seconds, and clients resume with `Last-Event-ID`.
- **Let Neon sleep.** No permanent `LISTEN` connection, and a health check that never touches the database.
- **Stay under Fly's $5 waiver.** Fly waives personal-org bills under $5, which keeps the cost at about €0, but a bill of $5 or more is paid in full. Card required.
- **Leaving is mechanical.** Moving off any vendor means a `pg_dump`/restore plus redeploying the same Docker image.
- **Research:**
  - `research/ping-stack-and-hosting`: [Which stack and EU hosting can run Ping for close to €0?](https://github.com/sparklanguages/ping/issues/2)
  - `research/ping-eu-hosting`: [Which EU host should run Ping's Node app?](https://github.com/sparklanguages/ping/issues/10)

## Amendment (2026-11-14): Fly sizing and the Neon plan

Prices were checked again before the build, and two numbers in this ADR's reasoning had moved.

- **Fly.** A `shared-cpu-1x` Machine with 512 MB in Frankfurt costs about $4.26 a month, not the $3.30 first assumed. With staging and the scheduled Machines, the bill would pass $5, and Fly then charges all of it. Prod therefore runs in 256 MB, about $2.53 a month. To make that fit, the server strips image metadata by cutting segments out of the file and never decodes an image. Moving to 512 MB waits until Spark agrees to pay. The waiver is now in Fly's pricing docs for personal organisations, but it's still not a promise.
- **Neon.** The free plan now gives 100 CU-hours a month, about 400 active hours at the smallest size, which covers the proof of concept. Neon's own production checklist says the free plan is for prototyping, running out of the allowance suspends the database until the next month, and it's unconfirmed whether Neon's DPA covers free-plan users. Ping moves to the Launch plan at go-live, about $6 a month with no minimum fee, paid by Spark.

Sources, read on 2026-11-14: [Fly pricing](https://docs.fly.io/about/pricing), [Fly cost management](https://docs.fly.io/about/cost-management), [Neon plans](https://neon.com/docs/introduction/plans), [Neon production checklist](https://neon.com/docs/get-started/production-checklist).

## Amendment (2026-12-12): no scheduled Machines

Backups now use Neon's own snapshots ([ADR 0009](0009-backups-use-neon-snapshots.md)), so the Fly bill above has no backup or restore Machines.

## Amendment (2026-12-18): Spark-owned accounts

Ping started on Patrick's personal accounts. Before it rolls out widely it moves to accounts that Spark owns, pays for and can reach without Patrick, with Patrick as administrator. Doug approved this on 2026-12-14. The steps are in [spark-migration-plan.md](../spark-migration-plan.md). The stack itself doesn't change.

- **Accounts.** Neon, Fly, Cloudflare (R2 only), Brevo, Sentry (EU region) and Better Stack are each created with a Spark mailbox, with the DPA accepted in Spark's name. Every login is in a vault shared with Doug. GitHub is a Spark organisation on Team with Patrick's personal account as its only owner, and the repo becomes private.
- **Neon** moves to the Launch plan, and the whole project is transferred into Spark's organisation. Connection strings don't change, and snapshots move with it.
- **Fly** moves to the Free plan on a Spark login. The two apps move into it in place rather than being recreated. Fly apps can't be renamed, so they keep their `bypatrick-ping` and `bypatrick-ping-staging` names. Only their hosts change. The personal-organisation waiver above becomes the Free plan's $5 monthly allowance: going over it bills the whole month, with no spend cap.
- **Hosts.** `ping.sparklanguages.com` and `staging.ping.sparklanguages.com`, with DNS at WordPress.com. The former `bypatrick.app` hosts redirect to them for three months, and the app treats links to them in a body as its own (`PING_FORMER_ORIGINS`).
- **Cost.** The proof of concept cost close to €0. From the move, Spark pays about $11 (€10) a month: GitHub Team $4 and Neon Launch about $6–7, with Fly inside its allowance. The worst case is about $25, if the database stays awake around the clock (about $19 on Neon) and Fly goes over its allowance. Both are under the €50 cap.

## Amendment (2026-12-19): email moves from Brevo to Resend

Ping's emails now go through Resend's SMTP relay instead of Brevo's. This reverses "Resend for email: rejected" above, for email only. The rest of the stack keeps its EU residency.

**Why.** Brevo adds a `List-Unsubscribe` header to every email, transactional ones included. Gmail shows it as an Unsubscribe link, so a sign-in email looks like bulk mail. It may also be why Gmail's iOS app shows no "Copy code" button on the One-time password email (#152). Brevo removes the header only on Enterprise plans, and replaces it with `List-Help`. Resend's docs leave unsubscribe headers to the sender outside its Broadcasts, and Ping sets none. The staging check below confirms this for SMTP before the switch.

**Why the US is acceptable here.** Every email Ping sends is an account email: an invite, a password reset, an email-change link or a One-time password. None of them carries a Thread, a Thread Response or anything else written in Ping. What Resend holds is a Staff member's email address, the email's text and its delivery log. That is personal data, so Resend's DPA, with its standard contractual clauses, is accepted in Spark's name like every other vendor's. Thread content and attachments stay in the EU (Neon Frankfurt, Fly Frankfurt, R2).

**What changes.**

- **No code change.** The mailer already speaks plain SMTP. Each app's `SMTP_*` secrets point at Resend instead: `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=587`, `SMTP_USER=resend`, and an API key as `SMTP_PASSWORD`. Staging and prod get one key each, with sending access only.
- **DNS** on `ping.sparklanguages.com`, at WordPress.com: Resend's DKIM and SPF records replace Brevo's. DMARC stays at `p=none`. Resend's bounce addresses use the `send.ping` and `rsend.ping` subdomains, so its records don't touch Spark's own mail on `sparklanguages.com`. Resend sends through Amazon SES in Ireland (`eu-west-1`).
- **Sender:** still `Ping <no-reply@ping.sparklanguages.com>`, with no Reply-To.
- **Plan:** Resend's free plan, 3,000 emails a month and 100 a day, with one sending domain, shared by staging and prod. Ping sends a few hundred a month at most, about one One-time password per device every 30 days for about 20 Staff, plus invites and resets. Above the cap Resend stops sending rather than billing, so the cost stays €0. A rollout day that invites everyone is the busiest case, and it's still under 100.
- **Before switching**, a staging email must arrive in a Gmail inbox with no `List-Unsubscribe` header (Gmail › Show original), and score at least 9/10 on mail-tester.com, the same bar as for Brevo.
- **Brevo** is closed once prod has sent through Resend for a week: remove its DNS records, revoke its SMTP keys and delete the account.

**Consequences.**

- **Hitting the daily cap blocks sign-in.** With `SIGN_IN_CODES=on`, a Staff member on a new device can't sign in without the email. If Resend refuses sends, the kill switch in [platform.md](../spec/platform.md#email) (`fly secrets set SIGN_IN_CODES=off`) lets people in with a password alone until the cap resets. Failed sends already reach Sentry.
- **Leaving stays mechanical:** new `SMTP_*` secrets and DNS records, as with any SMTP provider.
- **Docs to update with the switch:** [platform.md](../spec/platform.md) (Email, Cost, GDPR), [product.md](../spec/product.md), [go-live.md](../spec/go-live.md) (the DPA lists), [deploy-runbook.md](../deploy-runbook.md) and `README.md`.
- **Research:** [Get Gmail to offer "Copy code" on the One-time password email](https://github.com/sparklanguages/ping/issues/152).
