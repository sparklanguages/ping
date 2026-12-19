import { describe, expect, it } from 'vitest';
import { signInFailureReason } from './sign-in-failure';

describe('signInFailureReason', () => {
  it('records a refused password as password', () => {
    expect(signInFailureReason('password', 'INVALID_EMAIL_OR_PASSWORD')).toBe('password');
    expect(signInFailureReason('password', undefined)).toBe('password');
  });

  it('records a Deactivated Staff member as deactivated at either step', () => {
    expect(signInFailureReason('password', 'STAFF_MEMBER_DEACTIVATED')).toBe('deactivated');
    expect(signInFailureReason('one-time-password', 'STAFF_MEMBER_DEACTIVATED')).toBe(
      'deactivated',
    );
  });

  it.each([['INVALID_CODE'], ['OTP_HAS_EXPIRED'], ['TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE']])(
    'records a wrong or used-up One-time password (%s) as code',
    (code) => {
      expect(signInFailureReason('one-time-password', code)).toBe('code');
    },
  );

  it('records a locked account as locked', () => {
    expect(signInFailureReason('one-time-password', 'ACCOUNT_TEMPORARILY_LOCKED')).toBe('locked');
  });

  it('records a check with no sign-in challenge as no_challenge', () => {
    expect(signInFailureReason('one-time-password', 'INVALID_TWO_FACTOR_COOKIE')).toBe(
      'no_challenge',
    );
  });

  it('records any other One-time password refusal as other, never code', () => {
    expect(signInFailureReason('one-time-password', 'FAILED_TO_CREATE_SESSION')).toBe('other');
    expect(signInFailureReason('one-time-password', undefined)).toBe('other');
  });
});
