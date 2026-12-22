// Saving a post that may Mention people in neither the Channel nor the Thread. The server
// says who they are, so the save is sent first and asked about only when it's refused.
import { MENTION_OUTSIDE, type MentionChoices, type OutsidePerson } from '@ping/shared';
import { ApiError } from '../../lib/api-client';

/** The people to add to the Thread, of those asked about, or null to cancel the save. */
export type Ask = (people: OutsidePerson[]) => Promise<string[] | null>;

/**
 * Sends a save, asking about each group of people it's refused for and sending it again with
 * the answers. Null when they cancelled, so nothing was saved. Every other failure is thrown.
 */
export async function saveAsking<T>(
  send: (mentionChoices: MentionChoices) => Promise<T>,
  ask: Ask,
): Promise<T | null> {
  const choices: MentionChoices = { add: [], dontAdd: [] };
  for (;;) {
    try {
      return await send({ add: [...choices.add], dontAdd: [...choices.dontAdd] });
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== MENTION_OUTSIDE) throw error;
      const add = await ask(error.people);
      if (!add) return null;
      choices.add.push(...add);
      choices.dontAdd.push(
        ...error.people.map((person) => person.staffId).filter((staffId) => !add.includes(staffId)),
      );
    }
  }
}
