// THROWAWAY (#243), surface 6: what stands where the composer goes, when you can't respond.
import { LockIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Button } from '#/components/ui/button';
import { cn } from '#/lib/utils';

export type SpaceState = {
  channelName: string;
  /** Neither in the Channel nor in the Thread. */
  outside: boolean;
  resolvedBy: string | null;
  canReopen: boolean;
  onAddMe?(): void;
};
type SpaceProps = SpaceState & { composer: ReactNode };

function useSpace({ outside, resolvedBy, canReopen, onAddMe }: SpaceState) {
  const [added, setAdded] = useState(false);
  const [reopened, setReopened] = useState(false);
  return {
    outside: outside && !added,
    resolved: resolvedBy !== null && !reopened,
    // Anyone the Thread is shared with can reopen it.
    canReopen: canReopen || added,
    addMe: () => {
      setAdded(true);
      onAddMe?.();
    },
    reopen: () => setReopened(true),
  };
}

/** 1: one slim line, words on the left and the action on the right. */
export function SpaceLine({ composer, ...state }: SpaceProps) {
  const space = useSpace(state);
  if (!space.outside && !space.resolved) return composer;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="min-w-52 flex-1 text-sm text-muted-foreground">
        {!space.resolved
          ? `You’re not in ${state.channelName}. Add yourself to respond here and get this Thread’s Pings.`
          : space.canReopen
            ? 'This Thread is Resolved. Reopen it to respond.'
            : `${state.resolvedBy} resolved this Thread. Nobody can respond until it’s reopened.`}
      </p>
      {space.outside ? (
        <Button
          variant={space.resolved ? 'outline' : 'default'}
          size="sm"
          className="max-md:h-10"
          onClick={space.addMe}
        >
          Add me to this Thread
        </Button>
      ) : space.canReopen ? (
        <Button variant="outline" size="sm" className="max-md:h-10" onClick={space.reopen}>
          Reopen
        </Button>
      ) : null}
    </div>
  );
}

/** 2: a box the shape of the composer, so it's clear what is missing and what brings it. */
export function SpaceBox({ composer, ...state }: SpaceProps) {
  const space = useSpace(state);
  if (!space.outside && !space.resolved) return composer;
  return (
    <div
      className={cn(
        'flex flex-col items-center gap-3 rounded-lg px-4 py-4 text-center text-sm',
        space.resolved ? 'bg-muted' : 'border border-input',
      )}
    >
      <div>
        <p className="font-semibold text-balance">
          {space.resolved ? (
            <>
              <LockIcon
                aria-hidden="true"
                className="mr-1.5 inline size-4 align-[-0.1875em] text-muted-foreground"
              />
              {space.canReopen ? 'This Thread is Resolved' : `Resolved by ${state.resolvedBy}`}
            </>
          ) : (
            'Want to respond?'
          )}
        </p>
        <p className="mt-0.5 text-pretty text-muted-foreground">
          {!space.resolved
            ? `You’ll get this Thread’s Pings without joining ${state.channelName}.`
            : space.canReopen
              ? 'Reopen it to respond.'
              : 'Nobody can respond until it’s reopened.'}
        </p>
      </div>
      {space.outside ? (
        <Button
          variant={space.resolved ? 'outline' : 'default'}
          className={cn(
            'max-md:h-10 max-md:w-full',
            space.resolved && 'border-input bg-background',
          )}
          onClick={space.addMe}
        >
          Add me to this Thread
        </Button>
      ) : space.canReopen ? (
        <Button
          variant="outline"
          className="border-input bg-background max-md:h-10 max-md:w-full"
          onClick={space.reopen}
        >
          Reopen
        </Button>
      ) : null}
    </div>
  );
}
