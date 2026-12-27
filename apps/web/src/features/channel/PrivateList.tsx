import type { PrivateChannel } from '@ping/shared';
import { Link } from '@tanstack/react-router';
import { ArchiveIcon, CheckIcon, LockIcon } from 'lucide-react';
import { Badge } from '#/components/ui/badge';
import {
  LoadingRegion,
  SkeletonLine,
  TableRowSkeleton,
  TableSkeleton,
} from '#/components/ViewSkeletons';
import { usePrivateChannels } from './api';

/** The name and members widths of the rows shown while the Private channels load. */
const ROW_WIDTHS = [
  ['w-32', 'w-56'],
  ['w-24', 'w-40'],
  ['w-40', 'w-64'],
] as const;

/**
 * Every Private channel on Browse channels, for Admins: its name and who is in it. Opening one
 * they aren't in is recorded, and loading this list isn't.
 */
export function PrivateList() {
  const channels = usePrivateChannels();
  if (channels.isPending) {
    return (
      <LoadingRegion label="Loading Private channels">
        <TableSkeleton>
          {ROW_WIDTHS.map(([name, members]) => (
            <TableRowSkeleton key={name}>
              <div className="grid min-w-0 flex-1">
                <SkeletonLine className="text-base" width={name} />
                <SkeletonLine className="text-small" width={members} />
              </div>
            </TableRowSkeleton>
          ))}
        </TableSkeleton>
      </LoadingRegion>
    );
  }
  if (channels.isError) {
    return (
      <p className="py-10 text-center text-destructive" role="alert">
        {channels.error.message}
      </p>
    );
  }
  if (channels.data.length === 0) {
    return <p className="py-10 text-center text-muted-foreground">No Private channels.</p>;
  }
  return (
    <ul className="divide-y rounded-lg border bg-background" aria-label="Private channels">
      {channels.data.map((channel) => (
        <PrivateRow key={channel.id} channel={channel} />
      ))}
    </ul>
  );
}

function PrivateRow({ channel }: { channel: PrivateChannel }) {
  return (
    <li className="flex items-center gap-x-3 px-4 py-3">
      <div className="grid min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <Link
            className="inline-flex min-w-0 items-center gap-1.5 font-semibold hover:underline"
            to="/channels/$channelId"
            params={{ channelId: channel.id }}
          >
            <LockIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{channel.name}</span>
          </Link>
          {channel.isArchived ? (
            <Badge variant="tag">
              <ArchiveIcon aria-hidden="true" />
              Archived
            </Badge>
          ) : null}
        </div>
        <p className="text-small text-muted-foreground wrap-anywhere">
          {channel.members
            .map(({ name, isDeactivated }) => (isDeactivated ? `${name} (Deactivated)` : name))
            .join(', ')}
        </p>
      </div>
      {channel.isMember ? (
        <span className="inline-flex h-8 w-20 shrink-0 items-center justify-center gap-1 text-sm font-medium text-muted-foreground max-md:h-10">
          <CheckIcon aria-hidden="true" className="size-4" />
          Joined
        </span>
      ) : null}
    </li>
  );
}
