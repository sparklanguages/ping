import type { BrowseChannel } from '@ping/shared';
import { Link } from '@tanstack/react-router';
import { CheckIcon, HashIcon, LockIcon } from 'lucide-react';
import {
  LoadingRegion,
  SkeletonLine,
  TableRowSkeleton,
  TableSkeleton,
} from '#/components/ViewSkeletons';
import { useArchivedChannels } from './api';

/** The name and description widths of the rows shown while the Archived channels load. */
const ROW_WIDTHS = [
  ['w-32', 'w-56'],
  ['w-24', 'w-40'],
  ['w-40', 'w-64'],
] as const;

/** The Archived channels on Browse channels, opened by the link above them. */
export function ArchivedList() {
  const channels = useArchivedChannels();
  if (channels.isPending) {
    return (
      <LoadingRegion label="Loading Archived channels">
        <TableSkeleton>
          {ROW_WIDTHS.map(([name, description]) => (
            <TableRowSkeleton key={name}>
              <div className="grid min-w-0 flex-1">
                <SkeletonLine className="text-base" width={name} />
                <SkeletonLine className="text-small" width={description} />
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
    return <p className="py-10 text-center text-muted-foreground">No Archived channels.</p>;
  }
  return (
    <ul className="divide-y rounded-lg border bg-background" aria-label="Archived channels">
      {channels.data.map((channel) => (
        <ArchivedRow key={channel.id} channel={channel} />
      ))}
    </ul>
  );
}

/** An Archived channel. Nobody can join one, so it has no Join. */
function ArchivedRow({ channel }: { channel: BrowseChannel }) {
  const isPrivate = channel.visibility === 'private';
  const Icon = isPrivate ? LockIcon : HashIcon;
  return (
    <li className="flex items-center gap-x-3 px-4 py-3">
      <div className="grid min-w-0 flex-1">
        <Link
          className="inline-flex min-w-0 items-center gap-1.5 font-semibold hover:underline"
          to="/channels/$channelId"
          params={{ channelId: channel.id }}
          aria-label={isPrivate ? `${channel.name}, Private` : undefined}
        >
          <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{channel.name}</span>
        </Link>
        {channel.description === '' ? null : (
          <span className="truncate text-small text-muted-foreground">{channel.description}</span>
        )}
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
