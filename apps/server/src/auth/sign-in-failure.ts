// Recording a failed sign-in, shared by the sign-in audit plugin and the One-time password
// before hook (which refuses a check with no sign-in challenge before any plugin hook runs).
import type { Database } from '../db';
import type { SignInFailureReason } from '../db/schema';
import { insertAuditEvent } from './queries';

/** The code the server sends when a Deactivated Staff member tries to sign in. */
export const DEACTIVATED_CODE = 'STAFF_MEMBER_DEACTIVATED';

/** Better Auth's codes for a One-time password that was checked and was wrong or used up. */
const WRONG_ONE_TIME_PASSWORD_CODES = new Set([
  'INVALID_CODE',
  'OTP_HAS_EXPIRED',
  'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE',
]);

/**
 * Why a refused sign-in request failed, from the route and the refusal's code. A refusal
 * at the password step is `password` unless the Staff member is Deactivated. At the
 * One-time password step only a wrong or used-up One-time password is `code`: anything
 * Ping doesn't recognise is `other`, so the audit log never reads as a wrong guess.
 */
export function signInFailureReason(
  step: 'password' | 'one-time-password',
  code: string | undefined,
): SignInFailureReason {
  if (code === DEACTIVATED_CODE) return 'deactivated';
  if (step === 'password') return 'password';
  if (code && WRONG_ONE_TIME_PASSWORD_CODES.has(code)) return 'code';
  if (code === 'ACCOUNT_TEMPORARILY_LOCKED') return 'locked';
  if (code === 'INVALID_TWO_FACTOR_COOKIE') return 'no_challenge';
  return 'other';
}

/** Records `sign_in_failed`, naming the Staff member when known. Never the email. */
export async function recordSignInFailure(
  database: Database,
  failure: { staffId: string | undefined; ip: string | null; reason: SignInFailureReason },
): Promise<void> {
  await database.withAnonymousTx((tx) =>
    insertAuditEvent(tx, {
      kind: 'sign_in_failed',
      targetStaffId: failure.staffId ?? null,
      ipAddress: failure.ip,
      reason: failure.reason,
    }),
  );
}
