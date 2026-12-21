import type { ThreadRow } from '@ping/shared';
import { CheckIcon } from 'lucide-react';
import { Button } from '#/components/ui/button';
import { cn } from '#/lib/utils';
import { useMarkRead } from './api';

/**
 * The card around a Thread in a list, for the feed's row and the Pings view's: its surface
 * and the focus ring for the title link stretched over it. A Resolved thread drops the
 * white card and sits flat on the feed, so it reads as finished; a System thread has a
 * dashed border.
 */
export const threadCardClass = (thread: Pick<ThreadRow, 'resolvedAt' | 'isSystem'>) =>
  cn(
    'relative rounded-lg border px-4 transition-colors focus-within:ring-3 focus-within:ring-ring/50',
    thread.resolvedAt
      ? 'border-border bg-transparent text-foreground hover:bg-card'
      : 'border-transparent bg-card text-card-foreground hover:border-border',
    thread.isSystem && 'border-dashed border-border',
  );

/** Acknowledges a Thread from its row: an icon on a laptop, labelled on a phone. */
export function MarkReadButton({
  thread,
  className,
}: {
  thread: Pick<ThreadRow, 'id' | 'channelId' | 'title'>;
  className?: string;
}) {
  const markRead = useMarkRead();
  return (
    <Button
      variant="outline"
      size="sm"
      className={className}
      aria-label={`Mark ${thread.title} read`}
      disabled={markRead.isPending}
      onClick={() => markRead.mutate({ channelId: thread.channelId, threadId: thread.id })}
    >
      <CheckIcon aria-hidden="true" />
      <span className="md:sr-only">Mark read</span>
    </Button>
  );
}
