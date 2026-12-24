#!/bin/sh
# PROTOTYPE, throwaway (sparklanguages/ping#273). Runs dry-run.ts against the server run.sh started.
set -eu
cd "$(dirname "$0")/../.."
[ -f "$PROTO_DIR/url" ] && BETTER_AUTH_URL=$(cat "$PROTO_DIR/url")
export BETTER_AUTH_URL="${BETTER_AUTH_URL:-http://localhost:3273}"
export EMAIL_OUTBOX_DIR="$PROTO_DIR/outbox" PROTO_GEMINI="$PROTO_DIR/gemini.json"
set -a; . "$PROTO_DIR/secrets"; set +a
exec npx tsx src/prototype-connect/dry-run.ts
