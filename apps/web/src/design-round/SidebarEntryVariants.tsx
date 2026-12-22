// THROWAWAY (#243), surface 2: the Shared Threads entry in the sidebar, under Saved.
import { Link } from '@tanstack/react-router';
import { MessagesSquareIcon, UserRoundPlusIcon, UsersRoundIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { SidebarMenuButton } from '#/components/ui/sidebar';
import { pingRows, sharedRows } from './fake-data';

function Entry({ icon, children }: { icon: ReactNode; children?: ReactNode }) {
  return (
    <SidebarMenuButton render={<Link to="/shared" activeProps={{ 'aria-current': 'page' }} />}>
      {icon}
      <span>Shared Threads</span>
      {children}
    </SidebarMenuButton>
  );
}

/** 1: icon and name only, like Saved. */
export function EntryPlain() {
  return <Entry icon={<MessagesSquareIcon aria-hidden="true" />} />;
}

/** 2: the pink count of Shared Threads with a Ping, like Pings. */
export function EntryPings() {
  const count = pingRows().length;
  return (
    <Entry icon={<UserRoundPlusIcon aria-hidden="true" />}>
      <span className="ml-auto rounded-full bg-ping px-1.5 text-xs font-semibold text-white">
        {count}
        <span className="sr-only"> with Pings</span>
      </span>
    </Entry>
  );
}

/** 3: a quiet count of the Open ones. */
export function EntryOpen() {
  const count = sharedRows().filter((r) => r.resolvedAt === null).length;
  return (
    <Entry icon={<UsersRoundIcon aria-hidden="true" />}>
      <span className="ml-auto px-1.5 text-xs text-sidebar-muted-foreground tabular-nums">
        {count}
        <span className="sr-only"> Open</span>
      </span>
    </Entry>
  );
}
