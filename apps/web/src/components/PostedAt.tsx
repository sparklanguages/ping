import { formatPostedAt, formatPostedAtFull, type PostedAtFormat } from '#/lib/format-time';

/** When something was posted, in the given format, with the full date and time on hover. */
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
    <time dateTime={at} title={formatPostedAtFull(at)} className={className}>
      {formatPostedAt(at, format)}
    </time>
  );
}
