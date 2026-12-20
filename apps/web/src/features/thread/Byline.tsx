import type { ThreadAuthor } from '@ping/shared';
import { Badge } from '#/components/ui/badge';
import type { PostedAtFormat } from '#/lib/format-time';
import { cn } from '#/lib/utils';
import { PingMark } from '../../components/PingMark';
import { PostedAt } from '../../components/PostedAt';
import { StaffAvatar } from '../../components/StaffAvatar';

/**
 * Who posted a Thread or Thread Response, and when: on a Thread row and in the Thread view.
 * The Thread view always shows the time (`long`, the default); a row keeps it `short`. A
 * System thread comes from Ping; a Deactivated author shows greyed with a label.
 */
export function Byline({
  author,
  at,
  format = 'long',
}: {
  author: ThreadAuthor | null;
  at: string;
  format?: PostedAtFormat;
}) {
  const time = <PostedAt at={at} format={format} className="text-xs text-muted-foreground" />;
  if (!author) {
    return (
      <div className="flex items-center gap-2">
        <PingMark className="size-6" />
        <span className="text-small font-semibold">Ping</span>
        {time}
      </div>
    );
  }
  return (
    <div className="flex min-w-0 items-center gap-2">
      <StaffAvatar
        staff={{ id: author.staffId, name: author.name }}
        size="sm"
        tone={author.isDeactivated ? 'deactivated' : 'active'}
      />
      <span
        className={cn(
          'truncate text-small font-semibold',
          author.isDeactivated && 'text-muted-foreground',
        )}
      >
        {author.name}
      </span>
      {author.isDeactivated ? <Badge variant="tag">Deactivated</Badge> : null}
      {time}
    </div>
  );
}
