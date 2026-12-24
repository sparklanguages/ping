// PROTOTYPE, throwaway (sparklanguages/ping#273). #271 wants a command that creates Gemini's
// client ID and secret. Better Auth's adminCreateOAuthClient needs a signed-in session, so this
// writes the two rows itself, with the secret hashed as the plugin hashes it.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import pg from 'pg';

const [redirectUri, resource, out] = process.argv.slice(2);
if (!redirectUri || !resource || !out) throw new Error('redirect address, resource, output file');
const db = new pg.Client({
  connectionString: 'postgres://ping:ping@localhost:5432/ping_proto_connect',
});
await db.connect();
const clientId = randomUUID();
const secret = randomBytes(32).toString('base64url');
await db.query(
  `insert into oauth_client (client_id, client_secret, name, redirect_uris, grant_types, response_types,
     token_endpoint_auth_method, require_pkce, scopes, created_at, updated_at)
   values ($1, $2, 'Gemini (simulated)', $3, '{authorization_code,refresh_token}', '{code}',
     'client_secret_post', true, '{ping:read,offline_access}', now(), now())`,
  [clientId, createHash('sha256').update(secret).digest('base64url'), [redirectUri]],
);
await db.query(
  'insert into oauth_client_resource (client_id, resource_id, created_at) values ($1, $2, now())',
  [clientId, resource],
);
await db.end();
writeFileSync(out, JSON.stringify({ clientId, secret, redirectUri }), { mode: 0o600 });
console.log(`Created ${clientId}`);
