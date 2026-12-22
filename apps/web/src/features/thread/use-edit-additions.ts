import type { MentionNames } from '@ping/shared';
import { useState } from 'react';
import { useMentionCandidates } from './api';

/**
 * What editing a Thread or a Thread Response offers to add. On a Resolved thread the server
 * refuses new Mentions and Attachments, so the @ picker offers only the people already
 * Mentioned and Attach files is left out. Decided when the edit opens: if the Thread is
 * resolved meanwhile, a file already added must stay in reach to be removed.
 */
export function useEditAdditions(
  channelId: string,
  isResolved: boolean,
  mentionNames: MentionNames,
) {
  const candidates = useMentionCandidates(channelId).data ?? [];
  const [lockedAtOpen] = useState(isResolved);
  return {
    canAttach: !lockedAtOpen,
    mentionCandidates: lockedAtOpen
      ? candidates.filter(({ staffId }) => Object.hasOwn(mentionNames, staffId))
      : candidates,
  };
}
