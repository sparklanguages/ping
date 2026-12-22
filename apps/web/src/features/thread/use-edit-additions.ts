import type { MentionNames, ThreadView } from '@ping/shared';
import { useState } from 'react';
import { useMentionCandidates } from './api';

/**
 * What editing a Thread or a Thread Response offers to add. Attach files, and new people in
 * the @ picker, are offered to whoever may add them in this Thread. On a Resolved thread the
 * server refuses both. The @ picker still offers the people already Mentioned. Decided when the edit opens: if the Thread is
 * resolved meanwhile, a file already added must stay in reach to be removed.
 */
export function useEditAdditions(
  thread: Pick<ThreadView, 'channelId' | 'resolvedAt' | 'canAttachInEdit' | 'canMentionInEdit'>,
  mentionNames: MentionNames,
) {
  const candidates = useMentionCandidates(thread.channelId).data ?? [];
  const [atOpen] = useState({
    canAttach: thread.canAttachInEdit && thread.resolvedAt === null,
    canMention: thread.canMentionInEdit && thread.resolvedAt === null,
  });
  return {
    canAttach: atOpen.canAttach,
    mentionCandidates: atOpen.canMention
      ? candidates
      : candidates.filter(({ staffId }) => Object.hasOwn(mentionNames, staffId)),
  };
}
