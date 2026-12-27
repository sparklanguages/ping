// Ping's own Better Auth plugin: the sign-in audit, and what a new password ends (trusted
// devices, unused links and sign-ins in progress). It is a plugin, not the `hooks.after`
// option, because Better Auth runs that option before every plugin's after hooks. Listed
// after twoFactor, it sees the plugin's answer: a correct password that still needs a
// One-time password has no session and isn't an error.
import { setTimeout } from 'node:timers/promises';
import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware, isAPIError } from 'better-auth/api';
import type { Database } from '../db';
import { clientIp } from './client-ip';
import { passwordTries } from './confirm-password';
import { challengeId } from './one-time-password';
import {
  cancelLinksAndSignIns,
  deleteTrustedDevices,
  findUserIdByEmail,
  insertAuditEvent,
} from './queries';
import { recordSignInFailure, signInFailureReason } from './sign-in-failure';
import { clearSignInTries, type SignInTries, settleTry } from './sign-in-tries';

const AUDITED_PATHS = new Set(['/sign-in/email', '/two-factor/verify-otp']);

/** Better Auth's codes for a password or One-time password that was checked and was wrong. */
const WRONG_CODES = new Set(['INVALID_EMAIL_OR_PASSWORD', 'INVALID_CODE']);

/** Whose reset a /reset-password request is, read by the before hook while the token exists. */
const resetStaff = new WeakMap<object, { id: string; email: string }>();

/**
 * Whose sign-in challenge a /two-factor/verify-otp request checks, read by the before hook:
 * a correct One-time password uses the challenge up before the session is refused (a
 * Deactivated Staff member), so the after hook can't read it then.
 */
const challengeStaffIds = new WeakMap<object, string>();

export function signInAuditPlugin(options: {
  database: Database;
  /** Whether One-time passwords are on: a session from the password alone is then a trusted device. */
  signInCodes: boolean;
  /** The tries its hooks settle, and clear when a password is reset. */
  tries: SignInTries;
}) {
  const { database, tries } = options;

  async function recordSuccess(staffId: string, ip: string | null, trustedDevice: boolean) {
    await database.withStaffTx(staffId, (tx) =>
      insertAuditEvent(tx, {
        actorId: staffId,
        kind: 'sign_in_succeeded',
        targetStaffId: staffId,
        ipAddress: ip,
        trustedDevice: trustedDevice ? true : null,
      }),
    );
  }

  return {
    id: 'ping-sign-in-audit',
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === '/reset-password',
          handler: createAuthMiddleware(async (ctx) => {
            const token: unknown = ctx.body?.token ?? ctx.query?.token;
            if (typeof token !== 'string') return;
            const found = await ctx.context.internalAdapter.findVerificationValue(
              `reset-password:${token}`,
            );
            const user = found && (await ctx.context.internalAdapter.findUserById(found.value));
            if (user) resetStaff.set(ctx.context, { id: user.id, email: user.email });
          }),
        },
        {
          matcher: (ctx) => ctx.path === '/two-factor/verify-otp',
          handler: createAuthMiddleware(async (ctx) => {
            const challenge = await challengeId(ctx);
            if (!challenge) return;
            const found = await ctx.context.internalAdapter.findVerificationValue(challenge);
            if (found) challengeStaffIds.set(ctx.context, found.value);
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => AUDITED_PATHS.has(ctx.path ?? ''),
          handler: createAuthMiddleware(async (ctx) => {
            const ip = clientIp(ctx.request?.headers ?? ctx.headers);
            const newSession = ctx.context.newSession;
            const returned = ctx.context.returned;
            const failed = isAPIError(returned);
            const code = failed ? refusalCode(returned.body) : undefined;
            if (ctx.request) settleTry(ctx.request, code !== undefined && WRONG_CODES.has(code));

            // An audit insert that fails makes the sign-in fail loudly too, even though the
            // session row exists: a sign-in with no audit record is worse than a retry.
            if (newSession && !failed) {
              // The lockout counts wrong One-time passwords in a row, so a right one ends it.
              if (ctx.path === '/two-factor/verify-otp') tries.guesses.clear(newSession.user.id);
              // A session straight from the password means a trusted device, when One-time
              // passwords are on.
              const trusted = ctx.path === '/sign-in/email' && options.signInCodes;
              await recordSuccess(newSession.user.id, ip, trusted);
              return;
            }

            if (ctx.path === '/two-factor/verify-otp') {
              await recordSignInFailure(database, {
                staffId: challengeStaffIds.get(ctx.context),
                ip,
                reason: signInFailureReason('one-time-password', code),
              });
              return;
            }

            // The right password, with a One-time password still to come: nothing yet.
            if (!failed) return;

            // Failed: record the matched Staff member's ID when there is one. Never the email.
            const email = typeof ctx.body?.email === 'string' ? ctx.body.email : '';
            const matchedId = email ? await findUserIdByEmail(database.authDb, email) : undefined;
            await recordSignInFailure(database, {
              staffId: matchedId,
              ip,
              reason: signInFailureReason('password', code),
            });
          }),
        },
        {
          // A new password forgets every trusted device: the next sign-in asks for a
          // One-time password. It also cancels their unused links and sign-ins in progress.
          // Ping deletes the rows behind them, because Better Auth leaves that to the app.
          matcher: (ctx) => ctx.path === '/reset-password',
          handler: createAuthMiddleware(async (ctx) => {
            if (isAPIError(ctx.context.returned)) return;
            const staff = resetStaff.get(ctx.context);
            if (!staff) return;
            // Better Auth has saved the password and used the link up by now, so a passing
            // database error is retried here: the person can't send the request again.
            await withRetries(() =>
              database.authDb.transaction(async (tx) => {
                await deleteTrustedDevices(tx, staff.id);
                await cancelLinksAndSignIns(tx, staff.id);
              }),
            );
            // They know this password, so wrong tries at the old one no longer count.
            passwordTries.clear(staff.id);
            clearSignInTries(tries, staff);
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}

/** Runs `work` again after each wait when it fails, then lets the last error through. */
async function withRetries(work: () => Promise<void>): Promise<void> {
  for (const waitMs of [100, 500, 2000]) {
    try {
      return await work();
    } catch {
      await setTimeout(waitMs);
    }
  }
  return work();
}

/** The code in a refusal's body, when it has one. */
function refusalCode(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null || !('code' in body)) return undefined;
  return typeof body.code === 'string' ? body.code : undefined;
}
