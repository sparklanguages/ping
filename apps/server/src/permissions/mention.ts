// Mentions (permissions.md › Threads, Thread Responses and Attachments: "Mention someone").
// Whoever may post may Mention any active Staff member. A Mention gives no access: someone
// outside a Private channel who isn't added to the Thread can't read it, and gets no Ping.
import type { MentionChoices, StaffState } from '@ping/shared';
import { MentionOutsideError } from '../lib/errors';
import type { Actor } from './actor';
import { canSeeChannel, isAdminInChannel, type SeeChannelAccess } from './channel';
import { allow, type Decision, deny, requireAllowed } from './decision';
import { canReadThread, type ThreadChannelAccess, type ThreadShareState } from './thread';
import { isSharedWithActor } from './thread-share';

export const MENTION_REFUSED =
  'You can only Mention active Staff members. Remove the Mention and try again.';

/** The Mentioned person, as the decision needs them. Undefined when there's no such person. */
export type MentionTarget = { state: StaffState } | undefined;

/** Whether this person can be Mentioned. */
export function canMention(_actor: Actor, mentioned: MentionTarget): Decision {
  if (mentioned?.state === 'active') return allow();
  return deny({ kind: 'refused', message: MENTION_REFUSED });
}

function requireCanMention(actor: Actor, mentioned: MentionTarget): void {
  requireAllowed(canMention(actor, mentioned));
}

/**
 * Checks everyone a save newly Mentions. People it already Mentioned stay, even if they've
 * since been Deactivated, so editing an old post never fails on them.
 */
export function requireCanMentionEach(
  actor: Actor,
  plan: {
    changes: { added: readonly string[] };
    people: ReadonlyMap<string, NonNullable<MentionTarget>>;
  },
): void {
  for (const staffId of plan.changes.added) {
    requireCanMention(actor, plan.people.get(staffId));
  }
}

/**
 * Adding a Mention while editing a Thread or one of its Thread Responses, once the actor may
 * edit it: a member, anyone the Thread is shared with, and company Admins in a Channel they
 * can read, as adding a file does. An author who is none of these only edits the text. Mentions already there stay.
 */
export function canMentionInEdit(
  actor: Actor,
  channel: ThreadChannelAccess,
  thread: ThreadShareState,
): Decision {
  const read = canReadThread(actor, channel, thread);
  if (!read.allow) return read;
  if (channel.isMember || isAdminInChannel(actor, channel) || isSharedWithActor(channel, thread)) {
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

/** The @ picker's list: anyone who may write in the Channel, or in a Thread of it. */
export function canListMentionCandidates(actor: Actor, channel: SeeChannelAccess): Decision {
  return canSeeChannel(actor, channel);
}

export function requireCanListMentionCandidates(actor: Actor, channel: SeeChannelAccess): void {
  requireAllowed(canListMentionCandidates(actor, channel));
}
