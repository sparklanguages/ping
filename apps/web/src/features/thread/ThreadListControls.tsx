import type { ThreadListView } from '@ping/shared';
import { DropdownMenuSeparator } from '#/components/ui/dropdown-menu';
import { useThreads } from './api';
import { ChoiceMenu, RadioChoices } from './ChoiceMenu';

export const STATUS_LABEL: Record<ThreadListView['status'], string> = {
  open: 'Open',
  resolved: 'Resolved',
  all: 'All',
};
const PINGS_LABEL: Record<ThreadListView['pings'], string> = {
  all: 'All',
  with: 'With Pings',
};
export const SORT_LABEL: Record<ThreadListView['sort'], string> = {
  latest_activity: 'Latest activity',
  date_started: 'Date started',
};
const DIRECTION_LABEL: Record<ThreadListView['direction'], string> = {
  desc: 'Newest first',
  asc: 'Oldest first',
};

/**
 * The Thread list controls in the Channel bar (screens.md › Channel view): Status, Pings,
 * and sort with direction, plus an "N Resolved hidden" note while Status is Open.
 */
export function ThreadListControls({
  channelId,
  view,
  asAdmin,
  onChange,
}: {
  channelId: string;
  view: ThreadListView;
  asAdmin: boolean;
  onChange(next: Partial<ThreadListView>): void;
}) {
  // The same query as the feed below, so this reads its cached page.
  const threads = useThreads(channelId, view, asAdmin);
  const hidden = threads.data?.pages[0]?.resolvedHidden ?? 0;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 py-2">
      <ChoiceMenu label="Status" summary={STATUS_LABEL[view.status]}>
        <RadioChoices
          labels={STATUS_LABEL}
          value={view.status}
          onChange={(status) => onChange({ status })}
        />
      </ChoiceMenu>
      <ChoiceMenu label="Pings" summary={PINGS_LABEL[view.pings]}>
        <RadioChoices
          labels={PINGS_LABEL}
          value={view.pings}
          onChange={(pings) => onChange({ pings })}
        />
      </ChoiceMenu>
      <ChoiceMenu
        label="Sort"
        summary={`${SORT_LABEL[view.sort]}, ${DIRECTION_LABEL[view.direction].toLowerCase()}`}
      >
        <RadioChoices
          labels={SORT_LABEL}
          value={view.sort}
          onChange={(sort) => onChange({ sort })}
        />
        <DropdownMenuSeparator />
        <RadioChoices
          labels={DIRECTION_LABEL}
          value={view.direction}
          onChange={(direction) => onChange({ direction })}
        />
      </ChoiceMenu>
      {view.status === 'open' && hidden > 0 ? (
        <p className="text-small text-muted-foreground">{hidden} Resolved hidden</p>
      ) : null}
    </div>
  );
}
