// Password reset (product.md › Password reset): the reset email and its limits.
// Better Auth owns the token: 24 random characters in its `verification` table, good for
// one use within RESET_LIFETIME_SECONDS. Ping builds its own link rather than using
// Better Auth's, which carries the token in a path that reaches server logs. Ping's link
// carries it in the fragment, which browsers never send to a server.
import { createHash } from 'node:crypto';
import { escapeHtml, type MailMessage, type SendResult } from './email';

export const RESET_LIFETIME_SECONDS = 60 * 60;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MAX_PER_ADDRESS_PER_HOUR = 3;
const MAX_PER_ADDRESS_PER_DAY = 5;
/** For the whole deployment, so One-time passwords keep their share of the daily allowance. */
export const MAX_RESET_EMAILS_PER_DAY = 30;

/** The set-password page for a reset token. */
function resetLink(appUrl: string, token: string): string {
  return `${appUrl.replace(/\/$/, '')}/reset-password#token=${token}`;
}

/** The reset email. `appUrl` is the host people open: staging links to staging. */
export function resetEmail(input: {
  to: string;
  name: string;
  appUrl: string;
  token: string;
}): MailMessage {
  const link = resetLink(input.appUrl, input.token);
  const footer =
    'The link works once and lasts 1 hour. If you didn’t ask for this, you can ignore it: your password stays the same.';
  return {
    to: input.to,
    subject: 'Reset your Ping password',
    text: [
      `Hi ${input.name},`,
      '',
      'Someone asked to reset your Ping password. Choose a new one here:',
      '',
      link,
      '',
      footer,
    ].join('\n'),
    html: [
      `<p>Hi ${escapeHtml(input.name)},</p>`,
      '<p>Someone asked to reset your Ping password. Choose a new one here:</p>',
      `<p><a href="${escapeHtml(link)}">Choose a new password</a></p>`,
      `<p>${escapeHtml(footer)}</p>`,
    ].join('\n'),
  };
}

/**
 * One reset email's place in the limits. Settle it with what the mailer answered: a `held`
 * email never went out, so its place is free again.
 */
type ResetEmailSlot = { settle(result: SendResult): void };

/**
 * The limits on reset emails, in memory (Ping runs one Machine): 3 an hour and 5 a day for
 * each address, and MAX_RESET_EMAILS_PER_DAY for the deployment. The windows roll, so no
 * 24 hours ever holds more than the daily limits. It keeps one entry per email of the last
 * 24 hours, so never more than MAX_RESET_EMAILS_PER_DAY, with a hash of the lowercased
 * address rather than the address.
 */
export function resetEmailLimit(options: {
  /** Called when the deployment's total is reached, at most once in 24 hours. */
  onDailyTotal(): void;
  now?: () => number;
}) {
  const now = options.now ?? Date.now;
  let taken: { addressHash: string; at: number }[] = [];
  let toldAt: number | null = null;
  return {
    /**
     * Takes a slot for one email, or null when a limit is reached; a refusal uses nothing.
     * It checks and counts in one synchronous step, so requests at once can't pass a limit.
     */
    take(email: string): ResetEmailSlot | null {
      const time = now();
      taken = taken.filter((entry) => time - entry.at < DAY_MS);
      const addressHash = createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
      const forAddress = taken.filter((entry) => entry.addressHash === addressHash);
      const lastHour = forAddress.filter((entry) => time - entry.at < HOUR_MS);
      if (
        taken.length >= MAX_RESET_EMAILS_PER_DAY ||
        forAddress.length >= MAX_PER_ADDRESS_PER_DAY ||
        lastHour.length >= MAX_PER_ADDRESS_PER_HOUR
      ) {
        return null;
      }
      const taking = { addressHash, at: time };
      taken.push(taking);
      return {
        settle(result) {
          if (result === 'held') {
            taken = taken.filter((entry) => entry !== taking);
            return;
          }
          const told = toldAt !== null && now() - toldAt < DAY_MS;
          if (taken.length < MAX_RESET_EMAILS_PER_DAY || told) return;
          toldAt = now();
          options.onDailyTotal();
        },
      };
    },
  };
}

/** The page that asks for a reset link. */
export function forgotPasswordLink(appUrl: string): string {
  return `${appUrl.replace(/\/$/, '')}/forgot-password`;
}
