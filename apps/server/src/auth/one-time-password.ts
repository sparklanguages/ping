// One-time passwords at sign-in (#129, ADR 0010): Better Auth's twoFactor plugin, email
// only, plus what the plugin doesn't do. Registered only when SIGN_IN_CODES=on.
//
// Facts from the plugin's source (better-auth 1.7.30), which the settings below rely on:
// - A One-time password is 6 digits. Each one allows 5 wrong guesses (`allowedAttempts`),
//   then answers TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE; a correct one is used up.
// - The sign-in challenge (the `two_factor` cookie and its verification row) lasts 10
//   minutes (`twoFactorCookieMaxAge`, 600 s by default).
// - The account lockout counts consecutive failures in the two_factor row: 10, then 15
//   minutes locked. It only works when the row exists, so every Staff member has one.
// - `totpOptions.disable` doesn't unmount the authenticator-app or backup-code routes, and
//   the plugin has no gap between sends or limit per challenge. Ping adds both.
import {
  ONE_TIME_PASSWORD_MINUTES,
  ONE_TIME_PASSWORD_SEND_GAP_SECONDS,
  ONE_TIME_PASSWORDS_PER_SIGN_IN,
} from '@ping/shared';
import type { GenericEndpointContext } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { twoFactor } from 'better-auth/plugins';
import type { Database } from '../db';
import type { Mailer } from '../lib/email';
import { oneTimePasswordEmail } from '../lib/one-time-password';
import { clientIp } from './client-ip';
import {
  giveBackOneTimePasswordSend,
  type OneTimePasswordSend,
  takeOneTimePasswordSend,
} from './queries';
import { recordSignInFailure } from './sign-in-failure';
import { type SignInTries, takeTry } from './sign-in-tries';

/** The plugin's challenge cookie, before Better Auth adds its prefix. */
const CHALLENGE_COOKIE = 'two_factor';

/** The sign-in challenge a request carries: the signed two_factor cookie's ID, or null. */
export async function challengeId(ctx: GenericEndpointContext): Promise<string | null> {
  const cookie = ctx.context.createAuthCookie(CHALLENGE_COOKIE);
  // False when the signature is wrong: no challenge either way.
  return (await ctx.getSignedCookie(cookie.name, ctx.context.secret)) || null;
}

/**
 * The plugin's routes Ping never uses: the authenticator app, backup codes, and turning
 * two-factor off or on. Each is in disabledPaths, so nobody can opt out of One-time
 * passwords with their own password.
 */
export const UNUSED_TWO_FACTOR_PATHS = [
  '/two-factor/enable',
  '/two-factor/disable',
  '/two-factor/get-totp-uri',
  '/two-factor/verify-totp',
  '/two-factor/generate-backup-codes',
  '/two-factor/verify-backup-code',
];

/** The most One-time passwords one Staff member is sent, over all their sign-ins. */
const SENDS_PER_STAFF_MEMBER = { maxPerHour: 10, maxPerDay: 20 };

/**
 * Per-IP limits on the One-time password routes, in Better Auth's database-backed limiter, so
 * a restart doesn't reset them. They only cap abuse from one address. Each Staff member has
 * limits of their own, whatever the address: SENDS_PER_STAFF_MEMBER for sends, and for wrong
 * guesses the plugin's account lockout and Ping's count of guesses (./sign-in-tries.ts).
 * Everyone on a school's network shares one public IP, so the caps leave room for a whole
 * office signing in at 9:00: 30 Staff members with a resend each, and a few typos.
 */
export const ONE_TIME_PASSWORD_RATE_LIMITS = {
  '/two-factor/send-otp': { window: 10 * 60, max: 60 },
  '/two-factor/verify-otp': { window: 10 * 60, max: 150 },
};

export function oneTimePasswordPlugin(
  database: Database,
  services: { mailer: Mailer; appUrl: string },
) {
  return twoFactor({
    totpOptions: { disable: true },
    otpOptions: {
      period: ONE_TIME_PASSWORD_MINUTES,
      // Only a hash is stored: a database read never shows a usable One-time password.
      storeOTP: 'hashed',
      // A failed send is logged by the plugin, which still answers that it was sent (the
      // known gap from #129). "Send a new one-time password" is the fallback, so the failed
      // send is given back first: a mail outage doesn't use up the sign-in's sends (#154).
      sendOTP: async ({ user, otp }, ctx) => {
        try {
          await services.mailer.send(
            oneTimePasswordEmail({ to: user.email, otp, appUrl: services.appUrl }),
          );
        } catch (error) {
          const challenge = ctx ? await challengeId(ctx) : null;
          if (challenge) {
            await giveBackOneTimePasswordSend(database.authDb, { challenge, staffId: user.id });
          }
          throw error;
        }
      },
    },
  });
}

