// Asking a signed-in Staff member for their password again, before an action that changes
// who can get into Ping (product.md › Your password, again). The password travels in the
// action's own request, so there is no "confirmed" state to keep.
import { PASSWORD_MESSAGES } from '@ping/shared';
import { isAPIError } from 'better-auth/api';
import type { Context } from 'hono';
import type { Database } from '../db';
import { TooManyRequestsError, UnauthenticatedError, ValidationError } from '../lib/errors';
import { createTries } from '../lib/tries';
import type { SessionEnv } from './actor';
import { clientIp } from './client-ip';
import type { Auth } from './index';
import { insertAuditEvent } from './queries';

/** Wrong passwords per Staff member: 5 in 15 minutes. One count per process, like the live-update hub. */
export const passwordTries = createTries({ max: 5, windowMs: 15 * 60 * 1000 });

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
