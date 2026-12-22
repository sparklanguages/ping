// THROWAWAY (#243): the Shared Threads screen's filters and sort, shared by its variants.
import { ChevronDownIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '#/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu';
import { RadioChoices } from '#/features/thread/ThreadListControls';
import { sharedRows } from './fake-data';

export const STATUS = { open: 'Open', resolved: 'Resolved', all: 'All' } as const;
export const SORT = { latest_activity: 'Latest activity', date_started: 'Date started' } as const;
export type Status = keyof typeof STATUS;
export type Sort = keyof typeof SORT;

export function useSharedView() {
  const [status, setStatus] = useState<Status>('open');
  const [channelId, setChannelId] = useState('all');
  const [sort, setSort] = useState<Sort>('latest_activity');
  const all = sharedRows();
  const channels: Record<string, string> = { all: 'All' };
  for (const r of all) channels[r.channelId] = r.channelName;
  const at = (r: (typeof all)[number]) =>
    sort === 'latest_activity' ? r.latestActivityAt : r.createdAt;
  const rows = all
    .filter((r) => status === 'all' || (r.resolvedAt === null) === (status === 'open'))
    .filter((r) => channelId === 'all' || r.channelId === channelId)
    .sort((a, b) => at(b).localeCompare(at(a)));
  return { rows, status, setStatus, channelId, setChannelId, channels, sort, setSort };
}
export type SharedView = ReturnType<typeof useSharedView>;

/** One control, as in the Channel bar: a small button naming the choice. */
export function Choice<T extends string>({
  label,
  labels,
  value,
  onChange,
  quiet = false,
}: {
  label: string;
  labels: Record<T, string>;
  value: T;
  onChange(next: T): void;
  quiet?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant={quiet ? 'ghost' : 'outline'}
            size="sm"
            className="max-w-full max-md:h-9"
          />
        }
      >
        <span className="text-muted-foreground">{label}:</span>
        <span className="max-w-40 truncate">{labels[value]}</span>
        <ChevronDownIcon aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <RadioChoices labels={labels} value={value} onChange={onChange} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SharedEmpty({ view }: { view: SharedView }) {
  const filtered = view.channelId !== 'all' || view.status !== 'all';
  return (
    <div className="mx-auto my-12 max-w-md text-center">
      <p className="font-semibold">
        {view.status === 'resolved' ? 'No Resolved threads' : 'No Shared Threads'}
      </p>
      <p className="text-muted-foreground">
        {filtered
          ? 'Nothing matches these choices. Try another Status or Channel.'
          : 'When you’re added to a Thread in a Channel you’re not in, it shows up here.'}
      </p>
    </div>
  );
}
