// THROWAWAY (#243), surface 5: the icon after a Mention of someone outside.
import { Popover } from '@base-ui/react/popover';
import { UserRoundPlusIcon, UserRoundXIcon } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import { StaffAvatar } from '#/components/StaffAvatar';
import { Button } from '#/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '#/components/ui/tooltip';
import { type Person, useShares } from './fake-data';

const OUTSIDE = 'Not in this Channel or Thread';
type MentionProps = { person: Person; threadId: string; canAdd?: boolean };

/** The tooltip for everyone; the panel only for someone who can add people. */
function Status({
  trigger,
  content,
  canAdd,
  children,
}: {
  trigger: ReactElement;
  content: ReactNode;
  canAdd: boolean;
  children: ReactNode;
}) {
  return (
    <TooltipProvider>
      <Popover.Root>
        <Tooltip>
          <TooltipTrigger render={canAdd ? <Popover.Trigger render={trigger} /> : trigger}>
            {content}
          </TooltipTrigger>
          <TooltipContent>{OUTSIDE}</TooltipContent>
        </Tooltip>
        <Popover.Portal>
          <Popover.Positioner className="isolate z-50" align="start" sideOffset={6}>
            <Popover.Popup className="w-72 max-w-[calc(100vw-2rem)] rounded-lg bg-popover p-3 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/5 outline-none dark:ring-foreground/10">
              {children}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </TooltipProvider>
  );
}

/** 1: as Slack does it: the name as always, then a bare grey icon. */
export function MentionIcon({ person, threadId, canAdd = true }: MentionProps) {
  const shares = useShares(threadId);
  const outside = shares.candidates.some((p) => p.staffId === person.staffId);
  return (
    <span className="font-semibold text-primary">
      @{person.name}
      {outside ? (
        <Status
          canAdd={canAdd}
          trigger={
            <button
              type="button"
              aria-label={`${person.name}: ${OUTSIDE}`}
              className="relative ml-1 inline-flex cursor-pointer rounded-sm align-[-0.125em] text-muted-foreground outline-none after:absolute after:-inset-2 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30 max-md:after:-inset-3"
            />
          }
          content={<UserRoundXIcon aria-hidden="true" className="size-[1em]" />}
        >
          <p className="text-muted-foreground">{OUTSIDE}</p>
          <Button
            size="sm"
            className="mt-2.5 w-full max-md:h-10"
            onClick={() => shares.add(person)}
          >
            Add to this Thread
          </Button>
        </Status>
      ) : null}
    </span>
  );
}

/** 2: name and icon share one quiet pill, and the whole pill opens the person's card. */
export function MentionPill({ person, threadId, canAdd = true }: MentionProps) {
  const shares = useShares(threadId);
  const outside = shares.candidates.some((p) => p.staffId === person.staffId);
  const PillIcon = canAdd ? UserRoundPlusIcon : UserRoundXIcon;
  if (!outside) return <span className="font-semibold text-primary">@{person.name}</span>;
  return (
    <Status
      canAdd={canAdd}
      trigger={
        <button
          type="button"
          aria-label={`${person.name}: ${OUTSIDE}`}
          className="cursor-pointer rounded-full bg-muted box-decoration-clone px-2 py-0.5 text-left font-semibold text-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/30 aria-expanded:bg-accent"
        />
      }
      content={
        <>
          @{person.name}
          <PillIcon
            aria-hidden="true"
            className="ml-1 inline size-[1em] align-[-0.125em] text-muted-foreground"
          />
        </>
      }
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
        className="mt-3 w-full max-md:h-10"
        onClick={() => shares.add(person)}
      >
        Add to this Thread
      </Button>
    </Status>
  );
}
