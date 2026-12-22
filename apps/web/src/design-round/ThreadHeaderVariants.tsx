// THROWAWAY (#243), surface 3: who a Thread is shared with, in the Thread header.
import { Popover } from '@base-ui/react/popover';
import { PlusIcon, SearchIcon, UserPlusIcon, XIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { PostedAt } from '#/components/PostedAt';
import { StaffAvatar } from '#/components/StaffAvatar';
import { AvatarGroup } from '#/components/ui/avatar';
import { Button } from '#/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog';
import { Input } from '#/components/ui/input';
import { cn } from '#/lib/utils';
import { type Person, type Share, type Shares, useShares, VIEWER } from './fake-data';

const isYou = (p: Person) => p.staffId === VIEWER.staffId;
const nameOf = (p: Person) => (isYou(p) ? 'You' : p.name);
const firstName = (p: Person) => (isYou(p) ? 'you' : (p.name.split(' ')[0] ?? p.name));
const asStaff = (p: Person) => ({ id: p.staffId, name: p.name });
const HINT = 'They can read and respond in this Thread, and get Pings for it, without joining.';

function Pop({
  trigger,
  title,
  align = 'end',
  children,
}: {
  trigger: ReactNode;
  title: string;
  align?: 'start' | 'end';
  children: ReactNode;
}) {
  return (
    <Popover.Root>
      {trigger}
      <Popover.Portal>
        <Popover.Positioner className="isolate z-50" align={align} sideOffset={6}>
          <Popover.Popup className="flex max-h-(--available-height) w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-lg bg-popover p-3 text-popover-foreground shadow-lg ring-1 ring-foreground/5 outline-none dark:ring-foreground/10">
            <Popover.Title className="text-sm font-semibold">{title}</Popover.Title>
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Everyone the Thread is shared with; the remove control shows only where it's allowed. */
function PeopleList({ shares }: { shares: Shares }) {
  return (
    <ul className="-mx-1 min-h-0 overflow-y-auto">
      {shares.list.map((share) => (
        <PersonRow
          key={share.who.staffId}
          share={share}
          onRemove={() => shares.remove(share.who)}
        />
      ))}
    </ul>
  );
}
function PersonRow({ share, onRemove }: { share: Share; onRemove(): void }) {
  const self = share.by.staffId === share.who.staffId;
  return (
    <li className="flex items-center gap-2.5 rounded-md px-1 py-1.5">
      <StaffAvatar staff={asStaff(share.who)} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{nameOf(share.who)}</p>
        <p className="truncate text-xs text-muted-foreground">
          {self ? 'Started this Thread' : `Added by ${firstName(share.by)}`} ·{' '}
          <PostedAt at={share.at} format="short" />
        </p>
      </div>
      {share.canUnshare ? (
        isYou(share.who) ? (
          <Button variant="outline" size="sm" className="max-md:h-10" onClick={onRemove}>
            Remove me
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground max-md:size-10"
            aria-label={`Remove ${share.who.name}`}
            title={`Remove ${share.who.name}`}
            onClick={onRemove}
          >
            <XIcon aria-hidden="true" />
          </Button>
        )
      ) : null}
    </li>
  );
}

/** Find a Staff member and add them. The names show once there's something typed, or always. */
function AddPeople({ shares, always = false }: { shares: Shares; always?: boolean }) {
  const [filter, setFilter] = useState('');
  const needle = filter.trim().toLocaleLowerCase();
  const found = shares.candidates.filter((p) => p.name.toLocaleLowerCase().includes(needle));
  return (
    <div className="grid gap-1.5">
      <div className="relative">
        <SearchIcon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Add someone by name"
          aria-label="Add someone by name"
          autoComplete="off"
          className="pl-8"
        />
      </div>
      {always || needle ? (
        <ul className="-mx-1 max-h-52 overflow-y-auto">
          {found.map((p) => (
            <li key={p.staffId}>
              <button
                type="button"
                onClick={() => {
                  shares.add(p);
                  setFilter('');
                }}
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-1 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent max-md:py-2.5"
              >
                <StaffAvatar staff={asStaff(p)} size="sm" />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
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
    </div>
  );
}

/** 1: overlapping avatars among the header's buttons, opening one popover for everything. */
export function ShareAvatars({ threadId }: { threadId: string }) {
  const shares = useShares(threadId);
  const { list } = shares;
  const shown = list.length > 3 ? list.slice(0, 2) : list;
  return (
    <Pop
      title={list.length > 0 ? 'Shared with' : 'Share this Thread'}
      trigger={
        list.length === 0 ? (
          <Popover.Trigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Share Thread"
                title="Share Thread"
              />
            }
          >
            <UserPlusIcon aria-hidden="true" />
          </Popover.Trigger>
        ) : (
          <Popover.Trigger
            aria-label={`Shared with ${list.length}: ${list.map((s) => nameOf(s.who)).join(', ')}`}
            title="Shared with"
            className="flex h-7 cursor-pointer items-center rounded-full px-0.5 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/30 aria-expanded:bg-muted"
          >
            <AvatarGroup className="-space-x-0.5">
              {shown.map((s) => (
                <StaffAvatar key={s.who.staffId} staff={asStaff(s.who)} size="sm" />
              ))}
            </AvatarGroup>
            {list.length > shown.length ? (
              <span className="px-1.5 text-xs font-semibold text-muted-foreground tabular-nums">
                +{list.length - shown.length}
              </span>
            ) : null}
          </Popover.Trigger>
        )
      }
    >
      {list.length > 0 ? (
        <PeopleList shares={shares} />
      ) : (
        <p className="text-sm text-muted-foreground">{HINT}</p>
      )}
      <AddPeople shares={shares} />
    </Pop>
  );
}

/** 2: a line of its own under the header, naming people, each with their own remove. */
export function ShareLine({ threadId }: { threadId: string }) {
  const shares = useShares(threadId);
  const { list } = shares;
  const shown = list.length > 4 ? list.slice(0, 3) : list;
  return (
    <div className="flex basis-full flex-wrap items-center gap-1.5 text-small">
      {list.length > 0 ? <span className="text-muted-foreground">Shared with</span> : null}
      {shown.map((s) => (
        <span
          key={s.who.staffId}
          title={`${s.who.name}, added by ${nameOf(s.by)}`}
          className={cn(
            'inline-flex h-6 max-w-44 items-center gap-1.5 rounded-full bg-muted pl-0.5 font-medium max-md:h-8',
            s.canUnshare ? 'pr-0.5' : 'pr-2.5',
          )}
        >
          <StaffAvatar staff={asStaff(s.who)} size="sm" />
          <span className="truncate">{isYou(s.who) ? 'You' : s.who.name.split(' ')[0]}</span>
          {s.canUnshare ? (
            <button
              type="button"
              aria-label={isYou(s.who) ? 'Remove me from this Thread' : `Remove ${s.who.name}`}
              title={isYou(s.who) ? 'Remove me' : `Remove ${s.who.name}`}
              onClick={() => shares.remove(s.who)}
              className="grid size-5 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30 max-md:size-7"
            >
              <XIcon aria-hidden="true" className="size-3.5" />
            </button>
          ) : null}
        </span>
      ))}
      {list.length > shown.length ? (
        <Pop
          align="start"
          title="Shared with"
          trigger={
            <Popover.Trigger
              render={<Button variant="ghost" size="xs" className="text-small max-md:h-8" />}
            >
              {list.length - shown.length} more
            </Popover.Trigger>
          }
        >
          <PeopleList shares={shares} />
        </Pop>
      ) : null}
      <Pop
        align="start"
        title="Add people to this Thread"
        trigger={
          <Popover.Trigger
            render={
              <Button
                variant="ghost"
                size="xs"
                className={cn(
                  'text-small text-muted-foreground max-md:h-8',
                  !list.length && '-ml-2.5',
                )}
              />
            }
          >
            <UserPlusIcon aria-hidden="true" />
            {list.length > 0 ? 'Add' : 'Share with someone outside the Channel'}
          </Popover.Trigger>
        }
      >
        <p className="text-sm text-muted-foreground">{HINT}</p>
        <AddPeople shares={shares} always />
      </Pop>
    </div>
  );
}

/** "Shared with you, Núria and 7 more". */
function summary(list: Share[]) {
  const names = list.map((s) => firstName(s.who));
  if (names.length <= 2) return names.join(' and ');
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

/** 3: one quiet line of text under the Channel's name, opening a dialog. */
export function ShareText({ threadId }: { threadId: string }) {
  const shares = useShares(threadId);
  const [open, setOpen] = useState(false);
  const { list } = shares;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="block max-w-full cursor-pointer truncate rounded-sm text-left text-xs text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/30 max-md:py-1.5 max-md:text-small"
      >
        {list.length > 0 ? `Shared with ${summary(list)}` : 'Share this Thread'}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Share this Thread</DialogTitle>
            <DialogDescription>{HINT}</DialogDescription>
          </DialogHeader>
          <AddPeople shares={shares} />
          {list.length > 0 ? (
            <div className="grid min-h-0 gap-1">
              <h3 className="text-sm font-medium">Shared with</h3>
              <div className="max-h-72 overflow-y-auto px-1">
                <PeopleList shares={shares} />
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Done</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
