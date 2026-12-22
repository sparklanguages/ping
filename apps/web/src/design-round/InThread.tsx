// THROWAWAY (#243): sitting 2's picks in the real Thread panel.
import { createContext, type ReactNode, useContext, useState } from 'react';
import { Dialog, DialogContent } from '#/components/ui/dialog';
import { SpaceBox } from './ComposerSpaceVariants';
import { CHANNELS, EVERYONE, MONTSE, NURIA, TOM, useShares, VIEWER } from './fake-data';
import { MentionAsk } from './MentionDialogVariants';
import { MentionPill } from './OutsideIconVariants';

export const MentionThread = createContext('');

export function BodyMention({ staffId, name }: { staffId: string; name: string }) {
  const threadId = useContext(MentionThread);
  const person = EVERYONE.find((p) => p.staffId === staffId);
  if (!person || !threadId) return <span className="font-semibold text-primary">@{name}</span>;
  return <MentionPill person={person} threadId={threadId} />;
}

/** Someone who can't respond here can't add people either. */
export function useOutside(channelId: string, threadId: string) {
  const shares = useShares(threadId);
  return !channelOf(channelId)?.isMember && !shares.list.some((s) => s.who === VIEWER);
}

const channelOf = (id: string) => CHANNELS.find((c) => c.id === id);

export function Space({
  channelId,
  threadId,
  resolvedBy,
  canReopen,
  composer,
}: {
  channelId: string;
  threadId: string;
  resolvedBy: string | null;
  canReopen: boolean;
  composer: ReactNode;
}) {
  const shares = useShares(threadId);
  const channel = channelOf(channelId);
  const shared = shares.list.some((s) => s.who.staffId === VIEWER.staffId);
  return (
    <SpaceBox
      channelName={channel?.name ?? ''}
      outside={!channel?.isMember && !shared}
      resolvedBy={resolvedBy}
      canReopen={canReopen}
      onAddMe={() => shares.add(VIEWER)}
      composer={composer}
    />
  );
}

/** Opened by #ask-1, #ask-3 or #ask-9 in the address, for the screenshots. */
export function AskDialog({ channelId }: { channelId: string }) {
  const [count, setCount] = useState(Number(/^#ask-(\d)$/.exec(window.location.hash)?.[1] ?? 0));
  const outside = [NURIA, TOM, MONTSE];
  outside.push(...EVERYONE.filter((p) => p !== VIEWER && !outside.includes(p)));
  const close = () => setCount(0);
  return (
    <Dialog open={count > 0} onOpenChange={close}>
      <DialogContent
        aria-label="Add people to this Thread"
        initialFocus={() => document.querySelector<HTMLElement>('[data-main]')}
      >
        <MentionAsk
          people={outside.slice(0, count)}
          channelName={channelOf(channelId)?.name ?? ''}
          onCancel={close}
          onSend={close}
        />
      </DialogContent>
    </Dialog>
  );
}
