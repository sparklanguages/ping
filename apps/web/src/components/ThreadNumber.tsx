import { cn } from '#/lib/utils';

/**
 * "#3": a Thread's number in its Channel, in muted text before its title (screens.md ›
 * Thread row, Thread view, Search). Rows show it at the title's size; the Thread view
 * passes a smaller size.
 */
export function ThreadNumber({ number, className }: { number: number; className?: string }) {
  return (
    <span className={cn('mr-1.5 text-muted-foreground tabular-nums', className)}>#{number}</span>
  );
}
