// Mentions (permissions.md › Threads, Thread Responses and Attachments: "Mention someone").
// Whoever may post may Mention, but only Staff members who can read the Thread: any active
// Staff member in a Public channel, only Channel members in a Private one. Mentioning a
// non-member of a Public channel doesn't make them join.
import type { ChannelVisibility, MentionChoices, StaffState } from '@ping/shared';
import { MentionOutsideError } from '../lib/errors';
import type { Actor } from './actor';
import { type ChannelAccess, canReadChannel } from './channel';
import { allow, type Decision, deny, requireAllowed } from './decision';
import type { ThreadChannelAccess, ThreadShareState } from './thread';
import { isSharedWithActor } from './thread-share';

export const MENTION_REFUSED =
  'You can only Mention people who can read this Thread. Remove the Mention and try again.';

/** The Mentioned person, as the decision needs them. Undefined when there's no such person. */
export type MentionTarget = { state: StaffState; isMember: boolean } | undefined;

/** Whether this person can be Mentioned in a Thread of this Channel. */
export function canMention(
  _actor: Actor,
  channel: { visibility: ChannelVisibility },
  mentioned: MentionTarget,
): Decision {
  if (
    mentioned !== undefined &&
    mentioned.state === 'active' &&
    (channel.visibility === 'public' || mentioned.isMember)
  ) {
    return allow();
  }
  return deny({ kind: 'refused', message: MENTION_REFUSED });
}

function requireCanMention(
  actor: Actor,
  channel: { visibility: ChannelVisibility },
  mentioned: MentionTarget,
): void {
  requireAllowed(canMention(actor, channel, mentioned));
}

/**
 * Checks everyone a save newly Mentions. People it already Mentioned stay, even if they've
 * since lost access, so editing an old post never fails on them.
 */
export function requireCanMentionEach(
  actor: Actor,
  channel: { visibility: ChannelVisibility },
  plan: {
    changes: { added: readonly string[] };
    people: ReadonlyMap<string, NonNullable<MentionTarget>>;
  },
): void {
  for (const staffId of plan.changes.added) {
    requireCanMention(actor, channel, plan.people.get(staffId));
  }
}

/**
 * Adding a Mention while editing a Thread or one of its Thread Responses, once the actor may
 * edit it: a member, anyone the Thread is shared with, and company Admins, as adding a file
 * does. An author who is none of these only edits the text. Mentions already there stay.
 */
export function canMentionInEdit(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadShareState,
): Decision {
  const read = canReadChannel(actor, channel);
  if (!read.allow) return read;
  if (channel.isMember || actor.role === 'admin' || isSharedWithActor(channel, thread)) {
    return allow();
  }
  return deny({
    kind: 'refused',
    message: 'Add yourself to this Thread to Mention someone in it, or remove the Mention.',
  });
}

export function requireCanMentionInEdit(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadShareState,
): void {
  requireAllowed(canMentionInEdit(actor, channel, thread));
}

/**
 * Who a save's choices add to the Thread: the newly Mentioned who are in neither the Channel
 * nor the Thread, other than the actor, and marked to be added. Throws when anyone outside
 * has no choice made, so check everything else that could refuse the save first.
 */
export function outsidePeopleToAdd(
  {
    people,
  }: {
    people: ReadonlyMap<string, { name: string; isMember: boolean; isShared: boolean }>;
  },
  actorId: string,
  choices: MentionChoices,
): string[] {
  const outside = [...people].flatMap(([staffId, { name, isMember, isShared }]) =>
    isMember || isShared || staffId === actorId ? [] : [{ staffId, name }],
  );
  const chosen = new Set([...choices.add, ...choices.dontAdd]);
  const unasked = outside.filter(({ staffId }) => !chosen.has(staffId));
  if (unasked.length > 0) throw new MentionOutsideError(unasked);
  const add = new Set(choices.add);
  return outside.map(({ staffId }) => staffId).filter((staffId) => add.has(staffId));
}

/** The @ picker's list follows reading: anyone who can read the Channel may write in it. */
export function canListMentionCandidates(actor: Actor, channel: ChannelAccess): Decision {
  return canReadChannel(actor, channel);
}

export function requireCanListMentionCandidates(actor: Actor, channel: ChannelAccess): void {
  requireAllowed(canListMentionCandidates(actor, channel));
}
