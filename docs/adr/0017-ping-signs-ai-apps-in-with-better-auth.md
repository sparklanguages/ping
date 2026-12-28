# Ping signs AI apps in itself, with Better Auth

**Status:** accepted, not built yet

[Connected apps](../spec/connected-apps.md) lets a Staff member's own AI app read Ping through a remote MCP server that Ping hosts. Claude, Gemini and ChatGPT all expect such a server to use OAuth: the person signs in, approves, and the AI app gets tokens. Something has to issue those tokens and decide when they stop working.

## Decision

- **Ping is the authorization server,** through Better Auth's `mcp()` and `cimd()` plugins. Better Auth already holds Ping's sign-in, so the password, the One-time password and the Deactivated check apply as they are.
- **A token stands for one Staff member.** Its subject is their ID, which goes into `withActorTx`. The permissions module and row-level security ([ADR 0002](0002-two-layer-permissions.md)) don't change and don't know an AI app is asking.
- **Reads only, twice over.** The only tools are read-only, and each runs in a read-only transaction.
- **A token is never enough by itself.** Every call also checks that the connection still exists, that the token was issued after it was made, that the flags are on and that the Staff member is active. An access token is signed and lasts an hour, so without this it would outlive a Disconnect.
- **Ping ends connections itself.** One function deletes the access tokens, refresh tokens, unused codes and consent, and everything that signs a person out everywhere calls it. Ping also enforces the 90-day limit.
- **Only known AI apps may ask.** Open registration stays off. Claude and ChatGPT are recognised by the exact address of their client document, and Gemini by a client ID and secret that Patrick creates.
- **The Admin view stays out.** Tools never open a Private channel for an Admin who isn't in it ([ADR 0015](0015-access-to-private-channels-from-outside.md)). That view depends on someone choosing to open one Channel, on the record, and an AI app could open many to answer one question.

## Consequences

- Eight more Better Auth tables without row-level security, holding tokens and a signing key. Better Auth encrypts the private key.
- `/api/mcp`, the token route and the discovery files are on the public internet, and two routes skip `csrf()`. None of them relies on a cookie.
- Better Auth's three extra packages must always match its own version, so they upgrade together.
- Better Auth's defaults are wrong for Ping in four places the build must cover: deleting a consent leaves refresh tokens working, 30 days restart at each refresh, the connect screen is skipped the second time, and any signed-in person may create clients.
- Claude is one AI app, Claude Code included, because Ping can't tell its apps apart.
- Proven with real Claude in a [prototype](https://github.com/sparklanguages/ping/tree/prototype/connected-app-sign-in/apps/server/src/prototype-connect). Gemini was only simulated, and ChatGPT wasn't tried.

## Considered options

- **A personal access token pasted into the AI app:** rejected. It would skip the connect screen and be easy to leak or share, and the AI apps' custom servers are built around OAuth.
- **A separate sign-in vendor:** rejected. It would hold Staff members' accounts beside Better Auth, and add a vendor and a cost.
- **Open client registration:** rejected. Any app could ask Staff members for access, and only the normal Gemini app, which can't connect from Spain anyway, might need it.
- **Refusing Claude Code:** rejected, because it can't be done reliably. A connector added in claude.ai appears there with no separate sign-in.

Sources: [#266](https://github.com/sparklanguages/ping/issues/266), with its [findings](https://github.com/sparklanguages/ping/blob/research/better-auth-mcp/docs/research/connected-apps-better-auth.md), [#271](https://github.com/sparklanguages/ping/issues/271) and [#273](https://github.com/sparklanguages/ping/issues/273).
