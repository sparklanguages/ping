// Asking a signed-in Staff member for their password again, before an action that changes
// who can get into Ping (product.md › Your password, again). The password travels in the
// action's own request, so there is no "confirmed" state to keep.
import { PASSWORD_MESSAGES } from '@ping/shared';
import { isAPIError } from 'better-auth/api';
import type { Context } from 'hono';
import type { Database } from '../db';
import { TooManyRequestsError, UnauthenticatedError, ValidationError } from '../lib/errors';
import type { SessionEnv } from './actor';
import { clientIp } from './client-ip';
import type { Auth } from './index';
import { insertAuditEvent } from './queries';

type Tries = { start: number; count: number };

/**
 * Counts wrong passwords per Staff member, `max` in each window. A try is taken before the
 * password is checked and given back when it turns out right, so requests sent at once
 * can't get more tries than one after another. Counts live in memory, like lib/rate-limit.ts.
 */
export function createPasswordTries(options: {
  max: number;
  windowMs: number;
  now?: () => number;
}) {
  const now = options.now ?? Date.now;
  const windows = new Map<string, Tries>();
  return {
    /** Takes a try, or answers undefined when none is left. Call the result to give it back. */
    take(staffId: string): (() => void) | undefined {
      const time = now();
      let current = windows.get(staffId);
      if (!current || time - current.start >= options.windowMs) {
        // Forget finished windows so the map can't grow without bound.
        for (const [other, tries] of windows) {
          if (time - tries.start >= options.windowMs) windows.delete(other);
        }
        current = { start: time, count: 0 };
        windows.set(staffId, current);
      }
      if (current.count >= options.max) return undefined;
      const taken = current;
      taken.count += 1;
      return () => {
        taken.count -= 1;
      };
    },
    /** Forgets a Staff member's wrong tries: they have a new password. */
    clear(staffId: string): void {
      windows.delete(staffId);
    },
  };
}

/** 5 wrong tries in 15 minutes. One count per process, like the live-update hub. */
export const passwordTries = createPasswordTries({ max: 5, windowMs: 15 * 60 * 1000 });

/** A field error on the password, as a form shows it. */
export function passwordError(message: string): ValidationError {
  return new ValidationError(message, [{ path: 'currentPassword', message }]);
}

/**
 * Checks the signed-in Staff member's own password. Throws a field error when it's wrong
 * (recorded in the audit log) and a 429 when they're out of tries. Call it after the
 * permission check, so someone who may not act is refused first, and outside any
 * transaction: checking a password is slow, and would hold a pooled connection.
 */
export async function confirmPassword(
  c: Context<SessionEnv>,
  options: { auth: Auth; database: Database },
  password: string,
): Promise<void> {
  const { staffId } = c.var.session;
  const giveBack = passwordTries.take(staffId);
  if (!giveBack) throw new TooManyRequestsError(PASSWORD_MESSAGES.tooManyTries);
  try {
    await options.auth.api.verifyPassword({ body: { password }, headers: c.req.raw.headers });
  } catch (error) {
    if (isAPIError(error) && error.body?.code === 'INVALID_PASSWORD') {
      await options.database.withStaffTx(staffId, (tx) =>
        insertAuditEvent(tx, {
          actorId: staffId,
          kind: 'password_check_failed',
          targetStaffId: staffId,
          ipAddress: clientIp(c.req.raw.headers),
        }),
      );
      throw passwordError(PASSWORD_MESSAGES.wrong);
    }
    giveBack();
    // The session ended since the request began.
    if (isAPIError(error) && error.status === 'UNAUTHORIZED') throw new UnauthenticatedError();
    throw error;
  }
  giveBack();
}
