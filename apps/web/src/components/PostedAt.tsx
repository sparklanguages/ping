import { formatPostedAt, formatPostedAtFull, formatPostedAtLong } from '#/lib/format-time';

/**
 * When something was posted. `short` suits a list (Thread rows, search results); `long`
 * always shows the time, for the Thread view. Either way the full date and time show on
 * hover.
 */
export function PostedAt({
  at,
  format,
  className,
}: {
  at: string;
  format: 'short' | 'long';
  className?: string;
}) {
  return (
    <time dateTime={at} title={formatPostedAtFull(at)} className={className}>
      {format === 'long' ? formatPostedAtLong(at) : formatPostedAt(at)}
    </time>
  );
}
