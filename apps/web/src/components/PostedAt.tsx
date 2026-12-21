import { formatPostedAt, formatPostedAtFull, type PostedAtFormat } from '#/lib/format-time';
import { cn } from '#/lib/utils';

/**
 * When something was posted, in the given format, with the full date and time on hover.
 * It sits above a card's stretched link (Thread rows, search results), or the link would
 * catch the hover and the full time would never show.
 */
export function PostedAt({
  at,
  format,
  className,
}: {
  at: string;
  format: PostedAtFormat;
  className?: string;
}) {
  return (
    <time dateTime={at} title={formatPostedAtFull(at)} className={cn('relative z-10', className)}>
      {formatPostedAt(at, format)}
    </time>
  );
}
