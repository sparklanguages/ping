// When something was posted, in the browser's time zone, 24-hour, day before month.
// Each string is built from separate date and time parts, so the separator between them
// never depends on the browser's locale data.

const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const DAY_MONTH = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const FULL_DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long' });
const LONG_DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

type Day = 'today' | 'yesterday' | 'this year' | 'earlier';

function dayOf(at: Date, now: Date): Day {
  if (sameDay(at, now)) return 'today';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(at, yesterday)) return 'yesterday';
  return at.getFullYear() === now.getFullYear() ? 'this year' : 'earlier';
}

/**
 * Short enough for a Thread row: the time today, "Yesterday" and the time, the day and
 * month this year, and the full date before that.
 */
export function formatPostedAt(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  switch (dayOf(at, now)) {
    case 'today':
      return TIME.format(at);
    case 'yesterday':
      return `Yesterday ${TIME.format(at)}`;
    case 'this year':
      return DAY_MONTH.format(at);
    case 'earlier':
      return FULL_DATE.format(at);
  }
}

/**
 * For the Thread view, where the order of Thread Responses matters: always the time, after
 * "Yesterday", the day and month this year, or the full date before that.
 */
export function formatPostedAtLong(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  switch (dayOf(at, now)) {
    case 'today':
      return TIME.format(at);
    case 'yesterday':
      return `Yesterday ${TIME.format(at)}`;
    case 'this year':
      return `${DAY_MONTH.format(at)}, ${TIME.format(at)}`;
    case 'earlier':
      return `${FULL_DATE.format(at)}, ${TIME.format(at)}`;
  }
}

/** The weekday, full date and time, shown on hover: "Sunday 14 December 2025, 12:07". */
export function formatPostedAtFull(iso: string): string {
  const at = new Date(iso);
  return `${WEEKDAY.format(at)} ${LONG_DATE.format(at)}, ${TIME.format(at)}`;
}
