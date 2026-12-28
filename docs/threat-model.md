# Threat model: Ping
<!-- threat-model-format: 1 -->

Draft. Security reviews read this file to decide where to look, what to report and what counts as proof. Entries marked `(assumed)` aren't stated anywhere else in the repo: confirm or correct them. IDs are stable, so mark a removed entry `(retired)` and never renumber.

## System

Ping is an internal tool for about 20 Staff members of one company: Channels, Threads, Thread Responses, Pings and Attachments. It is one Node container (Hono) that serves the API, a live-update stream and a React SPA, with Postgres on Neon and files in Cloudflare R2.

- **Exposure:** the sign-in page and API are on the public internet. Fly terminates TLS and sets `Fly-Client-IP`; there is no VPN and no other proxy in front (assumed: no VPN or IP allowlist).
- **Tenancy:** one company, one instance, one database. The boundary that matters inside it is the Private channel.
- **Accounts:** by invite only. Public sign-up is off. Sign-in is a password, then a One-time password by email (`SIGN_IN_CODES=on` in staging and prod).
- **Operator:** Patrick runs deploys, migrations and the CLIs in `apps/server/src/db/cli/`.
- **Doesn't ship:** tests, `apps/server/src/test/`, `e2e/`, the seed and its fake Staff members, `compose.yaml` and its local credentials, `docs/`, `.claude/`.

## Principals

- P1 Anonymous internet client: anyone without a session. Controls: every request to the public routes, including headers, bodies and tokens. Trusted for: nothing.
- P2 Staff member: signed in, role Member. Controls: Channel names, Thread and Thread Response bodies, Mentions, Attachments and filenames, their own name, every ID in a request. Trusted for: reading Public channels and the Private channels they are in.
- P3 Channel admin: a Staff member with that role in one Channel. Controls: that Channel's settings and members. Trusted for: managing that Channel only.
- P4 Admin: a company Admin. Controls: invites, roles, Deactivation, a Member's email, Channel admins of Public channels, themself as Channel admin of any Private channel, and deleting a Channel for good. Trusted for: managing Staff members, and reading any Private channel, on the record. Not trusted to write in a Private channel they aren't in, or to read one without a record, beyond a Thread shared with them.
- P5 Deactivated or Invited Staff member: may hold an old cookie, Trusted device, invite, reset link or open live stream. Trusted for: nothing.
- P6 Operator: Patrick, with the vendor accounts, the migration credential and `.env.local`. Trusted for: everything.
- P7 Pull request or dependency author: controls code that CI, or a build after merge, runs. Trusted for: nothing until Patrick merges.
- P8 (planned, not built) Connected app: an AI app a Staff member has linked to Ping. Controls: every argument of a tool call, and what happens to the results afterwards. Trusted for: reading what that Staff member can read, never the Admin view, and changing nothing.

## Assets

- A1 Private channel content (Threads, Thread Responses, Attachments, names, members, and that the Channel exists). It can hold employee and child personal data. A leak is the worst failure Ping can have.
- A2 Staff member accounts: passwords, sessions, Trusted devices, One-time passwords, and invite, reset and email-change tokens. Whoever takes one reads and writes as that person.
- A3 Admin and Channel admin roles. Gaining one gives control over people or a Channel.
- A4 Integrity of who wrote and did what: authorship, System threads and `audit_event`.
- A5 Server and pipeline secrets: database URLs, `BETTER_AUTH_SECRET`, R2 keys, SMTP password, Fly token, migration URLs.
- A6 Public channel content and Staff members' names and emails. A leak outside the company exposes personal data.

## Wanted

