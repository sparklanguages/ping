import { describe, expect, it, vi } from 'vitest';
import { RESET_LIFETIME_SECONDS, resetEmail, resetEmailLimit } from './password-reset';

describe('resetEmail', () => {
  const mail = resetEmail({
    to: 'rosa@example.com',
    name: 'Rosa <b>Ferrer</b>',
    appUrl: 'https://staging.ping.sparklanguages.com/',
    token: 'tok_123',
  });

  it('links to the set-password page with the token in the fragment, never the path', () => {
    const link = 'https://staging.ping.sparklanguages.com/reset-password#token=tok_123';
    expect(mail.text).toContain(link);
    expect(mail.html).toContain(`href="${link}"`);
  });

  it('keeps the person’s name out of the subject and escapes it in the HTML', () => {
    expect(mail.to).toBe('rosa@example.com');
    expect(mail.subject).toBe('Reset your Ping password');
    expect(mail.html).toContain('Rosa &lt;b&gt;Ferrer&lt;/b&gt;');
    expect(mail.html).not.toContain('<b>Ferrer</b>');
  });

  it('says the link lasts 1 hour and works once', () => {
    expect(RESET_LIFETIME_SECONDS).toBe(3600);
    expect(mail.text).toContain('works once and lasts 1 hour');
  });
});

describe('resetEmailLimit', () => {
  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;

  /** A limit on a fake clock, and what it did when the daily total was reached. */
  function setUp() {
    const clock = { time: 0 };
    const onDailyTotal = vi.fn();
    const limit = resetEmailLimit({ onDailyTotal, now: () => clock.time });
    /** Sends to `count` different addresses, and returns how many the limits allowed. */
    const takeForOthers = (count: number, name: string) =>
      Array.from({ length: count }, (_, i) => {
        const slot = limit.take(`${name}-${i}@example.com`);
        slot?.settle('sent');
        return slot;
      }).filter(Boolean).length;
    return { clock, limit, onDailyTotal, takeForOthers };
  }

  it('allows 3 emails per address in an hour, ignoring case', () => {
    const { clock, limit } = setUp();
    expect(limit.take('rosa@example.com')).toBeTruthy();
    expect(limit.take('Rosa@Example.com')).toBeTruthy();
    expect(limit.take('rosa@example.com')).toBeTruthy();
    expect(limit.take('rosa@example.com')).toBeNull();
    // Another address has its own count.
    expect(limit.take('jordi@example.com')).toBeTruthy();
    clock.time = HOUR - 1;
    expect(limit.take('rosa@example.com')).toBeNull();
    clock.time = HOUR;
    expect(limit.take('rosa@example.com')).toBeTruthy();
  });

  it('allows 5 emails per address in 24 hours, and a refused request uses none', () => {
    const { clock, limit } = setUp();
    const takeTimes = (count: number) =>
      Array.from({ length: count }, () => limit.take('rosa@example.com') !== null);
    expect(takeTimes(6)).toEqual([true, true, true, false, false, false]);
    clock.time = HOUR;
    expect(takeTimes(3)).toEqual([true, true, false]);
    clock.time = DAY - 1;
    expect(takeTimes(1)).toEqual([false]);
    // The first 3 are now 24 hours old; the 2 from an hour later still count.
    clock.time = DAY;
    expect(takeTimes(4)).toEqual([true, true, true, false]);
  });

  it('allows 30 emails in any 24 hours across every address', () => {
    const { clock, limit, takeForOthers } = setUp();
    expect(takeForOthers(1, 'first')).toBe(1);
    clock.time = DAY - HOUR;
    expect(takeForOthers(30, 'later')).toBe(29);
    expect(limit.take('rosa@example.com')).toBeNull();
    // Only the first email is 24 hours old, so only one more fits.
    clock.time = DAY;
    expect(takeForOthers(5, 'next-day')).toBe(1);
  });

  it('frees the place of an email that was held back, and says nothing about it', () => {
    const { limit, onDailyTotal, takeForOthers } = setUp();
    takeForOthers(29, 'other');
    const slot = limit.take('rosa@example.com');
    expect(limit.take('jordi@example.com')).toBeNull();
    slot?.settle('held');
    slot?.settle('held');
    expect(onDailyTotal).not.toHaveBeenCalled();
    limit.take('jordi@example.com')?.settle('sent');
    expect(onDailyTotal).toHaveBeenCalledTimes(1);
    expect(limit.take('laura@example.com')).toBeNull();
  });

  it('says once in 24 hours that the daily total was reached', () => {
    const { clock, limit, onDailyTotal, takeForOthers } = setUp();
    takeForOthers(29, 'first');
    expect(onDailyTotal).not.toHaveBeenCalled();
    clock.time = HOUR;
    takeForOthers(5, 'second');
    expect(onDailyTotal).toHaveBeenCalledTimes(1);
    // The first 29 have aged out, and the total is reached again within the 24 hours.
    clock.time = DAY;
    expect(takeForOthers(30, 'third')).toBe(29);
    expect(onDailyTotal).toHaveBeenCalledTimes(1);
    clock.time = DAY + HOUR;
    limit.take('rosa@example.com')?.settle('sent');
    expect(onDailyTotal).toHaveBeenCalledTimes(2);
  });

  it('says nothing when only one address is at its own limit', () => {
    const { limit, onDailyTotal } = setUp();
    for (let i = 0; i < 40; i += 1) limit.take('rosa@example.com')?.settle('sent');
    expect(onDailyTotal).not.toHaveBeenCalled();
  });
});
