# Moving Ping's email from Brevo to Resend

**Status:** done in prod, 2026-12-20. Prod has sent through Resend since 2026-12-20, and Brevo's DNS records came out the same day. Both Brevo accounts were deleted, the vault cleared and the record of processing updated the same day. Only the 24-hour Sentry watch in Phase 5 is still running. Drafted 2026-12-19. The decision is [ADR 0001 › Amendment (2026-12-19)](adr/0001-portable-low-cost-eu-stack.md#amendment-2026-12-19-email-moves-from-brevo-to-resend). The reason is [#152](https://github.com/sparklanguages/ping/issues/152): Brevo adds a `List-Unsubscribe` header to every email, and only Enterprise plans can remove it.

Staging moves first and soaks for a week, while prod stays on Brevo. Prod moves only once every email type has passed on staging. Brevo is removed from code, docs, DNS and accounts only after prod has run a week on Resend. **Changed (2026-12-20):** the staging soak and prod's week were both cut short, and everything up to the DNS was done on 2026-12-20.

**What makes it safe:**

- **No code change.** The mailer speaks plain SMTP ([email.ts](../apps/server/src/lib/email.ts)), so each step is a change of `SMTP_*` secrets on one app. Rolling back means putting the Brevo values back, and they stay in the vault until the last phase.
- **Brevo and Resend can sign for the same domain at once.** Brevo's DKIM uses its own selectors and its SPF is on `ping.sparklanguages.com`. Resend's DKIM uses the `resend._domainkey` selector, and its bounce addresses use CNAMEs on the `send.` and `rsend.` subdomains. Adding Resend's records changes nothing for Brevo, so staging can send through Resend while prod sends through Brevo, both from `no-reply@ping.sparklanguages.com`.
- **The kill switch still works.** If One-time password emails stop arriving in prod, `fly secrets set SIGN_IN_CODES=off --app bypatrick-ping` lets Staff sign in with their password alone ([platform.md › Email](spec/platform.md#email)).

## Timing against the Spark cutover

The [Spark migration](spark-migration-plan.md) cutover (Phase 6, no longer waiting for January as of 2026-12-19) moves prod's SMTP from Patrick's Brevo to Spark's Brevo. That change has already been rehearsed.

**Decided (2026-12-19): prod switches to Resend after the cutover's go/no-go.** Cutover day then changes nothing it hasn't already rehearsed. Phases 1–3 below (the Resend account, DNS, and staging on Resend) can run before the cutover. The cost is one more prod secret change later, which takes a few minutes.

The alternative is to stage Resend's SMTP values instead of Brevo's at cutover step 2. That would have saved one prod change, but put one more new thing into cutover day, so it was turned down.

## Phase 0: before starting

- [x] ADR 0001's amendment is merged, with this plan in [#193](https://github.com/sparklanguages/ping/pull/193).
- [x] Doug knows about the new vendor (2026-12-19): free plan, no cost, and the email text and Staff email addresses are held in the US under Resend's DPA. A Thread in "Development of Ping" is enough.
- [x] Choose the timing (above): after the Spark cutover's go/no-go (2026-12-19).

## Phase 1: the Resend account (Patrick, 30 minutes)

- [x] Create the account with the Spark mailbox (2026-12-19). Use a passkey or email codes for two-step sign-in, not an authenticator app (Spark plan, Phase 0). Save the login and recovery codes in the Spark vault.
- [x] Accept Resend's DPA in Spark's name, and save a copy with the others (2026-12-19).
- [x] Add Patrick's own address as a second recipient for account and billing alerts (2026-12-19).
- [x] Add the domain `ping.sparklanguages.com` (2026-12-19): region Ireland (`eu-west-1`), custom Return-Path `send`, no tracking subdomain, and open and click tracking **off**. Ping wants neither.
- [x] Create two API keys with **sending access** only, restricted to that domain: `ping-staging` and `ping-prod`. Save both in the vault. Resend shows a key only once. Done 2026-12-19.
- [x] Note the exact DNS records Resend lists for the domain. Phase 2 adds them as they are (2026-12-19).

## Phase 2: DNS, sitting 1 (Patrick, with a code from Doug, 20 minutes)

Done 2026-12-19: the zone was screenshotted first, the three records were added, public DNS shows them alongside Brevo's unchanged records, and Resend verified the domain (8:44 PM).

WordPress.com holds `sparklanguages.com`, including Spark's website and email. Screenshot or export the records first. Then **only add** records: change and delete nothing.

- [x] Add Resend's three records, as its dashboard listed them on 2026-12-19. The names are relative to `sparklanguages.com`, and none of them existed before:
  - TXT `resend._domainkey.ping`: the DKIM key (`p=MIGfMA0…QIDAQAB`), copied from the dashboard;
  - CNAME `send.ping` to `send.forge.rmta.net`, which carries an SPF (`include:_spf.forge.rmta.net`) and a bounce MX;
  - CNAME `rsend.ping` to `rsend-euw1.forge.rmta.net`: the Return-Path staging's mail actually used, and where its SPF passes (Amazon SES in `eu-west-1`).
- [x] Leave Brevo's DKIM CNAMEs, its code TXT, the SPF on `ping` and the DMARC record exactly as they are.
- [x] Check through public DNS (`dig TXT resend._domainkey.ping.sparklanguages.com`, `dig CNAME send.ping.sparklanguages.com`, `dig CNAME rsend.ping.sparklanguages.com`), then press Verify in Resend until the domain shows as verified.
- [x] Send a test from prod (an invite to yourself, or a One-time password in a private window) and check that it still lands in the inbox with DKIM passing. Prod is still on Brevo, so this shows that nothing broke. Done 2026-12-19: prod mail still arrives.

## Phase 3: staging on Resend (Patrick, with Claude, then a week's soak)

- [x] Confirm that staging's Brevo SMTP values are in the vault (`ping-staging`, saved 2026-12-18). They are the rollback.
- [x] Set staging's secrets (2026-12-19). This restarts staging. `EMAIL_FROM` and `EMAIL_ALLOWLIST` stay as they are.

  ```bash
  fly secrets set --app bypatrick-ping-staging SMTP_HOST=smtp.resend.com SMTP_PORT=587 SMTP_USER=resend SMTP_PASSWORD='<Resend ping-staging key>'
  ```

- [x] ~~Send every email type from `staging.ping.sparklanguages.com` to one `@sparklanguages.com` inbox and one Gmail inbox: an invite, a Resend of that invite, a password reset, an email change (the link goes to the new address), and a One-time password (sign in from a private window). Each one must land in the inbox, not spam or quarantine, and its link must work.~~ Skipped for the resend, reset and email change (2026-12-19): they use the same mailer and SMTP connection as the invite.
- [x] Check each email in Gmail › Show original. The invite (to Gmail and to `spark@sparklanguages.com`) and the One-time password (to Gmail) passed every item below on 2026-12-19, all in the inbox. The other email types were skipped (2026-12-20): they go through the same mailer and SMTP connection:
  - **no `List-Unsubscribe` header**, which is what #152 needs;
  - DKIM passes with `d=ping.sparklanguages.com`;
  - SPF passes, on `rsend.ping.sparklanguages.com`;
  - DMARC passes;
  - the `OTP-Token` header is still there on the One-time password email;
  - the subject starts with `[Staging]`, the sender is `Ping <no-reply@ping.sparklanguages.com>` and there is no Reply-To.
- [x] Send a staging invite to mail-tester.com: it should score at least 9/10. Brevo scored 8.3 because of its tracking pixels. Resend scored 10/10 (2026-12-19).
- [x] ~~Check that an address not on `EMAIL_ALLOWLIST` is still held.~~ Skipped (2026-12-19): the allowlist is checked before SMTP, so the provider can't affect it.
- [x] ~~Check the failure path.~~ Skipped (2026-12-19): every SMTP error becomes "Email not sent" and a Sentry report whatever the provider, and `routes.int.test.ts` covers it.
- [x] Check #152 itself: open the One-time password email in Gmail's iOS app and see whether "Copy code" appears. Record the result on #152 either way. The switch is worth it for the header alone. Result (2026-12-19): no "Copy code" button, even without `List-Unsubscribe`.
- [x] Try wording that names a code ([#194](https://github.com/sparklanguages/ping/pull/194), merged 2026-12-19): the subject "Your Ping sign-in code" and the line "Use this code to sign in to Ping." Result (2026-12-19): still no "Copy code" in Gmail. The wording stays anyway. The next things to try are a sentence before the code and the code in the subject, as in a Spotify login email that does get the button.
- [x] ~~**Soak for a week.** Use staging as normal, and look at Resend's dashboard for bounces, complaints and the daily count. The free plan allows 100 a day, and staging and prod share it.~~ Cut short (2026-12-20): prod sends little mail, Brevo's values stay in the vault for a rollback in minutes, and the kill switch covers sign-in codes. Phase 6 still watches prod for a week.

**Rollback:** set staging's Brevo values back from the vault with `fly secrets set`.

## Phase 4: the code and docs PR (Claude session, opened 2026-12-20, merged at Phase 5)

There's no behaviour change, so the PR can wait, green, until prod switches. Merging it earlier would make the docs describe Resend while prod still sends through Brevo.

- [x] Code and config:
  - [email.ts](../apps/server/src/lib/email.ts) header comment: "(Resend in staging and prod)";
  - `.env.example`: the example `SMTP_HOST=smtp.resend.com` and `SMTP_USER=resend`;
  - [config.test.ts](../apps/server/src/config.test.ts): Resend-shaped values in the SMTP fixtures (`smtp.resend.com`, `resend`, `re_test_key`), so `git grep -i brevo` comes back empty in `apps/`;
  - `.github/pull_request_template.md`: "email/R2/Brevo config change" becomes "email/R2 config change".
- [x] Docs:
  - [platform.md](spec/platform.md): Stack ("starting with Brevo"), Email (the account, the DNS list, staging, the deliverability bar), the secrets list, Cost ("R2, Resend, Better Stack, Sentry: free plans") and GDPR (the DPA list, and Resend's data held in the US);
  - [product.md](spec/product.md): "sent inline over SMTP (Resend)";
  - [go-live.md](spec/go-live.md): Resend instead of Brevo in both DPA lists, and Resend in the record of processing;
  - [deploy-runbook.md](deploy-runbook.md): the `SMTP_*` row and both `fly secrets set` examples;
  - `README.md`: the `SMTP_*` row;
  - [x] [spark-migration-plan.md](spark-migration-plan.md): notes pointing here, in its status, its Brevo section, staging's secrets, cutover step 2 and Phase 7. Its cutover stays on Brevo. Done 2026-12-19.
- [x] `pnpm check` is green, and `git grep -i brevo` leaves only the ADR, the two migration plans, #152's history and platform.md's note on Brevo's DNS records, which stay until Phase 7.

## Phase 5: prod on Resend (Patrick, a quiet 30 minutes)

Do this at a quiet time, with Staff told only if something goes wrong. Have the kill switch command ready.

- [x] ~~Confirm that prod's current SMTP values are in the vault (`ping-prod`).~~ Moot: Brevo was removed the same day.
- [x] Set prod's secrets (2026-12-20). This restarts the one Machine: a few seconds of downtime, and nobody is signed out.

  ```bash
  fly secrets set --app bypatrick-ping SMTP_HOST=smtp.resend.com SMTP_PORT=587 SMTP_USER=resend SMTP_PASSWORD='<Resend ping-prod key>'
  ```

- [x] Check `/healthz`, then sign in on `ping.sparklanguages.com` from a private window with a One-time password. **If it doesn't arrive within a few minutes**, set the kill switch first and work out why afterwards:

  ```bash
  fly secrets set SIGN_IN_CODES=off --app bypatrick-ping
  ```

- [x] Send yourself a password reset, and an invite to an address you own, then cancel the invite. Check the headers as in Phase 3, without `[Staging]`. Done 2026-12-20: the One-time password email had no `List-Unsubscribe`, DKIM passed with `d=ping.sparklanguages.com`, SPF on `rsend.ping`, DMARC passed, and `OTP-Token` was there.
- [x] Merge the Phase 4 PR ([#203](https://github.com/sparklanguages/ping/pull/203), 2026-12-20). Its staging deploy and the next Promote change nothing about email.
- [ ] Watch Sentry for email failures for 24 hours. Overlaps Phase 7, since Phase 6 was skipped.

**Rollback:** set prod's Brevo values back from the vault with `fly secrets set --app bypatrick-ping`, then revert the Phase 4 PR. Brevo's DNS records are still in place, so its mail keeps passing DKIM.

## Phase 6: a week on Resend

Skipped (2026-12-20): Brevo was removed the same day prod moved, so the rollback described in Phase 5 no longer applies. If Resend fails now, set `SIGN_IN_CODES=off` first, then re-add a provider's DNS records and SMTP key.

- [x] ~~No email failures in Sentry, no bounces or complaints in Resend's dashboard, and the daily count well under 100.~~
- [x] ~~DMARC reports, in the Spark mailbox, show Resend's mail passing DKIM and SPF, and nothing failing that matters.~~
- [x] Go/no-go for removing Brevo: go (2026-12-20). After this point, rolling back means re-adding Brevo's DNS records and a new SMTP key.

## Phase 7: remove Brevo (Patrick, with a code from Doug)

### DNS, sitting 2

Screenshot or export first. Change only Ping's records on `ping.sparklanguages.com`, and nothing else in Spark's zone.

- [x] Delete Brevo's DKIM CNAMEs (Brevo's `._domainkey.ping` selectors) and the Brevo code TXT on `ping`.
- [x] Replace the SPF on `ping`, `v=spf1 include:spf.brevo.com ~all`, with `v=spf1 -all`. Nothing sends with `ping.sparklanguages.com` itself as its bounce domain any more: Resend uses `rsend.ping`, and DMARC's relaxed alignment accepts it.
- [x] Remove Brevo's address from the DMARC `rua`, so reports go only to the Spark mailbox. This is also a good moment for the Spark plan's later visit, moving DMARC to `p=quarantine`, if go-live has been a few weeks ago. It saves a code from Doug. DMARC stays at `p=none` for now, because go-live was too recent.
- [x] Check through public DNS. Then send a One-time password from prod and check that DKIM, SPF and DMARC still pass in Show original. Done 2026-12-20: `ping` has only `v=spf1 -all`, the `brevo1` and `brevo2` selectors are gone, DMARC reports only to `spark@sparklanguages.com`, and the email passed all three.

### Accounts and secrets

- [x] In Spark's Brevo account, revoke the SMTP keys `ping-prod` and `ping-staging`, remove the sender and the domain, and delete the account. Done 2026-12-20.
- [x] Patrick's personal Brevo: remove the `ping.bypatrick.app` sender (Spark plan, Phase 7). Delete the account if nothing else uses it. The account was deleted on 2026-12-20.
- [x] Vault: delete the Brevo logins, the SMTP keys and the rollback values saved in Phases 3 and 5. Keep the Resend entries. Done 2026-12-20.
- [x] Record Brevo as no longer a processor wherever Spark keeps its record of processing. Done 2026-12-20.

### Repo

- [x] A small PR: mark this plan done (status and checkboxes), and make sure platform.md's DNS list matches what's now in the zone.
- [x] Close #152 with what was tried and whether "Copy code" appeared.

## What could go wrong

- **The daily cap.** 100 emails a day across staging and prod. A rollout day that invites all 20 Staff sends about 40 emails (invites plus first One-time passwords), so it fits. Above the cap Resend refuses mail: invites show "Email not sent, Resend", and One-time passwords fail, which is what the kill switch is for. If it's ever close, Resend's paid plan lifts the cap.
- **Resend still adds `List-Unsubscribe` over SMTP.** Phase 3 catches this before prod. If it happens, stop, keep prod on Brevo, and reconsider Postmark, whose transactional streams are documented to carry no unsubscribe headers.
- **Resend changes its DNS records later.** Add what its dashboard shows, and update platform.md to match.
