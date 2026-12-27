import { EyeIcon } from 'lucide-react';
import { authClient } from '../../lib/auth-client';
import { MakeMeChannelAdmin } from './MakeMeChannelAdmin';

/**
 * Across the top of a Private channel a company Admin isn't in, and of its Threads (screens.md ›
 * Channel view): it says that they're only reading, and that it's recorded. On the navy chrome,
 * so it can't be missed or taken for part of the Channel.
 */
export function AdminViewBanner({ channelId }: { channelId: string }) {
  const viewer = authClient.useSession().data?.user;
  return (
    <section
      aria-label="Admin view"
      className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2.5 border-b border-chrome bg-chrome px-4 py-3 text-chrome-foreground md:px-5 dark:border-border"
    >
      <EyeIcon aria-hidden="true" className="size-5 shrink-0" />
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-semibold">You’re not in this Private channel</p>
        <p className="text-sm text-chrome-foreground/75">
          You can read it, and opening it is recorded.
        </p>
      </div>
      {viewer ? (
        <MakeMeChannelAdmin
          channelId={channelId}
          actorStaffId={viewer.id}
          variant="chrome"
          // As Join on the Spark board: the panel's focus ring and red text don't show on navy.
          className="border-chrome-foreground/40 text-chrome-foreground focus-visible:border-sidebar-ring focus-visible:ring-sidebar-ring max-md:w-full"
          errorClassName="bg-chrome-foreground/10 text-chrome-foreground"
        />
      ) : null}
    </section>
  );
}
