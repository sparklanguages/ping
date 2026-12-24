// PROTOTYPE, throwaway (sparklanguages/ping#273). Shows the connection as Ping stores it, and
// moves it along: `disconnect`, `age-consent <days>`, `age-session <minutes>`, `deactivate`,
// `reactivate`, `sign-out`, `otp` (the newest One-time password).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const db = new pg.Client({
  connectionString: 'postgres://ping:ping@localhost:5432/ping_proto_connect',
});
await db.connect();
const PABLO = '00000000-0000-4000-8000-000000000004';
// Better Auth allows 20 token requests a minute, which the dry run would use up.
await db.query('delete from rate_limit');
const [action, amount] = process.argv.slice(2);
if (action === 'otp') {
  const dir = process.env.EMAIL_OUTBOX_DIR ?? '';
  const newest = readdirSync(dir).sort().at(-1);
  console.log(
    newest ? /\b\d{6}\b/.exec(readFileSync(join(dir, newest), 'utf8'))?.[0] : 'No email yet',
  );
} else {
  if (action === 'disconnect')
    for (const t of ['oauth_access_token', 'oauth_refresh_token', 'oauth_consent'])
      await db.query(`delete from ${t} where user_id = $1`, [PABLO]);
  if (action === 'age-consent')
    await db.query(`update oauth_consent set updated_at = now() - $1::interval`, [
      `${amount} days`,
    ]);
  if (action === 'age-session')
    await db.query(`update session set created_at = now() - $1::interval`, [`${amount} minutes`]);
  if (action === 'sign-out') await db.query('delete from session where user_id = $1', [PABLO]);
  if (action === 'deactivate' || action === 'reactivate')
    await db.query(
      `update staff_member set deactivated_at = ${action === 'deactivate' ? 'now()' : 'null'}, deactivated_by = ${action === 'deactivate' ? 'invited_by' : 'null'} where id = $1`,
      [PABLO],
    );
  for (const [title, query] of [
    [
      'Clients',
      'select client_id, name, token_endpoint_auth_method as auth, created_at from oauth_client',
    ],
    ['Consents', 'select client_id, scopes, resources, created_at, updated_at from oauth_consent'],
    [
      'Refresh tokens',
      `select client_id, left(authorization_code_id, 6) as approval, session_id is not null as has_session, created_at, expires_at, revoked is not null as used from oauth_refresh_token order by created_at desc limit 8`,
    ],
    ['Sessions', 'select left(id::text, 8) as id, created_at from session'],
  ] as const) {
    console.log(`\n${title}`);
    console.table((await db.query(query)).rows);
  }
}
await db.end();