/** The 429 for a send that came too soon or one too many. */
function sendRefused(result: Exclude<OneTimePasswordSend, { allowed: true }>): APIError {
  if (result.reason === 'wait') {
    return new APIError('TOO_MANY_REQUESTS', {
      code: 'ONE_TIME_PASSWORD_WAIT',
      message: `Wait ${result.retryAfterSeconds} seconds before sending a new one-time password.`,
      retryAfterSeconds: result.retryAfterSeconds,
    });
  }
  if (result.reason === 'staff-limit') {
    return new APIError('TOO_MANY_REQUESTS', {
      code: 'ONE_TIME_PASSWORD_STAFF_LIMIT',
      message:
        'We’ve sent you too many one-time passwords. Try again later, or reset your password to sign in now.',
    });
  }
  return new APIError('TOO_MANY_REQUESTS', {
    code: 'ONE_TIME_PASSWORD_SEND_LIMIT',
    message: 'No more one-time passwords for this sign-in. Sign in again to get a new one.',
  });
}

/** The answer for a One-time password route reached with no sign-in challenge. */
function noChallenge(): APIError {
  return new APIError('UNAUTHORIZED', {
    code: 'INVALID_TWO_FACTOR_COOKIE',
    message: 'Invalid two factor cookie',
  });
}

/** The plugin's own answer for a locked account. */
function accountLocked(): APIError {
  return new APIError('TOO_MANY_REQUESTS', {
    code: 'ACCOUNT_TEMPORARILY_LOCKED',
    message: 'Too many failed verification attempts. Please try again later.',
  });
}

/**
 * Better Auth's before hook for /two-factor/send-otp and /two-factor/verify-otp, when
 * One-time passwords are on.
 *
 * Both routes need a sign-in challenge: without one, the plugin would let a signed-in
 * session mail itself One-time passwords. A check refused for that is audited here, with
 * reason `no_challenge`, because no plugin's after hook runs once this hook throws. It
 * names the Staff member when the challenge timed out but is still stored. A send must
 * also come at least
 * ONE_TIME_PASSWORD_SEND_GAP_SECONDS after the last one for that challenge, and there are at
 * most ONE_TIME_PASSWORDS_PER_SIGN_IN, and SENDS_PER_STAFF_MEMBER over all their sign-ins. A
 * check takes one of the Staff member's guesses, which the sign-in audit settles; with none
 * left it's refused as a locked account is, and audited here with reason `locked`.
 */
export function oneTimePasswordBeforeHook(database: Database, tries: SignInTries) {
  return createAuthMiddleware(async (ctx) => {
    if (ctx.path !== '/two-factor/send-otp' && ctx.path !== '/two-factor/verify-otp') return;
    const challenge = await challengeId(ctx);
    const found = challenge
      ? await ctx.context.internalAdapter.findVerificationValue(challenge)
      : null;
    if (!challenge || !found || found.expiresAt.getTime() <= Date.now()) {
      if (ctx.path === '/two-factor/verify-otp') {
        await recordSignInFailure(database, {
          staffId: found?.value,
          ip: clientIp(ctx.request?.headers ?? ctx.headers),
          reason: 'no_challenge',
        });
      }
      throw noChallenge();
    }
    const staffId = found.value;
    if (ctx.path === '/two-factor/verify-otp') {
      // Only the route checks a One-time password, so there's always a request.
      if (ctx.request && takeTry(ctx.request, tries.guesses, staffId)) return;
      await recordSignInFailure(database, {
        staffId,
        ip: clientIp(ctx.request?.headers ?? ctx.headers),
        reason: 'locked',
      });
      throw accountLocked();
    }
    const result = await takeOneTimePasswordSend(database.authDb, {
      challenge,
      staffId,
      expiresAt: found.expiresAt,
      max: ONE_TIME_PASSWORDS_PER_SIGN_IN,
      gapMs: ONE_TIME_PASSWORD_SEND_GAP_SECONDS * 1000,
      ...SENDS_PER_STAFF_MEMBER,
      now: Date.now(),
    });
    if (!result.allowed) throw sendRefused(result);
  });
}
