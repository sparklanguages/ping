import type { ThreadShare, ThreadView } from '@ping/shared';
import { type RefObject, useRef, useState } from 'react';
import { PostedAt } from '#/components/PostedAt';
import { StaffAvatar } from '#/components/StaffAvatar';
import { Button } from '#/components/ui/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '#/components/ui/popover';
import { FormError } from '../../components/FormError';
import { useRemoveMe } from './api';

/**
 * Who the Thread is shared with, in the Thread header: for now only the viewer, when it's
 * shared with them. Their avatar opens a panel with Remove me, which acts at once.
 */
export function SharedWith({
  thread,
  share,
  viewer,
  focusAfter,
}: {
  thread: ThreadView;
  share: ThreadShare;
  viewer: { id: string; name: string };
  /** Its first control takes focus once they've removed themself, because this then goes. */
  focusAfter: RefObject<HTMLElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const removed = useRef(false);
  const removeMe = useRemoveMe(thread.channelId, thread.id, {
    onRemoved: () => {
      removed.current = true;
      setOpen(false);
    },
  });
  const startedIt = thread.author?.staffId === viewer.id && share.sharedBy.staffId === viewer.id;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label="Shared with you"
        title="Shared with"
        className="flex h-7 cursor-pointer items-center rounded-full px-0.5 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/30 aria-expanded:bg-muted"
      >
        <StaffAvatar staff={viewer} size="sm" />
      </PopoverTrigger>
      <PopoverContent finalFocus={() => (removed.current ? focusAfter.current : true)}>
        <PopoverTitle>Shared with</PopoverTitle>
        <ul>
          <li className="flex items-center gap-2.5">
            <StaffAvatar staff={viewer} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">You</p>
              <p className="truncate text-xs text-muted-foreground">
                {startedIt ? (
                  'Started this Thread'
                ) : (
                  <>
                    Added by {share.sharedBy.name.split(' ')[0]} ·{' '}
                    <PostedAt at={share.sharedAt} format="short" />
                  </>
                )}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="max-md:h-10"
              disabled={removeMe.isPending}
              onClick={() => removeMe.mutate()}
            >
              {removeMe.isPending ? 'Removing…' : 'Remove me'}
            </Button>
          </li>
        </ul>
        {removeMe.isError ? <FormError>{removeMe.error.message}</FormError> : null}
      </PopoverContent>
    </Popover>
  );
}
