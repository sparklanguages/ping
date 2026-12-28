import { ONE_TIME_PASSWORD_SEND_GAP_SECONDS } from '@ping/shared';

/** The code the server sends when a Deactivated Staff member tries to sign in. */
const DEACTIVATED_CODE = 'STAFF_MEMBER_DEACTIVATED';

/** What the sign-in form says when Better Auth refuses a sign-in. */
export function signInErrorMessage(error: { status: number; code?: string | undefined }): string {
  if (error.status === 401) return 'That email and password don’t match.';
  if (error.status === 403 && error.code === DEACTIVATED_CODE) {
    return 'You’ve been Deactivated in Ping. Ask a Ping Admin.';
  }
  if (error.code === 'TOO_MANY_WRONG_PASSWORDS') {
    return 'Too many wrong passwords. Wait 5 minutes, or reset your password.';
  }
  if (error.status === 429) return 'Too many attempts. Wait a minute, then try again.';
  return 'Something went wrong. Try again.';
}

/**
 * Why the One-time password step went back to the password step: a fixed key, so the
 * invite page can carry it to the sign-in page in the URL without carrying any text.
 */
export type SignInRestart = 'timed-out' | 'send-limit';

const RESTART_MESSAGES: Record<SignInRestart, string> = {
  'timed-out': 'Your sign-in timed out. Sign in again.',
  'send-limit': 'No more one-time passwords for this sign-in. Sign in again to get a new one.',
};

/** What the sign-in page says after the One-time password step went back to it. */
export function restartMessage(restart: SignInRestart): string {
  return RESTART_MESSAGES[restart];
}

const RESTART_PARAM = 'restart';

/** The sign-in page, saying why when the One-time password step went back to it. */
export function signInRestartUrl(restart?: SignInRestart): string {
  return restart ? `/?${new URLSearchParams({ [RESTART_PARAM]: restart })}` : '/';
}

/** The restart a sign-in page URL's query names, or null for anything but a known key. */
export function restartFromSearch(search: string): SignInRestart | null {
  const value = new URLSearchParams(search).get(RESTART_PARAM);
  return value !== null && isRestart(value) ? value : null;
}

function isRestart(value: string): value is SignInRestart {
  return Object.hasOwn(RESTART_MESSAGES, value);
}

/**
 * What the One-time password step does with a refusal: show it and stay (`restart` null),
 * or go back to the password step.
 */
export type OneTimePasswordRefusal = { message: string; restart: SignInRestart | null };

/** Better Auth's and Ping's codes for a refused One-time password or send. */
const ONE_TIME_PASSWORD_REFUSALS: Record<string, OneTimePasswordRefusal> = {
  INVALID_CODE: {
    message: 'That one-time password isn’t right. Check the email and try again.',
    restart: null,
  },
  OTP_HAS_EXPIRED: {
    message: 'That one-time password has expired. Send a new one.',
    restart: null,
  },
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: {
    message: 'Too many wrong tries. Send a new one-time password.',
    restart: null,
  },
  ACCOUNT_TEMPORARILY_LOCKED: {
    message: 'Too many wrong one-time passwords. Your account is locked for 15 minutes.',
    restart: null,
  },
  ONE_TIME_PASSWORD_SEND_LIMIT: {
    message: RESTART_MESSAGES['send-limit'],
    restart: 'send-limit',
  },
  ONE_TIME_PASSWORD_STAFF_LIMIT: {
    message:
      'We’ve sent you too many one-time passwords. Try again later, or reset your password to sign in now.',
    restart: null,
  },
  INVALID_TWO_FACTOR_COOKIE: { message: RESTART_MESSAGES['timed-out'], restart: 'timed-out' },
};

/**
 * What the One-time password step says when Better Auth refuses a One-time password or a
 * send (#129). `restart` means the sign-in challenge is gone: back to the password step.
 */
export function oneTimePasswordError(error: {
  status: number;
  code?: string | undefined;
  retryAfterSeconds?: number | undefined;
}): OneTimePasswordRefusal {
  if (error.code === 'ONE_TIME_PASSWORD_WAIT') {
    return {
      message: `Wait ${error.retryAfterSeconds ?? ONE_TIME_PASSWORD_SEND_GAP_SECONDS} seconds before sending a new one-time password.`,
      restart: null,
    };
  }
  const known = error.code ? ONE_TIME_PASSWORD_REFUSALS[error.code] : undefined;
  if (known) return known;
  if (error.status === 429) {
    return { message: 'Too many attempts. Wait a few minutes, then try again.', restart: null };
  }
  return { message: 'Something went wrong. Try again.', restart: null };
}
