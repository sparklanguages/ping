import type { ThreadRow } from '@ping/shared';
import { CheckIcon } from 'lucide-react';
import { Button } from '#/components/ui/button';
import { useMarkRead } from './api';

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
