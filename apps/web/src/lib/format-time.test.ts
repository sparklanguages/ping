import { describe, expect, it } from 'vitest';
import { formatPostedAt, formatPostedAtFull } from './format-time';

// Local times, so the expectations hold in any time zone.
const now = new Date(2026, 10, 22, 17, 30);

describe('formatPostedAt, short', () => {
  it('shows the time for today', () => {
    expect(formatPostedAt(new Date(2026, 10, 22, 9, 5).toISOString(), 'short', now)).toBe('09:05');
  });

  it('shows "Yesterday" and the time for yesterday', () => {
    expect(formatPostedAt(new Date(2026, 10, 21, 23, 59).toISOString(), 'short', now)).toBe(
      'Yesterday 23:59',
    );
  });

  it('shows the day and month earlier this year', () => {
    expect(formatPostedAt(new Date(2026, 2, 4, 12, 0).toISOString(), 'short', now)).toBe('4 Mar');
  });

  it('adds the year for an earlier year', () => {
    expect(formatPostedAt(new Date(2025, 11, 31, 12, 0).toISOString(), 'short', now)).toBe(
      '31 Dec 2025',
    );
  });
});

describe('formatPostedAt, long', () => {
  it('shows only the time for today', () => {
    expect(formatPostedAt(new Date(2026, 10, 22, 0, 0).toISOString(), 'long', now)).toBe('00:00');
  });

  it('shows "Yesterday" and the time for yesterday', () => {
    expect(formatPostedAt(new Date(2026, 10, 21, 23, 59).toISOString(), 'long', now)).toBe(
      'Yesterday 23:59',
    );
  });

  it('shows the day, month and time the day before yesterday', () => {
    expect(formatPostedAt(new Date(2026, 10, 20, 12, 7).toISOString(), 'long', now)).toBe(
      '20 Nov, 12:07',
    );
  });

  it('shows the day, month and time on the first day of this year', () => {
    expect(formatPostedAt(new Date(2026, 0, 1, 8, 30).toISOString(), 'long', now)).toBe(
      '1 Jan, 08:30',
    );
  });

  it('adds the year for an earlier year', () => {
    expect(formatPostedAt(new Date(2025, 11, 31, 23, 59).toISOString(), 'long', now)).toBe(
      '31 Dec 2025, 23:59',
    );
  });

  it('counts yesterday across a year boundary', () => {
    const newYearsDay = new Date(2027, 0, 1, 10, 0);
    expect(formatPostedAt(new Date(2026, 11, 31, 18, 45).toISOString(), 'long', newYearsDay)).toBe(
      'Yesterday 18:45',
    );
  });
});

describe('formatPostedAtFull', () => {
  it('gives the weekday, full date and time, even for today', () => {
    expect(formatPostedAtFull(new Date(2026, 10, 22, 9, 5).toISOString())).toBe(
      'Sunday 22 November 2026, 09:05',
    );
  });

  it('gives the year for an earlier year', () => {
    expect(formatPostedAtFull(new Date(2025, 11, 14, 12, 7).toISOString())).toBe(
      'Sunday 14 December 2025, 12:07',
    );
  });
});
