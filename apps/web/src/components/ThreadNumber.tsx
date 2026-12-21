import { cn } from '#/lib/utils';

const SIZE = {
  // Thread rows and search results: the title's own size and weight.
  row: '',
  // The Thread view: one step smaller than its text-lg title.
  view: 'text-base font-semibold',
} as const;

/**
 * "#3": a Thread's number in its Channel, in muted text before its title (screens.md ›
 * Thread row, Thread view, Search).
 */
export function ThreadNumber({
  number,
  size = 'row',
}: {
  number: number;
  size?: keyof typeof SIZE;
}) {
  return (
    <span className={cn('mr-1.5 text-muted-foreground tabular-nums', SIZE[size])}>#{number}</span>
  );
}
