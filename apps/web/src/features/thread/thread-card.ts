import type { ThreadRow } from '@ping/shared';
import { cn } from '#/lib/utils';

/**
 * The card around a Thread in a list, for the feed's row and the Pings view's: its surface
 * and the focus ring for the title link stretched over it. A Resolved thread drops the
 * white card and sits flat on the feed, so it reads as finished; a System thread has a
 * dashed border.
 *
 * isolate: the z-10 on a row's time and buttons only lifts them over its own link, never
 * over the sticky Channel header as the row scrolls under it.
 */
export const threadCardClass = (thread: Pick<ThreadRow, 'resolvedAt' | 'isSystem'>) =>
  cn(
    'relative isolate rounded-lg border px-4 transition-colors focus-within:ring-3 focus-within:ring-ring/50',
    thread.resolvedAt
      ? 'border-border bg-transparent text-foreground hover:bg-card'
      : 'border-transparent bg-card text-card-foreground hover:border-border',
    thread.isSystem && 'border-dashed border-border',
  );
