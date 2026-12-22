// THROWAWAY (#243), surface 1: the Channel bar's top row for a non-member.
import type { ChannelView } from '@ping/shared';
import { Link } from '@tanstack/react-router';
import { ChevronLeftIcon, PlusIcon, SettingsIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '#/components/ui/button';
import { useJoinChannel } from '#/features/channel/api';

type Props = { channel: ChannelView; startThread: ReactNode };

function Back() {
  return (
    <Link
      className="-ml-1 inline-flex shrink-0 items-center text-sm font-semibold text-primary md:hidden"
      to="/"
    >
      <ChevronLeftIcon aria-hidden="true" className="size-4" />
      Channels
    </Link>
  );
}
function Name({ channel }: { channel: ChannelView }) {
  return (
    <h1 className="min-w-0 truncate text-lg font-bold" title={channel.name}>
      {channel.name}
    </h1>
  );
}
const members = (n: number) => `${n} ${n === 1 ? 'member' : 'members'}`;
function Settings() {
  return (
    <Button variant="outline" className="shrink-0 max-md:[&>span]:sr-only" title="Channel settings">
      <SettingsIcon aria-hidden="true" />
      <span>Settings</span>
    </Button>
  );
}
function useJoin(channel: ChannelView) {
  const join = useJoinChannel();
  return { onClick: () => join.mutate(channel.id), disabled: join.isPending };
}

/** 1: Join is an outline button beside + New Thread. */
export function BarSideBySide({ channel, startThread }: Props) {
  const join = useJoin(channel);
  return (
    <>
      <Back />
      <Name channel={channel} />
      <span className="ml-auto shrink-0 text-small text-muted-foreground">
        {members(channel.memberCount)}
      </span>
      <div className="flex shrink-0 items-center gap-2 max-md:w-full max-md:[&>:first-child]:flex-1">
        {startThread}
        {channel.isMember ? null : (
          <Button variant="outline" {...join}>
            Join
          </Button>
        )}
        <Settings />
      </div>
    </>
  );
}

/** 2: Join sits by the name and member count, because it's about the Channel. */
export function BarJoinByName({ channel, startThread }: Props) {
  const join = useJoin(channel);
  return (
    <>
      <Back />
      <Name channel={channel} />
      <span className="flex shrink-0 items-center text-small text-muted-foreground">
        {members(channel.memberCount)}
        <span aria-hidden="true" className="ml-1.5">
          ·
        </span>
        <Button
          variant="link"
          size="sm"
          className="px-1.5 text-small font-semibold max-md:h-10"
          {...join}
        >
          Join
        </Button>
      </span>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {startThread}
        <Settings />
      </div>
    </>
  );
}

/** 3: + New Thread alone on the row, and a line that says what joining adds. */
export function BarExplained({ channel, startThread }: Props) {
  const join = useJoin(channel);
  return (
    <>
      <Back />
      <Name channel={channel} />
      <span className="ml-auto shrink-0 text-small text-muted-foreground">
        {members(channel.memberCount)}
      </span>
      <div className="flex shrink-0 items-center gap-2 max-md:w-full max-md:[&>:first-child]:flex-1">
        {startThread}
        <Settings />
      </div>
      <div className="mt-1 flex basis-full items-center gap-3 rounded-lg bg-muted py-1.5 pr-1.5 pl-3">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          You can start a Thread without joining. Join to get Pings for every new Thread here.
        </p>
        <Button variant="outline" size="sm" className="max-md:h-10" {...join}>
          <PlusIcon aria-hidden="true" />
          Join
        </Button>
      </div>
    </>
  );
}
