import type { ThreadShare, ThreadView } from '@ping/shared';
import { useNavigate } from '@tanstack/react-router';
import { PlusIcon, SearchIcon, UserPlusIcon, XIcon } from 'lucide-react';
import { type RefObject, useRef, useState } from 'react';
import { PostedAt } from '#/components/PostedAt';
import { matchMentionCandidates } from '#/components/rich-text/mention-query';
import { StaffAvatar } from '#/components/StaffAvatar';
import { AvatarGroup } from '#/components/ui/avatar';
import { Button, buttonVariants } from '#/components/ui/button';
import { Input } from '#/components/ui/input';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '#/components/ui/popover';
import { cn } from '#/lib/utils';
import { FormError } from '../../components/FormError';
import { useAddToThread, useMentionCandidates, useUnshare } from './api';
import { firstName } from './first-name';
import type { ThreadChannel } from './thread-channel';

/** How many avatars fit before the rest become "+N", which takes the place of one. */
const AVATARS_MAX = 3;

/**
 * Who the Thread is shared with, in its header: avatars that open a panel to see, add and
 * remove people, each at once. With nobody yet it's a Share Thread button, for whoever may
 * add someone.
 */
export function SharedWith({
  thread,
  channel,
  viewerId,
  triggerRef,
  focusAfter,
}: {
  thread: ThreadView;
  /** Undefined until the Channel has loaded. */
  channel: ThreadChannel | undefined;
  viewerId: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
  /** Its first control takes focus when this goes, or the viewer has removed themself. */
  focusAfter: RefObject<HTMLElement | null>;
}) {
  const { sharedWith = [], canShare } = thread;
  const [open, setOpen] = useState(false);
  const leaving = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  // In a Private channel, only this lets people outside it read the Thread.
  const isPrivate = channel?.visibility === 'private';
  const unshare = useUnshare(thread.channelId, thread.id, {
    // Outside a Private channel, removing yourself hides the Thread, so move off it.
    hidesFrom: isPrivate ? viewerId : null,
    onRemoved: (staffId) => {
      if (isPrivate && staffId === viewerId) {
        void navigate({ to: '/shared' });
        return;
      }
      const nothingLeft = sharedWith.length === 1 && !canShare;
      if (staffId === viewerId || nothingLeft) {
        leaving.current = true;
        setOpen(false);
      } else {
        // Their row, and the button just used, are about to go.
        panel.current?.focus();
      }
    },
  });
  if (sharedWith.length === 0 && !canShare) return null;
  const nameOf = (person: { staffId: string; name: string }) =>
    person.staffId === viewerId ? 'You' : person.name;
  const shown = sharedWith.length > AVATARS_MAX ? sharedWith.slice(0, 2) : sharedWith;
  const nobody = sharedWith.length === 0;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        leaving.current = false;
        if (next) unshare.reset();
        setOpen(next);
      }}
    >
      {/* One element either way, so it keeps focus as the first person is added. */}
      <PopoverTrigger
        ref={triggerRef}
        aria-label={
          nobody
            ? 'Share Thread'
            : `Shared with ${sharedWith.length}: ${sharedWith.map(nameOf).join(', ')}`
        }
        title={nobody ? 'Share Thread' : 'Shared with'}
        className={
          nobody
            ? buttonVariants({ variant: 'ghost', size: 'icon-sm' })
            : 'flex h-7 cursor-pointer items-center rounded-full px-0.5 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/30 aria-expanded:bg-muted'
        }
      >
        {nobody ? (
          <UserPlusIcon aria-hidden="true" />
        ) : (
          <>
            <AvatarGroup className="-space-x-0.5">
              {shown.map(({ staffId, name }) => (
                <StaffAvatar key={staffId} staff={{ id: staffId, name }} size="sm" />
              ))}
            </AvatarGroup>
            {sharedWith.length > shown.length ? (
              <span className="px-1.5 text-xs font-semibold text-muted-foreground tabular-nums">
                +{sharedWith.length - shown.length}
              </span>
            ) : null}
          </>
        )}
      </PopoverTrigger>
      <PopoverContent ref={panel} finalFocus={() => (leaving.current ? focusAfter.current : true)}>
        <PopoverTitle>{nobody ? 'Share this Thread' : 'Shared with'}</PopoverTitle>
        {nobody ? (
          <p className="text-sm text-muted-foreground">
            {isPrivate
              ? 'They can read and respond in this Thread, and get Pings for it. They see the Channel’s name, description and members, and none of its other Threads.'
              : 'They can read and respond in this Thread, and get Pings for it, without joining.'}
          </p>
        ) : (
          <ul className="-mx-1 min-h-0 overflow-y-auto">
            {sharedWith.map((share) => (
              <PersonRow
                key={share.staffId}
                share={share}
                viewerId={viewerId}
                startedIt={thread.author?.staffId === share.staffId}
                removing={unshare.isPending && unshare.variables === share.staffId}
                onRemove={() => unshare.mutate(share.staffId)}
              />
            ))}
          </ul>
        )}
        {unshare.isError ? <FormError>{unshare.error.message}</FormError> : null}
        {canShare ? <AddPeople thread={thread} /> : null}
      </PopoverContent>
    </Popover>
  );
}

