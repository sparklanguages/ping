import { EyeIcon } from 'lucide-react';
import { authClient } from '../../lib/auth-client';
import { MakeMeChannelAdmin } from './MakeMeChannelAdmin';

/**
 * Across the top of a Private channel a company Admin isn't in, and of its Threads (screens.md ›
 * Channel view): it says that they're only reading, and that it's recorded. In the solid indigo of
 * the sidebar's current Channel, so it can't be missed or taken for part of the top bar.
 */
export function AdminViewBanner({ channelId }: { channelId: string }) {
  const viewer = authClient.useSession().data?.user;
  return (
    <section
      aria-label="Admin view"
      className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-3 bg-sidebar-primary px-4 py-3 text-sidebar-primary-foreground md:px-5"
    >
      <EyeIcon aria-hidden="true" className="size-7 shrink-0" />
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-lg font-bold text-balance">You’re not in this Private channel</p>
        <p>You can read it, and opening it is recorded.</p>
      </div>
      {viewer ? (
        <MakeMeChannelAdmin
          channelId={channelId}
          actorStaffId={viewer.id}
          variant="chrome"
          // The panel's focus ring and red text don't show on the indigo.
          className="bg-chrome-foreground text-chrome hover:bg-chrome-foreground/90 hover:text-chrome focus-visible:border-chrome focus-visible:ring-chrome-foreground max-md:w-full"
          errorClassName="bg-chrome text-chrome-foreground"
        />
      ) : null}
    </section>
  );
}
