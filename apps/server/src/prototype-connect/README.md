# PROTOTYPE: signing in to Ping from an AI app

Throwaway, never merged. It answers [Does sign-in work end to end from a real AI app?](https://github.com/sparklanguages/ping/issues/273) The answer is on that issue.

Ping as the sign-in server for a remote MCP server, with Better Auth's `mcp()` and `cimd()` plugins, the connection rules from [How does a Staff member connect an AI app, and how is it switched on and off?](https://github.com/sparklanguages/ping/issues/271) and the four read-only tools from the search prototype. All data is fake and lives in the scratch database `ping_proto_connect`, which `seed.ts` wipes and rebuilds.

## Run it

Everything secret goes in `PROTO_DIR`, a folder outside the repo. `seed.ts` writes a random password and auth secret there, because the server is reachable from the internet and the normal seed password is public.

    pnpm db:up
    pnpm --filter @ping/web build
    export PROTO_DIR=<a folder outside the repo>; mkdir -p "$PROTO_DIR/outbox"
    ngrok http 3273            # in another terminal; put its https address in $PROTO_DIR/url
    cd apps/server
    PROTO_SECRETS="$PROTO_DIR/secrets" npx tsx src/prototype-connect/seed.ts
    sh src/prototype-connect/run.sh

Then, in another terminal, `npx tsx src/prototype-connect/gemini-client.ts https://example.com/callback "$(cat "$PROTO_DIR/url")/api/mcp" "$PROTO_DIR/gemini.json"` and `sh src/prototype-connect/dry-run.sh`. In Claude, add `<address>/api/mcp` as a custom connector. Without a `url` file it all runs on `http://localhost:3273`, for the dry run only.

## What is where

| File | What it is |
| --- | --- |
| `connect.ts` | The plugins, the rules (password again, 90 days, disconnect), the MCP route and the log |
| `dry-run.ts` | Plays the AI app and the browser over HTTP, using Claude's client ID |
| `state.ts` | Shows the connection as Ping stores it, and ages, disconnects or Deactivates it |
| `gemini-client.ts` | Creates a client ID and secret with no signed-in session |
| `schema.ts` | The eight tables, created by `seed.ts` rather than a migration |
| `apps/web/src/features/prototype-connect/` | The connect screen and the "Your password, again" page |

Shortcuts not to copy: "signed in again" times are kept in memory, the connect screen says "timed out" for every refusal, and nothing is written to the audit log.
