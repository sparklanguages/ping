// The limits on wrong passwords and wrong One-time passwords at sign-in, counted per person
// whichever IP they come from (product.md › Sign-in). A try is taken before the password or
// One-time password is checked, and the sign-in audit settles it once the answer is known.
import { createHash } from 'node:crypto';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import type { Database } from '../db';
import { createTries, type Tries } from '../lib/tries';
import { clientIp } from './client-ip';
import { findUserIdByEmail } from './queries';
import { recordSignInFailure } from './sign-in-failure';

const MINUTE_MS = 60 * 1000;

/** The plugin's Trusted device cookie, before Better Auth adds its prefix. */
const TRUSTED_DEVICE_COOKIE = 'trust_device';

export type SignInTries = {
  /** Wrong passwords, by passwordKey(), or trustedDeviceKey() on a Trusted device. */
  passwords: Tries;
  /** Wrong One-time passwords, by Staff member. */
  guesses: Tries;
};

/**
 * 10 wrong passwords in 5 minutes: short, so nobody waits long. 10 wrong One-time passwords
 * in 15 minutes: the same numbers as the plugin's account lockout.
 */
export function createSignInTries(): SignInTries {
  return {
    passwords: createTries({ max: 10, windowMs: 5 * MINUTE_MS }),
    guesses: createTries({ max: 10, windowMs: 15 * MINUTE_MS }),
  };
}

/**
 * What wrong passwords for an email are counted under: a hash of the address, never the
 * address. It's the same whether or not anyone has the email. Lowercased, as Better Auth
 * matches emails.
 */
function passwordKey(email: string): string {
  return createHash('sha256').update(email.toLowerCase()).digest('hex');
}

const trustedDeviceKey = (staffId: string) => `trusted-device:${staffId}`;

/** Forgets a Staff member's wrong tries: they have a new password. */
export function clearSignInTries(tries: SignInTries, staff: { id: string; email: string }): void {
  tries.passwords.clear(passwordKey(staff.email));
  tries.passwords.clear(trustedDeviceKey(staff.id));
  tries.guesses.clear(staff.id);
}

/** The try each request holds while its password or One-time password is checked. */
const held = new WeakMap<object, () => void>();

/** Takes a try for the request with this Better Auth context. False when none is left. */
export function takeTry(context: object, tries: Tries, key: string): boolean {
  const giveBack = tries.take(key);
  if (giveBack) held.set(context, giveBack);
  return giveBack !== undefined;
}

/** Keeps the request's try when the answer was `wrong`, and gives it back otherwise. */
export function settleTry(context: object, wrong: boolean): void {
  if (!wrong) held.get(context)?.();
  held.delete(context);
}

/**
 * Better Auth's before hook for /sign-in/email: takes one of the email's tries, and refuses
 * even the right password when none is left. The refusal is the same for an email nobody
 * has. A device the Staff member trusts then has tries of its own, so they can still sign
 * in there.
 */
export function signInTriesBeforeHook(database: Database, tries: SignInTries) {
  return createAuthMiddleware(async (ctx) => {
    // Accepting an invite signs in from the server, with the password it has just set.
    if (!ctx.request) return;
    const email: unknown = ctx.body?.email;
    if (typeof email !== 'string') return;
    if (takeTry(ctx.context, tries.passwords, passwordKey(email))) return;

    const staffId = await findUserIdByEmail(database.authDb, email);
    const cookie = ctx.context.createAuthCookie(TRUSTED_DEVICE_COOKIE);
    // `<token>!<verification identifier>`. False when the signature is wrong.
    const signed = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
    const identifier = signed ? signed.split('!')[1] : undefined;
    if (staffId && identifier?.startsWith('trust-device-')) {
      const device = await ctx.context.internalAdapter.findVerificationValue(identifier);
      const trusted = device?.value === staffId && device.expiresAt.getTime() > Date.now();
      if (trusted && takeTry(ctx.context, tries.passwords, trustedDeviceKey(staffId))) return;
    }

    await recordSignInFailure(database, {
      staffId,
      ip: clientIp(ctx.request.headers),
      reason: 'locked',
    });
    throw new APIError('TOO_MANY_REQUESTS', {
      code: 'TOO_MANY_WRONG_PASSWORDS',
      message: 'Too many wrong passwords. Wait 5 minutes, or reset your password.',
    });
  });
}