- W1 Someone reads or infers anything about a Private channel they can't read, through any path: API, search, Pings, Saved, Shared Threads, Mentions, counts, live updates, Attachments or error answers. Where: S2, S3, S4, S5, S6. Why: A1 is the worst failure. A company Admin reading one they aren't in, through the Admin view, isn't a leak as long as it's recorded and read-only. Through any other path (search, the sidebar, live updates, Pings), or with no record, company Admins count as outsiders. The one exception is the Channel's ID in the live update that it was deleted, which every company Admin gets. Someone with a Shared Thread in the Channel is an outsider to its other Threads.
- W2 A row-level security gap: a query, policy or system function that returns or changes rows the acting Staff member may not reach, even when the server check in front of it is correct. Where: S6. Why: it is the backstop for A1.
- W3 Sign-in, invite, reset, email change or One-time password can be bypassed, replayed or guessed. Where: S1. Why: accounts are reachable from the internet.
- W4 A Deactivated or Invited Staff member, a removed member or a demoted Admin keeps access they lost. Where: S1, S2, S4, S5. Why: access must end at once.
- W5 A Staff member gains Admin or Channel admin, or acts or writes as someone else. Where: S2, S6. Why: A3 and A4.
- W6 Content one person writes runs script or acts in another person's browser. Where: S3, S5, S7. Why: it turns one account into many.
- W7 An untrusted pull request, dependency or build step reaches a deploy or migration secret, or ships code to prod without review. Where: S9. Why: A5 (assumed).
- W8 Message bodies, email addresses, tokens or credentials reach logs, Sentry or a third party. Where: S1, S8. Why: Ping promises they never do.

## Not wanted

- N1 An Admin takes over a Member's account by changing their email to an inbox the Admin controls. Reason: accepted risk, made noisy by emails and sign-outs. This covers Members only, not Admins or anyone who was one in the last 7 days. A way to do it quietly, or to someone it doesn't cover, is still wanted. Source: ADR 0004, amendments of 2026-12-16 and 2026-12-23.
- N2 Whoever holds the `ping_reader` URL can read as any Staff member. Reason: accepted risk; the credential is read-only and stays on Patrick's machine. A way for it to write, or to read more than its five tables plus the `id` and `name` of `user`, is still wanted. Source: ADR 0004, amendment of 2026-12-11.
- N3 In-memory limits and live updates break with a second app instance, or reset on a restart. Reason: Ping runs exactly one instance. Source: `docs/spec/platform.md` › Consequences to respect.
- N4 No email for a sign-in from a new device. Reason: the One-time password email already tells them. Source: issue #146, closed as wontfix.
- N5 Reads aren't in the audit log, apart from an Admin opening a Private channel they aren't in, once per Admin and Channel in 24 hours. Neither is sharing a Public channel's Thread. Reason: product decision. Source: `docs/spec/product.md` › Audit log and Shared Threads.
- N6 A failed One-time password email still answers that it was sent. Reason: known behaviour of the plugin, with a resend as the fallback. Source: ADR 0010.
- N7 Every active Staff member can read every Public channel and see the names of active and Deactivated Staff members. Reason: intended. Source: `docs/spec/permissions.md`.
- N8 Everyone hears `channel.made_private` with the Channel's ID. Reason: they could read that Channel a moment before, and must drop it. Source: `packages/shared/src/live.ts`.
- N9 (planned, not built) An AI app obeys text in a Thread, and misuses what its Staff member can read or its own other tools. Reason: accepted risk, because the AI app decides whether to follow what it reads. Text that makes Ping return more than that person can read, change anything in Ping, fake an author or date, or lose its Private channel label is still wanted. Source: `docs/spec/connected-apps.md` › Text that tries to steer the AI app.
- N10 (planned, not built) After a connection is stolen, nobody can say which Threads it read. Reason: accepted risk; what a Connected app reads isn't recorded against a person. Source: `docs/spec/connected-apps.md` › The audit log.
- N11 (planned, not built) Two accounts of one AI app, or Claude and Claude Code, share one connection. Reason: Ping can't reliably tell them apart. Source: `docs/spec/connected-apps.md` › Connecting.
- N12 (planned, not built) What a Connected app reads reaches its AI vendor, and search wordings and reasons reach PostHog without the Staff member's name. Reason: intended, once Doug has approved it. Any other field reaching PostHog, or the wordings reaching logs or Sentry, is still wanted under W8. Source: `docs/spec/connected-apps.md` › The usage record.

## Validation

