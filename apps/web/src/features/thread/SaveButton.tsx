import { BookmarkIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '#/components/ui/button';
import { cn } from '#/lib/utils';
import { useSave } from './api';

/**
 * Save a Thread to your Saved list, or remove it. Saving Acknowledges its Ping; removing
 * leaves any Ping alone. Pressed, it's also the Thread's Saved marker.
 */
export function SaveButton({
  thread,
  className,
}: {
  thread: { id: string; channelId: string; title: string; isSaved: boolean };
  className?: string;
}) {
  return (
    <SaveToggle
      target={{ channelId: thread.channelId, threadId: thread.id }}
      isSaved={thread.isSaved}
      label={`Save ${thread.title}`}
      size="sm"
      className={className}
    >
      <span>{thread.isSaved ? 'Saved' : 'Save'}</span>
    </SaveToggle>
  );
}

/**
 * Save one Thread Response, or remove it, as SaveButton does its Thread. An icon alone, for
 * beside the Thread Response's ⋯ menu, filled once Saved.
 */
export function SaveThreadResponseButton({
  response,
  isSaved,
  className,
}: {
  response: { id: string; channelId: string; threadId: string; authorName: string };
  isSaved: boolean;
  className?: string;
}) {
  const { id: threadResponseId, channelId, threadId, authorName } = response;
  return (
    <SaveToggle
      target={{ channelId, threadId, threadResponseId }}
      isSaved={isSaved}
      label={`Save Thread Response by ${authorName}`}
      size="icon-sm"
      className={cn('shrink-0 max-md:size-10', className)}
    />
  );
}

function SaveToggle({
  target,
  isSaved,
  label,
  size,
  className,
  children,
}: {
  target: { channelId: string; threadId: string; threadResponseId?: string };
  isSaved: boolean;
  label: string;
  size: 'sm' | 'icon-sm';
  className?: string;
  children?: ReactNode;
}) {
  const save = useSave();
  return (
    <Button
      variant="ghost"
      size={size}
      className={cn(isSaved && 'text-primary', className)}
      aria-pressed={isSaved}
      aria-label={label}
      title={isSaved ? 'Saved. Click to remove it from Saved.' : 'Save for later'}
      disabled={save.isPending}
      onClick={() => save.mutate({ ...target, save: !isSaved })}
    >
      <BookmarkIcon aria-hidden="true" className={isSaved ? 'fill-current' : undefined} />
      {children}
    </Button>
  );
}
