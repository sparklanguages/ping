// When something was posted, in the browser's time zone, 24-hour, day before month.
// Each string is built from separate date and time parts, so the separator between them
// never depends on the browser's locale data.

const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const DAY_MONTH = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const DAY_MONTH_YEAR = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long' });
const DAY_FULL_MONTH_YEAR = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

/**
 * `short` suits a list (Thread rows, search results): the time today, "Yesterday" and the
 * time, the day and month this year, and the full date before that. `long` is for the
 * Thread view, where the order of Thread Responses matters: it adds the time to the last
 * two.
 */
export type PostedAtFormat = 'short' | 'long';

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

export function formatPostedAt(
  iso: string,
  format: PostedAtFormat,
  now: Date = new Date(),
): string {
  const at = new Date(iso);
  const time = TIME.format(at);
  if (sameDay(at, now)) return time;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(at, yesterday)) return `Yesterday ${time}`;
  const date =
    at.getFullYear() === now.getFullYear() ? DAY_MONTH.format(at) : DAY_MONTH_YEAR.format(at);
  return format === 'long' ? `${date}, ${time}` : date;
}

/** The weekday, full date and time, shown on hover: "Sunday 14 December 2025, 12:07". */
export function formatPostedAtFull(iso: string): string {
  const at = new Date(iso);
  return `${WEEKDAY.format(at)} ${DAY_FULL_MONTH_YEAR.format(at)}, ${TIME.format(at)}`;
}
