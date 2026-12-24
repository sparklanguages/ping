#!/bin/sh
# PROTOTYPE, throwaway (sparklanguages/ping#273). Starts the built web app and the server on one
# port, against the scratch database. PROTO_DIR holds the secrets, log and emails, outside the repo.
set -eu
cd "$(dirname "$0")/../.."
: "${PROTO_DIR:?}"
[ -f "$PROTO_DIR/url" ] && BETTER_AUTH_URL=$(cat "$PROTO_DIR/url")
export BETTER_AUTH_URL="${BETTER_AUTH_URL:-http://localhost:3273}"
set -a; . "$PROTO_DIR/secrets"; set +a
export PORT=3273 PING_ENVIRONMENT=local SIGN_IN_CODES=on
export SMTP_HOST= SMTP_USER= SMTP_PASSWORD= SENTRY_DSN= BETTER_AUTH_TRUSTED_ORIGINS="$BETTER_AUTH_URL"
export EMAIL_OUTBOX_DIR="$PROTO_DIR/outbox" PROTO_LOG="$PROTO_DIR/connect.jsonl"
export DATABASE_URL=postgres://ping_app:ping_app@localhost:6432/ping_proto_connect
export SYSTEM_DATABASE_URL=postgres://ping_system:ping_system@localhost:6432/ping_proto_connect
exec npx tsx src/index.ts