- V1 A finding names the principal, the request they send, and the path from the route to the operation, with file and line for each step.
- V2 An access finding says which layer fails: the permissions module, row-level security or both. One layer failing while the other holds is a real defect, but not a leak: say so, and rate it lower (assumed). A row-level security gap alone still counts under W2.
- V3 Check a permission claim against `docs/spec/permissions.md`. If the code and that file disagree, report the disagreement.
- V4 A denial of service counts only if P1 can cause it, or one ordinary request from P2 takes the server down for everyone (assumed).
- V5 A missing header or other hardening gap needs a concrete attack that it would have stopped (assumed).
- V6 A dependency advisory counts only when Ping's code reaches the vulnerable path (assumed).
- V7 To prove a finding, add a failing test: a permission matrix row (`apps/server/src/test/permission-matrix/`), a raw SQL case in `apps/server/src/test/rls/`, or an integration test beside the route. Run it with `pnpm test:int`, which needs `pnpm db:up`. Never test against staging or prod.

## Surfaces

### S1 Sign-in and account links
- paths: `apps/server/src/auth/**`, `apps/server/src/features/staff/accept-routes.ts`, `apps/server/src/features/staff/email-change-routes.ts`, `apps/server/src/system-actions/accept-invite.ts`, `apps/server/src/lib/invite.ts`, `apps/server/src/lib/password-reset.ts`, `apps/server/src/lib/email-change.ts`, `apps/server/src/lib/one-time-password.ts`, `apps/server/src/lib/rate-limit.ts`, `apps/server/src/lib/tries.ts`, `apps/server/src/lib/email.ts`
- reached by: P1, P5, P2, P4
- input: email, password, One-time password, cookies, and invite, reset and email-change tokens
- invariants:
  - I1 Nobody creates an account without an invite. Enforced: `apps/server/src/auth/index.ts` `disableSignUp`.
  - I2 A session is created only for a Staff member who exists and isn't Deactivated. Enforced: `apps/server/src/auth/index.ts` `databaseHooks.session.create.before`.
  - I3 An invite token works once, for an Invited person, and only its hash is stored. Enforced: `apps/server/src/system-actions/accept-invite.ts` `acceptInvite`, `apps/server/src/lib/invite.ts` `hashInviteToken`.
  - I4 Sending or checking a One-time password needs a live sign-in challenge, and nobody can turn One-time passwords off for themself. Enforced: `apps/server/src/auth/one-time-password.ts` `oneTimePasswordBeforeHook`, `UNUSED_TWO_FACTOR_PATHS`.
  - I5 An email changes only through a link that works once. An Admin's link also stops working if that Admin or the Member is Deactivated or changes role, and for 7 days after the Member stops being an Admin. Enforced: `apps/server/src/features/staff/email-change-routes.ts` `takeEmailChangeToken`, `canUseAdminEmailChangeLink`.
  - I6 Per-client rate limits key only on the IP that Fly sets, and count one IPv6 /64 as one client. Enforced: `apps/server/src/auth/client-ip.ts` `CLIENT_IP_HEADERS`, `clientKey`.
  - I41 Wrong passwords at sign-in are limited per email, 10 in 5 minutes from any IP, with the same answer whether or not anyone has the email. A Trusted device has a count of its own. Enforced: `apps/server/src/auth/sign-in-tries.ts` `signInTriesBeforeHook`.
  - I42 One Staff member is sent at most 10 One-time passwords an hour and 20 in 24 hours, and can guess wrong 10 times in 15 minutes, over all their sign-in challenges. Each is counted before the send or the check. Enforced: `apps/server/src/auth/queries.ts` `takeOneTimePasswordSend`, `apps/server/src/auth/one-time-password.ts` `oneTimePasswordBeforeHook`.
  - I43 Asking for a reset link answers without waiting for the email. Enforced: `apps/server/src/auth/index.ts` `sendResetPassword`.
  - I38 A changed password or email, and a Deactivation, cancel the Staff member's unused reset and email-change links and sign-ins in progress. Enforced: `apps/server/src/auth/queries.ts` `cancelLinksAndSignIns`.
  - I39 Changing your own email or a Member's, inviting someone, making someone an Admin and reactivating an Admin each need the Staff member's own password in the request, with at most 5 wrong tries in 15 minutes. Enforced: `apps/server/src/auth/confirm-password.ts` `confirmPassword`.