function PersonRow({
  share,
  viewerId,
  startedIt,
  removing,
  onRemove,
}: {
  share: ThreadShare;
  viewerId: string;
  startedIt: boolean;
  removing: boolean;
  onRemove(): void;
}) {
  const isViewer = share.staffId === viewerId;
  const addedSelf = share.sharedBy.staffId === share.staffId;
  const addedBy =
    share.sharedBy.staffId === viewerId
      ? 'you'
      : addedSelf
        ? 'themself'
        : firstName(share.sharedBy.name);
  return (
    <li className="flex items-center gap-2.5 rounded-md px-1 py-1.5">
      <StaffAvatar staff={{ id: share.staffId, name: share.name }} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{isViewer ? 'You' : share.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {startedIt && addedSelf ? (
            'Started this Thread'
          ) : (
            <>
              Added by {addedBy} · <PostedAt at={share.sharedAt} format="short" />
            </>
          )}
        </p>
      </div>
      {share.canUnshare ? (
        isViewer ? (
          <Button
            variant="outline"
            size="sm"
            className="max-md:h-10"
            disabled={removing}
            onClick={onRemove}
          >
            {removing ? 'Removing…' : 'Remove me'}
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground max-md:size-10"
            aria-label={`Remove ${share.name}`}
            title={`Remove ${share.name}`}
            disabled={removing}
            onClick={onRemove}
          >
            <XIcon aria-hidden="true" />
          </Button>
        )
      ) : null}
    </li>
  );
}

/** Finds an active Staff member outside the Channel and the Thread, and adds them. */
function AddPeople({ thread }: { thread: ThreadView }) {
  const input = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState('');
  const candidates = useMentionCandidates(thread.channelId);
  const add = useAddToThread(thread.channelId, thread.id, {
    onAdded: () => {
      setFilter('');
      input.current?.focus();
    },
  });
  const present = new Set(thread.sharedWith?.map((share) => share.staffId));
  const outside = (candidates.data ?? []).filter(
    ({ staffId, isMember }) => !isMember && !present.has(staffId),
  );
  const found = matchMentionCandidates(outside, filter);
  return (
    <div className="grid gap-1.5">
      <div className="relative">
        <SearchIcon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          ref={input}
          value={filter}
          onChange={(event) => {
            add.reset();
            setFilter(event.target.value);
          }}
          placeholder="Add someone by name"
          aria-label="Add someone by name"
          autoComplete="off"
          className="pl-8"
        />
      </div>
      {filter.trim() && candidates.isSuccess ? (
        <ul className="-mx-1 max-h-52 overflow-y-auto">
          {found.map(({ staffId, name }) => (
            <li key={staffId}>
              <button
                type="button"
                disabled={add.isPending}
                onClick={() => add.mutate(staffId)}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-2.5 rounded-md px-1 py-1.5 text-left text-sm outline-none ring-inset hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/30 max-md:py-2.5',
                  add.isPending && 'opacity-50',
                )}
              >
                <StaffAvatar staff={{ id: staffId, name }} size="sm" />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                <PlusIcon aria-hidden="true" className="mr-1 size-4 text-muted-foreground" />
              </button>
            </li>
          ))}
          {found.length === 0 ? (
            <li className="px-1 py-2 text-sm text-muted-foreground">
              Nobody by that name to add. Channel members are in the Thread already.
            </li>
          ) : null}
        </ul>
      ) : null}
      {candidates.isError ? <FormError>{candidates.error.message}</FormError> : null}
      {add.isError ? <FormError>{add.error.message}</FormError> : null}
    </div>
  );
}
