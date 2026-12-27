import { ShieldIcon } from 'lucide-react';
import type { ComponentProps } from 'react';
import { Button } from '#/components/ui/button';
import { cn } from '#/lib/utils';
import { FormError } from '../../components/FormError';
import { useSetChannelAdmin } from './api';

/**
 * A company Admin's way in to a Channel's settings and members: they make themself Channel
 * admin, which shows in the member list. In a Private channel they aren't in, this is also how
 * they join it. Why it failed takes a line of its own, so the parent has to be a wrapping flex
 * container.
 */
export function MakeMeChannelAdmin({
  channelId,
  actorStaffId,
  className,
  errorClassName,
  ...button
}: {
  channelId: string;
  actorStaffId: string;
  errorClassName?: string;
} & Pick<ComponentProps<typeof Button>, 'variant' | 'className'>) {
  const setChannelAdmin = useSetChannelAdmin(channelId);
  return (
    <>
      <Button
        variant="outline"
        className={className}
        disabled={setChannelAdmin.isPending}
        onClick={() => setChannelAdmin.mutate({ staffId: actorStaffId, isChannelAdmin: true })}
        {...button}
      >
        <ShieldIcon aria-hidden="true" />
        {setChannelAdmin.isPending ? 'Saving…' : 'Make me Channel admin'}
      </Button>
      {setChannelAdmin.isError ? (
        <FormError className={cn('basis-full', errorClassName)}>
          {setChannelAdmin.error.message}
        </FormError>
      ) : null}
    </>
  );
}