- sinks: creating sessions, setting passwords, changing emails, sending email

### S2 Channels, members and Staff management
- paths: `apps/server/src/features/channel/**`, `apps/server/src/features/staff/routes.ts`, `apps/server/src/features/staff/queries.ts`, `apps/server/src/features/section/**`, `apps/server/src/permissions/**`
- reached by: P2, P3, P4, P5
- input: Channel and Staff member IDs, names, descriptions, roles, visibility
- invariants:
  - I7 Every route here runs `signedIn`, then does its work in `withActorTx`, which refuses a Deactivated Staff member. Enforced: `apps/server/src/auth/actor.ts` `signedIn`, `createWithActorTx`.
  - I8 A Channel is readable only when it is Public or the actor is a member, company Admins included. A company Admin who isn't a member views a Private channel read-only, one Channel per transaction, and only once the opening is recorded. Someone with a live share in a Private channel sees its name, description and members only. Enforced: `apps/server/src/permissions/channel.ts` `canReadChannel`, `canSeeChannel`, `canViewPrivateChannel`, and `open_private_channel`, `audit_event_no_forged_opening` and the `…_admin_view` policies in `apps/server/src/db/migrations/0038_admin_view.sql`.
  - I9 A Private channel the actor can't read answers 404, the same as one that doesn't exist. Enforced: `apps/server/src/permissions/decision.ts` `requireAllowed`.
  - I10 A Private channel never becomes Public. Enforced: `apps/server/src/permissions/channel.ts` `canChangeChannelSettings`.
  - I11 Membership changes take the Channel's lock before they read who is in it. Enforced: `apps/server/src/db/lock-channel-membership.ts` `lockChannelMembership`.
  - I12 Only an active Admin manages Staff members, and no Admin Deactivates themself or changes the email of another Admin, or of someone who stopped being one in the last 7 days. Enforced: `apps/server/src/permissions/staff.ts` `canManageStaffMember`, `canChangeStaffEmail`, `emailHeldUntil`; the `staff_member_admin_until` trigger (migration 0033).
- sinks: membership, role and visibility writes; Deactivation

### S3 Threads, attention and search
- paths: `apps/server/src/features/thread/**`, `apps/server/src/features/thread-response/**`, `apps/server/src/features/reaction/**`, `apps/server/src/features/mention/**`, `apps/server/src/features/shared-thread/**`, `apps/server/src/features/ping/**`, `apps/server/src/features/saved/**`, `apps/server/src/features/search/**`, `packages/shared/src/rich-text.ts`
- reached by: P2, P3, P4
- input: ProseMirror JSON bodies, titles, search text, Mentions, and Channel, Thread and Thread Response IDs
- invariants:
  - I13 A body holds only allowlisted nodes, marks and attributes, and its links are `http`, `https` or `mailto`. Enforced: `packages/shared/src/rich-text.ts` `checkNode`, `isAllowedLinkHref`.
  - I14 Search returns only what the actor can read, through the request's own transaction. Enforced: `apps/server/src/features/search/queries.ts` `searchThreads`, `searchChannels`.
  - I15 Someone a Thread is shared with takes part in that Thread only. In a Private channel they read it only while it's shared with them and the Channel isn't Archived, and every other Thread there answers 404, except to a company Admin, for whom it's the Admin view (I8). Enforced: `apps/server/src/permissions/thread-share.ts` `isSharedWithActor`, `apps/server/src/permissions/thread.ts` `canReadThread`, and the `…_shared_…` policies in `apps/server/src/db/migrations/0031_private_channel_shares.sql`.
  - I16 Any active Staff member can be Mentioned, and a Mention gives no access: someone who can't read the Thread gets no Ping, and neither does a company Admin who can only view it. Enforced: `apps/server/src/permissions/mention.ts` `canMention`, `fan_out_pings`.
- sinks: SQL full-text queries, stored bodies, creating other people's Pings

