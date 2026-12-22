// THROWAWAY (#243), surface 2: the Shared Threads entry in the sidebar, under Saved.
import { Link } from '@tanstack/react-router';
import { UsersRoundIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { SidebarMenuButton } from '#/components/ui/sidebar';
import { sharedRows } from './fake-data';

function Entry({ icon, children }: { icon: ReactNode; children?: ReactNode }) {
  return (
    <SidebarMenuButton render={<Link to="/shared" activeProps={{ 'aria-current': 'page' }} />}>
      {icon}
      <span>Shared Threads</span>
      {children}
    </SidebarMenuButton>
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
