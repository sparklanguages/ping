import type { ThreadView } from '@ping/shared';
import { UserRoundPlusIcon, UserRoundXIcon } from 'lucide-react';
import { type ComponentType, type ReactNode, type RefObject, useRef, useState } from 'react';
import { StaffAvatar } from '#/components/StaffAvatar';
import { Button } from '#/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '#/components/ui/popover';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '#/components/ui/tooltip';
import { FormError } from '../../components/FormError';
import { useAddToThread } from './api';

const OUTSIDE = 'Not in this Channel or Thread';

type Person = { staffId: string; name: string };

/**
 * How a Thread's bodies show a Mention: as a pill for someone who is in neither the Channel
 * nor the Thread now, and as an ordinary one (null) for everyone else. `focusAfter` takes
 * focus once someone is added, because their pill then goes.
 */
export function outsideMentions(
  thread: ThreadView,
  focusAfter: RefObject<HTMLElement | null>,
): (person: Person) => ReactNode {
  return (person) => {
    if (!thread.outsideMentions?.includes(person.staffId)) return null;
    return thread.canShare ? (
      <AddablePill thread={thread} person={person} focusAfter={focusAfter} />
    ) : (
      <Pill person={person} />
    );
  };
}

const PILL =
  'cursor-pointer rounded-full bg-muted box-decoration-clone px-2 py-0.5 text-left font-semibold text-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/30 aria-expanded:bg-accent';

function PillText({
  name,
  Icon,
}: {
  name: string;
  Icon: ComponentType<{ className?: string; 'aria-hidden': 'true' }>;
}) {
  return (
    <>
      @{name}
      <Icon
        aria-hidden="true"
        className="ml-1 inline size-[1em] align-[-0.125em] text-muted-foreground"
      />
    </>
  );
}

/** For someone who can't add people: only says what it means, on a tap too. */
function Pill({ person }: { person: Person }) {
  const [open, setOpen] = useState(false);
  return (
    <TooltipProvider>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger
          closeOnClick={false}
          onClick={() => setOpen(true)}
          aria-label={`${person.name}: ${OUTSIDE}`}
          className={PILL}
        >
          <PillText name={person.name} Icon={UserRoundXIcon} />
        </TooltipTrigger>
        <TooltipContent>{OUTSIDE}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** For someone who can: opens the person's card, with Add to this Thread. */
function AddablePill({
  thread,
  person,
  focusAfter,
}: {
  thread: ThreadView;
  person: Person;
  focusAfter: RefObject<HTMLElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const added = useRef(false);
  const add = useAddToThread(thread.channelId, thread.id, {
    onAdded: () => {
      added.current = true;
      setOpen(false);
    },
  });
  return (
    <TooltipProvider>
      <Popover open={open} onOpenChange={setOpen}>
        <Tooltip>
          <TooltipTrigger
            render={
              <PopoverTrigger aria-label={`${person.name}: ${OUTSIDE}`} className={PILL}>
                <PillText name={person.name} Icon={UserRoundPlusIcon} />
              </PopoverTrigger>
            }
          />
          <TooltipContent>{OUTSIDE}</TooltipContent>
        </Tooltip>
        <PopoverContent
          align="start"
          aria-label={person.name}
          className="w-72 text-sm"
          finalFocus={() => (added.current ? focusAfter.current : true)}
        >
          <div className="flex items-center gap-2.5">
            <StaffAvatar staff={{ id: person.staffId, name: person.name }} />
            <div className="min-w-0">
              <p className="truncate font-semibold">{person.name}</p>
              <p className="text-xs text-muted-foreground">{OUTSIDE}</p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="w-full max-md:h-10"
            disabled={add.isPending}
            onClick={() => add.mutate(person.staffId)}
          >
            {add.isPending ? 'Adding…' : 'Add to this Thread'}
          </Button>
          {add.isError ? <FormError>{add.error.message}</FormError> : null}
        </PopoverContent>
      </Popover>
    </TooltipProvider>
  );
}