### S4 Live updates
- paths: `apps/server/src/lib/sse/**`, `packages/shared/src/live.ts`
- reached by: P2, P5
- input: the session cookie and `Last-Event-ID`
- invariants:
  - I17 Each event is checked for each receiver when it is sent, replayed events included. Enforced: `apps/server/src/lib/sse/routes.ts` `receive`, `apps/server/src/permissions/live.ts` `canReceiveLiveEvent`.
  - I44 A stream delivers nothing once the session that opened it has ended or expired. Enforced: `apps/server/src/lib/sse/routes.ts` `receive`, `apps/server/src/lib/sse/hub.ts` `endSession`.
  - I18 An event carries a kind and IDs, never content. Enforced: `packages/shared/src/live.ts` `liveEvent`.
- sinks: writing events to other people's open streams

### S5 Attachments and object storage
- paths: `apps/server/src/features/attachment/**`, `apps/server/src/lib/storage/**`, `apps/server/src/db/attachment.ts`, `apps/server/src/system-actions/sweepers.ts`, `packages/shared/src/attachment.ts`
- reached by: P2, P3, P4
- input: file content, filename and Attachment ID
- invariants:
  - I19 A file is stored only if its extension is allowed and its magic bytes match, up to 20 MB. Enforced: `apps/server/src/features/attachment/file-type.ts` `detectAttachmentType`, `apps/server/src/features/attachment/receive-upload.ts` `bodyLimit`.
  - I20 A download link is signed only after the permission check and expires in under 5 minutes. Enforced: `apps/server/src/features/attachment/routes.ts` `requireCanDownloadAttachment`, `apps/server/src/lib/storage/storage.ts` `SIGNED_LINK_SECONDS`.
  - I21 Only images open inline; every other type downloads, with the type the server detected. Enforced: `apps/server/src/lib/storage/storage.ts` `contentDisposition`.
  - I22 A pending Attachment is visible only to its uploader. Enforced: `apps/server/src/permissions/attachment.ts` `canDownloadAttachment`.
- sinks: object writes, signed URLs, deleting files, parsing images

### S6 Database layer
- paths: `apps/server/src/db/**`, `apps/server/src/system-actions/**`
- reached by: P2, P3, P4 (through S2 to S5), P1 (through S1)
- input: the acting Staff member's ID and values from every route
- invariants:
  - I23 Every query on Ping's own tables runs in a transaction that sets `app.staff_id` for that transaction only; unset, policies return nothing. Enforced: `apps/server/src/db/index.ts` `withStaffTx`, `withAnonymousTx`.
  - I24 Every table outside Better Auth's has forced row-level security and a policy, and no app role can bypass it. Enforced: `apps/server/src/test/catalog.ts` `TABLES_WITHOUT_RLS` (a CI check).
  - I25 Every `SECURITY DEFINER` function is on an allowlist and pins its `search_path`. Enforced: `apps/server/src/test/catalog.ts` `SECURITY_DEFINER_FUNCTIONS` (a CI check).
  - I26 A system function takes the actor from `app.staff_id`, never from an argument. Enforced: `apps/server/src/system-actions/index.ts` (the rule), `apps/server/src/test/rls/` (its tests).
  - I27 Only `system-actions/` uses the `ping_system` pool. Enforced: `.dependency-cruiser.cjs` `ping-system-pool-only-in-system-actions`.
- sinks: raw SQL, system functions, the `ping_system` role

### S7 Browser app
- paths: `apps/web/src/**`, `apps/web/index.html`, `apps/server/src/security-headers.ts`
- reached by: P1, P2
- input: other people's bodies, names and filenames, URL paths and fragments, `localStorage` drafts
- invariants:
  - I28 A body renders as known React elements, never as HTML. Enforced: `apps/web/src/components/rich-text/RichTextView.tsx` `RichTextView`.
  - I29 Scripts and connections are limited to Ping's own origin, and Ping can't be framed. Enforced: `apps/server/src/security-headers.ts` `securityHeaders`.
  - I30 A draft is stored under its own Staff member's key. Enforced: `apps/web/src/lib/drafts.ts` `draftKey`.
