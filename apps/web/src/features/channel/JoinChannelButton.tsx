import type { BrowseChannel } from '@ping/shared';
import { CheckIcon } from 'lucide-react';
import { Button } from '#/components/ui/button';
import { cn } from '#/lib/utils';
import { FormError } from '../../components/FormError';
import { useJoinChannel } from './api';

/** `chrome` on the navy board; `panel` everywhere else. */
type Tone = 'chrome' | 'panel';

const JOINED_CLASS: Record<Tone, string> = {
  chrome: 'text-chrome-foreground/75',
  panel: 'text-muted-foreground',
};

// The panel's focus ring and red error text don't show up on navy.
const JOIN_CLASS: Record<Tone, string> = {
  chrome:
    'border-chrome-foreground/35 text-chrome-foreground focus-visible:border-sidebar-ring focus-visible:ring-sidebar-ring',
  panel: '',
};
const ERROR_CLASS: Record<Tone, string> = {
  chrome: 'bg-chrome-foreground/10 text-chrome-foreground',
  panel: '',
};

/** Shown in place of Join on a Channel the Staff member is in. */
export function Joined({ tone }: { tone: Tone }) {
  return (
    <span
      className={cn(
        'inline-flex h-7 w-18 shrink-0 items-center justify-center gap-1 text-small font-medium max-md:h-10',
        JOINED_CLASS[tone],
      )}
    >
      <CheckIcon aria-hidden="true" className="size-3.5" />
      Joined
    </span>
  );
}

/**
 * Join, or "Joined". Why a Join failed takes a line of its own under the row, so the row has to
 * be a wrapping flex container.
 */
export function JoinChannelButton({ channel, tone }: { channel: BrowseChannel; tone: Tone }) {
  const join = useJoinChannel();
  if (channel.isMember) return <Joined tone={tone} />;
  return (
    <>
      <Button
        variant={tone === 'chrome' ? 'chrome' : 'outline'}
        size="sm"
        className={cn('w-18 px-0 max-md:h-10', JOIN_CLASS[tone])}
        disabled={join.isPending}
        onClick={() => join.mutate(channel.id)}
        aria-label={`Join ${channel.name}`}
      >
        {join.isPending ? 'Joining…' : 'Join'}
      </Button>
      {join.isError ? (
        <FormError className={cn('w-full', ERROR_CLASS[tone])}>{join.error.message}</FormError>
      ) : null}
    </>
  );
}
