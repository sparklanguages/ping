import { describe, expect, it } from 'vitest';
import {
  oneTimePasswordError,
  restartFromSearch,
  restartMessage,
  signInErrorMessage,
  signInRestartUrl,
} from './sign-in-error';

describe('signInErrorMessage', () => {
  it('says the email or password is wrong, without saying which', () => {
    expect(signInErrorMessage({ status: 401 })).toBe('That email and password don’t match.');
  });

  it('tells a Deactivated Staff member to ask an Admin', () => {
    expect(signInErrorMessage({ status: 403, code: 'STAFF_MEMBER_DEACTIVATED' })).toBe(
      'You’ve been Deactivated in Ping. Ask a Ping Admin.',
    );
  });

  it('treats another 403 as a general failure', () => {
    expect(signInErrorMessage({ status: 403 })).toBe('Something went wrong. Try again.');
  });

  it('asks the person to wait after too many attempts', () => {
    expect(signInErrorMessage({ status: 429 })).toBe(
      'Too many attempts. Wait a minute, then try again.',
    );
  });

  it('offers a password reset after too many wrong passwords', () => {
    expect(signInErrorMessage({ status: 429, code: 'TOO_MANY_WRONG_PASSWORDS' })).toBe(
      'Too many wrong passwords. Wait 5 minutes, or reset your password.',
    );
  });

  it('falls back to a general message', () => {
    expect(signInErrorMessage({ status: 500 })).toBe('Something went wrong. Try again.');
  });
});

describe('oneTimePasswordError', () => {
  it.each([
    ['a wrong one', 401, 'INVALID_CODE', 'That one-time password isn’t right.'],
    ['an expired one', 400, 'OTP_HAS_EXPIRED', 'has expired. Send a new one.'],
    [
      'too many guesses',
      400,
      'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE',
      'Send a new one-time password.',
    ],
    [
      'the last send for this Staff member',
      429,
      'ONE_TIME_PASSWORD_STAFF_LIMIT',
      'reset your password to sign in now',
    ],
    ['a locked account', 429, 'ACCOUNT_TEMPORARILY_LOCKED', 'locked for 15 minutes'],
  ])('explains %s and stays on the step', (_, status, code, message) => {
    const refusal = oneTimePasswordError({ status, code });
    expect(refusal.message).toContain(message);
    expect(refusal.restart).toBeNull();
  });

  it('says how long to wait before sending another', () => {
    expect(
      oneTimePasswordError({ status: 429, code: 'ONE_TIME_PASSWORD_WAIT', retryAfterSeconds: 42 }),
    ).toEqual({
      message: 'Wait 42 seconds before sending a new one-time password.',
      restart: null,
    });
  });

  it.each([
    ['an expired sign-in challenge', 401, 'INVALID_TWO_FACTOR_COOKIE', 'timed-out'],
    ['the last send for this sign-in', 429, 'ONE_TIME_PASSWORD_SEND_LIMIT', 'send-limit'],
  ])('goes back to the password step after %s', (_, status, code, restart) => {
    expect(oneTimePasswordError({ status, code }).restart).toBe(restart);
  });

  it('asks the person to wait when the rate limiter refuses', () => {
    expect(oneTimePasswordError({ status: 429 }).message).toBe(
      'Too many attempts. Wait a few minutes, then try again.',
    );
  });
});

describe('carrying a restart to the sign-in page', () => {
  it('puts a fixed key in the URL, and reads it back as its message', () => {
    const url = signInRestartUrl('timed-out');
    expect(url).toBe('/?restart=timed-out');
    const restart = restartFromSearch(new URL(url, 'https://ping.test').search);
    expect(restart).toBe('timed-out');
    expect(restart && restartMessage(restart)).toBe('Your sign-in timed out. Sign in again.');
  });

  it('goes to the plain sign-in page with no restart', () => {
    expect(signInRestartUrl()).toBe('/');
  });

  it.each([[''], ['?restart='], ['?restart=Your%20account%20was%20hacked'], ['?other=timed-out']])(
    'ignores anything but a known key: %s',
    (search) => {
      expect(restartFromSearch(search)).toBeNull();
    },
  );
});