- sinks: DOM rendering, navigation, browser storage

### S8 Public server edge and monitoring
- paths: `apps/server/src/app.ts`, `apps/server/src/index.ts`, `apps/server/src/config.ts`, `apps/server/src/sentry.ts`, `apps/server/src/sentry-tunnel.ts`, `apps/server/src/lib/errors.ts`, `apps/server/src/lib/request-bodies.ts`, `apps/server/src/lib/monitoring/**`, `packages/shared/src/sentry-scrub.ts`
- reached by: P1, P2
- input: any request, Sentry envelopes, environment settings
- invariants:
  - I31 A form-style request from another origin is refused, and API answers aren't cached. Enforced: `apps/server/src/app.ts` `csrf`, `apps/server/src/security-headers.ts` `noStoreOnApi`.
  - I32 The Sentry tunnel forwards only to Ping's own project, at a URL built from the server's settings. Enforced: `apps/server/src/sentry-tunnel.ts` `sameProject`, `envelopeUrl`.
  - I33 Bodies, cookies and email addresses are removed before anything goes to Sentry. Enforced: `packages/shared/src/sentry-scrub.ts` `scrubSentryEvent`, `redactSensitiveText`.
  - I40 A request body has 30 seconds to arrive, and one client, counted by the IP that Fly sets, can have 30 arriving at once. Adding an Attachment lifts this once it has checked the session, and limits its own body. Enforced: `apps/server/src/lib/request-bodies.ts` `limitArrivingBodies`, `liftBodyLimits`.
  - I34 Production refuses to start on local default credentials. Enforced: `apps/server/src/config.ts` `readConfig`.
- sinks: outbound requests, logs, static files

### S9 Build, deploy and operator tools
- paths: `.github/workflows/**`, `Dockerfile`, `fly.*.toml`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `renovate.json`, `scripts/**`, `apps/server/src/db/cli/**`
- reached by: P7, P6
- input: pull request code, dependencies, workflow inputs, CLI arguments
- invariants:
  - I35 Pull request CI has a read-only token and no deploy secret. Enforced: `.github/workflows/ci.yml` `permissions`.
  - I36 Prod takes only a commit on `master`'s first-parent history that passed staging when it was pushed to `master`. Enforced: `.github/workflows/promote.yml` `Pick the commit`, `Refuse unless staging passed on this commit`.
  - I37 The running app never holds the migration credential. Enforced: `apps/server/src/config.ts` `migrationDatabaseUrl` (read only by the migration and seed CLIs).
- sinks: migrations as the database owner, deploys, publishing images

### S10 Connected apps (planned, not built)
- paths: none yet. The design is `docs/spec/connected-apps.md`. The slices that build it add the paths, and where each invariant is enforced.
- reached by: P1, P5, P8
- input: OAuth requests, client documents, tokens, tool arguments
- planned invariants:
  - I45 Every call checks the token, the connection, the flags and that the Staff member is active, and refuses a token issued before the connection was made.
  - I46 A tool reads as its Staff member, in a read-only transaction, and never opens a Private channel through the Admin view.
  - I47 Whatever signs a Staff member out everywhere also ends their Connected apps, unused authorization codes included.
  - I48 Only Claude's, Claude Code's and ChatGPT's own client documents, and a client Patrick created, may ask for access. Nobody else can register one.
  - I49 Nobody is connected without seeing the connect screen, and it's recorded before the connection exists.
- sinks: issuing tokens, sending Threads to AI vendors, fetching client documents, events to PostHog

## Global invariants

- G1 Every API route has a permission matrix row or a reasoned allowlist entry. Enforced: `apps/server/src/test/route-coverage.ts` `uncoveredRoutes` (a CI check).
- G2 The browser is never trusted: every request body, parameter and query is checked by a shared schema on the server. Enforced: `apps/server/src/lib/validate.ts` `validate`.
- G3 Losing access takes effect at once, on the next request or live event. Enforced: `apps/server/src/auth/actor.ts` `findActor`, `apps/server/src/permissions/live.ts` `canReceiveLiveEvent`.
