# Can Better Auth authorize AI apps to read Ping?

Research for [#266](https://github.com/sparklanguages/ping/issues/266), part of the map in [#263](https://github.com/sparklanguages/ping/issues/263). Checked on 2026-12-23 against Better Auth 1.7.31, Hono 4.13.27 and Ping at commit `4c56369`.

An **AI app** is Claude, Gemini or ChatGPT. A **Connected app** is an AI app a Staff member has linked to Ping.

## Short answer

**Yes for Claude and ChatGPT. For Gemini, it depends on the product: probably yes for Gemini Enterprise, and probably not for the ordinary Gemini app today.** This comes from reading source and vendor docs. Nothing was run end to end.

- Better Auth publishes `@better-auth/mcp`, `@better-auth/oauth-provider` and `@better-auth/cimd` at 1.7.31, matching Ping's pin. Together they make Ping the OAuth authorization server. The MCP protocol itself needs a separate package, `@modelcontextprotocol/server`.
- **Claude and ChatGPT** can identify themselves with a Client ID Metadata Document (CIMD), so Ping doesn't need open client registration.
- **Gemini Enterprise**, a separate Google product, needs a client ID and secret that Ping issues in advance. Better Auth supports that.
- **The ordinary Gemini app** limits custom apps to people in the US with a personal Google Account. Google says [work and school accounts aren't supported yet][gem-help], so having Gemini through a Google Workspace account isn't enough. Better Auth can't change that. See [#264](https://github.com/sparklanguages/ping/issues/264) and [#268](https://github.com/sparklanguages/ping/issues/268).
- A verified token carries the Staff member's ID. Put it where `withActorTx` already looks, and the permissions module and row-level security apply unchanged. A Deactivated Staff member is refused on the next call.
- **Ping must change one thing first:** its `csrf()` check would refuse the AI apps' token requests with a 403. Two paths need an exemption.
- **Ping must build one thing itself:** a proper disconnect. Better Auth's own "delete consent" leaves the refresh tokens working.

## How to read the sources

Claims with a file and line number come from reading that code directly. I read most of the linked vendor documentation through a tool that summarises, so check the page before relying on a detail. The line numbers refer to these files.

| Short name | File |
| --- | --- |
| OP | [`@better-auth/oauth-provider@1.7.31/dist/authorize-J-KKLn2h.mjs`](https://unpkg.com/@better-auth/oauth-provider@1.7.31/dist/authorize-J-KKLn2h.mjs) |
| RC | [`@better-auth/oauth-provider@1.7.31/dist/resource-challenge-xa9f4kTL.mjs`](https://unpkg.com/@better-auth/oauth-provider@1.7.31/dist/resource-challenge-xa9f4kTL.mjs) |
| MCP | [`@better-auth/mcp@1.7.31/dist/index.mjs`](https://unpkg.com/@better-auth/mcp@1.7.31/dist/index.mjs) |
| CIMD | [`@better-auth/cimd@1.7.31/dist/index.mjs`](https://unpkg.com/@better-auth/cimd@1.7.31/dist/index.mjs) and [`index.d.mts`](https://unpkg.com/@better-auth/cimd@1.7.31/dist/index.d.mts) |
| BA | [`better-auth@1.7.31/dist/`](https://unpkg.com/browse/better-auth@1.7.31/dist/) |
| Hono | [`hono@4.13.27/dist/middleware/csrf/index.js`](https://unpkg.com/hono@4.13.27/dist/middleware/csrf/index.js) |
| SDK | [`@modelcontextprotocol/server@2.3.1/dist/createMcpHandler-D4NN8WsG.d.mts`](https://unpkg.com/@modelcontextprotocol/server@2.3.1/dist/createMcpHandler-D4NN8WsG.d.mts) |
| Ping | paths in this repo at [`4c56369`](https://github.com/sparklanguages/ping/tree/4c56369) |

## Fit with each AI app

| | Claude | ChatGPT | Gemini Enterprise (separate product) | Ordinary Gemini app |
| --- | --- | --- | --- | --- |
| **Ways to register** | CIMD, DCR, or your own client ID ([docs][claude-auth]) | CIMD preferred, DCR, or predefined ([docs][openai-auth]) | Client ID **and secret**, issued in advance ([docs][gem-team]) | DCR, or a client ID and secret typed in ([docs][gem-dev]) |
| **Better Auth supports it** | Yes | Yes | Yes | Yes, but see the conflicts below |
| **Redirect address** | `https://claude.ai/api/mcp/auth_callback` ([document][claude-cimd]); Claude Code uses localhost ([document][claude-code-cimd]) | `https://chatgpt.com/connector_platform_oauth_redirect` ([document][openai-cimd]) | `https://vertexaisearch.cloud.google.com/oauth-redirect` ([docs][gem-team]) | Several Google `oauth-redirect` addresses ([docs][gem-oauth]) |
| **PKCE (Better Auth requires it by default, RC 1040-1049)** | Always S256 | Always S256 | Optional, so an admin must turn it on | Supported |
| **Sends `resource`** | Yes | Yes | Not documented. An admin may be able to add it (see Risks) | Not documented |
| **Refresh tokens** | Yes | Yes | **Required**: setup fails without one, so allow `offline_access` | Wants the same token back each time. Better Auth replaces it |
| **Who can use it** | See [#264](https://github.com/sparklanguages/ping/issues/264) | See [#264](https://github.com/sparklanguages/ping/issues/264) | An admin adds it for the organisation | 18 or over, in the US, personal Google Account, English only. **No work or school accounts** ([docs][gem-help]) |
| **Verdict** | **Fits** | **Fits** | **Probably fits; test it** | **Probably not today** |

Registration terms: **CIMD** means the AI app's client ID is a web address, and Ping fetches a small file there to learn who it is. **DCR** (Dynamic Client Registration) means any app can register itself. **Preregistered** means Ping creates the client in advance. The MCP specification prefers preregistered, then CIMD, then DCR, which it now calls deprecated ([spec][mcp-reg]).

I fetched the live CIMD files for Claude, Claude Code and ChatGPT. Claude's and ChatGPT's list a grant type Better Auth doesn't offer. Better Auth accepts that as long as one grant matches (OP 5215-5223, 5434) and drops fields it doesn't know (CIMD 92).

## Fit with Ping

| Area | Finding | Work needed |
| --- | --- | --- |
| **Packages** | All three accept `better-auth ^1.7.31` as a peer ([mcp][npm-mcp], [oauth-provider][npm-op], [cimd][npm-cimd]). `mcp()` wraps `oauthProvider()`, so don't register both (MCP 180-188). It also needs Better Auth's `jwt()` plugin | Upgrade all of them together |
| **Endpoints** | `/oauth2/authorize`, `/token`, `/revoke`, `/consent`, `/introspect`, `/userinfo`, client management and others, all under `/api/auth`. Ping already sends GET and POST there to Better Auth (`apps/server/src/app.ts:219`) | Turn off the ones Ping doesn't use with `disabledPaths`. Keep `/oauth2/consent`, `/oauth2/continue` and `/oauth2/public-client`, which the consent flow uses |
| **Client management** | By default any signed-in Staff member may create OAuth clients (OP 3915-3926) | Set `clientPrivileges` to active Admins only, and disable the HTTP routes |
| **Discovery files** | Better Auth serves `/.well-known/oauth-protected-resource`, the same path plus the MCP path (MCP 190-214), and `/.well-known/oauth-authorization-server/api/auth` (OP 7402-7436) | Route these to Better Auth before the web app's catch-all, which would answer them with `index.html` (`app.ts:242-246`) |
| **`csrf()`** | Hono refuses a form-encoded POST with no `Origin` header (Hono 96-101). AI apps send token requests that way, server to server | Exempt exactly `/api/auth/oauth2/token` and `/api/auth/oauth2/revoke`. Neither relies on a cookie. JSON posts to the MCP route pass, but a DELETE there with no `Origin` would be refused |
| **CSP** | Consent works through `fetch` and a page change, so `form-action 'self'` isn't in the way (`apps/server/src/security-headers.ts:12-24`) | Show the AI app's name and address as text. Its logo won't load |
| **Pop-ups** | Hono's defaults send `Cross-Origin-Opener-Policy: same-origin`. Claude's docs describe sign-in in a [pop-up][claude-lazy] | Unknown whether this breaks the pop-up. Test it |
| **`no-store`** | Applies to everything under `/api/` (`security-headers.ts:33-36`) | None if MCP lives at `/api/mcp` |
| **Errors** | Ping's `UnauthenticatedError` becomes a JSON 401 without the `WWW-Authenticate` header (`app.ts:201-208`). Claude starts sign-in only on a 401 with that header ([docs][claude-lazy]) | Check the token, the Staff member and the consent in middleware, before the MCP package runs |
| **Route coverage** | Every route needs a permission-matrix row or an allowlist entry (`apps/server/src/test/route-coverage.ts`) | Matrix rows for `/api/mcp`; allowlist entries for `/.well-known/*`, listed under "Permission changes" in the PR |
| **Import rules** | One server feature can't import another (`.dependency-cruiser.cjs:42`) | Move reads the MCP tools share with Channels, Threads and search out of `features/` |
| **Tables** | Eight new ones: `oauthClient`, `oauthResource`, `oauthClientResource`, `oauthRefreshToken`, `oauthAccessToken`, `oauthConsent`, `oauthClientAssertion` (OP 3955-4470) and `jwks` | A migration, the Drizzle schema map (`apps/server/src/auth/index.ts:110-120`), and the no-RLS list (`apps/server/src/test/catalog.ts:12-19`, `docs/spec/permissions.md:141`) |
| **Database roles** | Better Auth connects as `ping_app` | Grant `ping_app` the eight tables. `ping_system` and `ping_reader` need nothing |
| **On/off switch** | `SIGN_IN_CODES` already registers a plugin only when it's on (`auth/index.ts:177-183`) | Copy it. Off means no plugins, no MCP route and no discovery files |

## Sign-in with a One-time password

**From the source, it carries through. It needs a test, because Better Auth's docs don't describe this combination.**

1. The AI app opens `/oauth2/authorize`. With no session, Better Auth sends the person to Ping's sign-in page with a signed copy of the request in the address (OP 8966-8990).
2. Ping shows sign-in at any address when signed out, so the signed request stays put (`apps/web/src/App.tsx:112-117`).
3. Better Auth's `oauthProviderClient()` browser plugin adds that request to each sign-in call. The server checks its signature (OP 7627-7651).
4. When a call sets a real session cookie, the server resumes the request (OP 7653-7676). After the password step alone, the two-factor plugin has cleared the cookie, so nothing resumes. The One-time password step sets it, and the flow continues. A Trusted device continues straight after the password.
5. Better Auth sends the person to Ping's consent page, then back to the AI app.

This has three conditions:

- **Plugin order matters.** List `mcp()` after the One-time password plugin and the sign-in audit.
- **There's a 10-minute limit.** The signed request lasts 600 seconds (OP 7375-7395, 8966-8990). After that, calls from that page fail, so it needs a "Start again from your AI app" message.
- **"Forgot password?" loses the request.** The person has to start again from the AI app.

## From token to Staff member

`requireMcpAuth()` checks the token's signature, issuer, audience, expiry and scope (MCP 236-263). The token's `sub` is the Better Auth user ID, which is the Staff member's ID.

Middleware then does what `signedIn` does today (`apps/server/src/auth/actor.ts:24-31`):

```ts
c.set('session', { staffId: claims.sub });
```

`withActorTx` opens a transaction as that Staff member, reads their role, and refuses anyone Deactivated or unknown (`actor.ts:45-54`). Everything after that is unchanged.

`requireMcpAuth()` **doesn't** check that the Staff member is still active, still has a session, or still consents. Ping's middleware must check the first and last on every request.

## Tokens and disconnecting

| | Better Auth's default | Source |
| --- | --- | --- |
| Authorization code | 10 minutes | OP 7375-7395 |
| Access token | 1 hour, a signed JWT when the request names the MCP address as its `resource` | OP 7375-7395, 797-806 |
| Refresh token | 30 days, restarted at each use | OP 7375-7395, 1908-1916 |
| Replaced refresh token | Accepted for 30 more seconds. Used later, it ends that person's whole connection to the AI app | MCP 181; OP 1795-1826 |
| Scopes | `openid`, `profile`, `email`, `offline_access`. Ping can set its own, such as `ping:read` | OP 7322-7327 |
| Signing keys | Private keys are encrypted in the database | BA `plugins/jwt/utils.mjs:51-56` |

What ends access, if Ping adds nothing:

- **Revoking a refresh token** works (OP 7194-7241).
- **Revoking an access token** doesn't. It lasts until it expires (OP 7128-7152).
- **Deleting the consent** removes only the consent. The AI app keeps refreshing (OP 6716-6737).
- **Signing out or a password reset** doesn't end access granted with `offline_access` (RC 440-466).
- **Deactivating** blocks every read, but the refresh token stays. Within its 30 days it would work again if the Staff member is reactivated.

## Recommended shape

1. **Put it behind a switch**, off by default, like `SIGN_IN_CODES`.
2. **Register three plugins** after the sign-in audit:
   - `jwt({ disableSettingJwtHeader: true })`, with `/token` in `disabledPaths`, as [Better Auth advises][ba-op].
   - `mcp()` with resource `https://<host>/api/mcp`, scopes `ping:read` and `offline_access`, a short access token life, and `clientPrivileges` for active Admins only.
   - `cimd()` with the `mcp-2026-07-28` profile, its Node fetcher, and `isMetadataDocumentUrlAllowed` limited to Claude's and ChatGPT's addresses (CIMD `index.d.mts:167`).
3. **Leave DCR off.** It's off by default (OP 5360-5372), and only the ordinary Gemini app might need it.
4. **Create the Gemini Enterprise client from an Admin-only action.** `adminCreateOAuthClient` needs a signed-in session, even when called on the server (OP 5817-5820). Ask for the `refresh_token` grant, because the default is `authorization_code` only (OP 5193). `mcp()` links the client to the MCP address automatically (MCP 187; OP 5316-5331, 5677-5707). The secret is shown once and belongs in Google's admin console, never in the repo.
5. **Serve MCP at `/api/mcp`** with `@modelcontextprotocol/server` v2. Keep its default `legacy: 'stateless'`, which serves older AI apps as well as the 2026-07-28 protocol (SDK 3923-3947). Route GET and DELETE to it too, so they get its 405. DELETE also needs the `csrf()` exemption, or it gets Ping's 403.
6. **Check three things before the MCP package runs:** a valid token, an active Staff member, and a consent that still exists. Any failure answers 401 with `WWW-Authenticate`. Never use `skipConsent`, because it leaves no consent to check.
7. **Run each tool through `withActorTx`**, ideally in a read-only transaction. The scope alone doesn't stop a write.
8. **Add a consent page** showing the AI app's name, its web address, what it can read, and Allow and Cancel.
9. **Write one disconnect helper** that deletes the Staff member's access tokens, refresh tokens and consents. Use it for Disconnect and for Deactivation.

## Risks

- **Gemini Enterprise may not name the resource.** Without `resource`, Better Auth issues an opaque token (OP 797-806), which `requireMcpAuth()` refuses. Google's "Authorization URL Parameters" field might carry `&resource=…`, and the token step then reuses that value (OP 2287-2288). Read in source, not tested.
- **The ordinary Gemini app conflicts with Better Auth in two ways.** Google's [OAuth guide][gem-oauth] asks for a registration endpoint even where CIMD is supported, though its [help page][gem-help] allows typed credentials. It also asks for the same refresh token back each time, and Better Auth always replaces it. Typed credentials would also mean sharing one client secret with every Staff member who uses it.
- **Rate limits are per IP address** (OP 8431-8466): 20 token requests a minute, for example. An AI app's servers may call from a few shared addresses, so everyone at Spark using that app could share one allowance. The plugin's `rateLimit` option can raise it.
- **Slow starts.** Claude allows [10 seconds][claude-auth] for discovery and token requests. The database may need to wake first.
- **CIMD makes Ping fetch outside addresses.** The Node fetcher allows only public HTTPS addresses and no redirects. Keep the allowlist as well. ChatGPT's signing keys are a second fetch, which the allowlist doesn't cover. By default Better Auth refuses keys hosted on a different origin from the client ID (CIMD `index.d.mts:175-185`).
- **`oauthClientAssertion` grows forever.** Better Auth doesn't clear expired rows (OP 4463). ChatGPT adds one each time it signs a token request, so Ping needs a clean-up.

## Unknowns

- What Gemini Enterprise's Business edition supports. I read Google's [admin page][gem-team] and [setup page][gem-setup], but not the [Business page][gem-business].
- Whether the whole flow works: authorize, password, One-time password, consent, token, tool call.
- Whether either Gemini product sends `resource`.
- Whether the ordinary Gemini app accepts a replaced refresh token.
- Whether each AI app uses a pop-up or a full page, and whether `Cross-Origin-Opener-Policy` gets in the way.
- Which MCP protocol versions ChatGPT and Gemini speak. A search result says Claude's 2026-07-28 support is [still rolling out][claude-mcp]; I didn't open that page.

## Questions this raises

1. **A small spike.** Can one Staff member connect Claude to a staging Ping with fake data, including a One-time password? This would settle most of the unknowns. Repeat it with Gemini Enterprise only if [#268](https://github.com/sparklanguages/ping/issues/268) confirms access.
2. **For [#271](https://github.com/sparklanguages/ping/issues/271): what ends a connection?** Deactivation and Disconnect should. Should a password reset, an email change or signing out everywhere?
3. **For [#271](https://github.com/sparklanguages/ping/issues/271): how long should a connection last** without the Staff member approving it again? The default can run forever if used at least every 30 days. A Ping session lasts 7 days.
4. **For [#271](https://github.com/sparklanguages/ping/issues/271): should connecting ask for the password again?** Ping now does this for actions that change who can get in ([ADR 0004](../adr/0004-rls-roles-and-staff-member-table.md)).
5. **Is the ordinary Gemini app out of scope for now?** If so, DCR can stay off for good.

[claude-auth]: https://claude.com/docs/connectors/building/authentication
[claude-lazy]: https://claude.com/docs/connectors/building/lazy-authentication
[claude-cimd]: https://claude.ai/oauth/mcp-oauth-client-metadata
[claude-code-cimd]: https://claude.ai/oauth/claude-code-client-metadata
[claude-mcp]: https://claude.com/resources/articles/bringing-mcp-2026-07-28-to-claude
[openai-auth]: https://developers.openai.com/plugins/build/auth.md
[openai-cimd]: https://chatgpt.com/oauth/client.json
[gem-team]: https://docs.cloud.google.com/gemini-enterprise/client/team/admin/custom-mcp-server
[gem-setup]: https://docs.cloud.google.com/gemini/enterprise/docs/connectors/custom-mcp-server/set-up-custom-mcp-server
[gem-business]: https://support.google.com/g/answer/17106276
[gem-help]: https://support.google.com/gemini/answer/17209137
[gem-dev]: https://developers.google.com/connected-apps/mcp/dev-mode/usage
[gem-oauth]: https://developers.google.com/connected-apps/mcp/oauth
[mcp-reg]: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration
[ba-op]: https://better-auth.com/docs/plugins/oauth-provider
[npm-mcp]: https://www.npmjs.com/package/@better-auth/mcp/v/1.7.31
[npm-op]: https://www.npmjs.com/package/@better-auth/oauth-provider/v/1.7.31
[npm-cimd]: https://www.npmjs.com/package/@better-auth/cimd/v/1.7.31
