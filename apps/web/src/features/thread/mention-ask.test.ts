import type { MentionChoices } from '@ping/shared';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api-client';
import { saveAsking } from './mention-ask';

const nuria = { staffId: '00000000-0000-4000-8000-0000000000a1', name: 'Núria Costa' };
const pablo = { staffId: '00000000-0000-4000-8000-0000000000a2', name: 'Pablo Serra' };
const outside = (...people: (typeof nuria)[]) =>
  new ApiError(409, 'Choose.', [], 'mention_outside', people);

describe('saveAsking', () => {
  it('asks nothing when the save goes through', async () => {
    const ask = vi.fn();
    expect(await saveAsking(async () => 'saved', ask)).toBe('saved');
    expect(ask).not.toHaveBeenCalled();
  });

  it('sends again with who to add and who not to', async () => {
    const send = vi
      .fn<(choices: MentionChoices) => Promise<string>>()
      .mockRejectedValueOnce(outside(nuria, pablo))
      .mockResolvedValueOnce('saved');
    expect(await saveAsking(send, async () => [nuria.staffId])).toBe('saved');
    expect(send.mock.calls).toEqual([
      [{ add: [], dontAdd: [] }],
      [{ add: [nuria.staffId], dontAdd: [pablo.staffId] }],
    ]);
  });

  it('asks again about someone who has left meanwhile, keeping the first answers', async () => {
    const send = vi
      .fn<(choices: MentionChoices) => Promise<string>>()
      .mockRejectedValueOnce(outside(nuria))
      .mockRejectedValueOnce(outside(pablo))
      .mockResolvedValueOnce('saved');
    await saveAsking(send, async (people) => people.map((person) => person.staffId));
    expect(send).toHaveBeenLastCalledWith({ add: [nuria.staffId, pablo.staffId], dontAdd: [] });
  });

  it('saves nothing when cancelled, and throws any other failure', async () => {
    const send = vi.fn().mockRejectedValue(outside(nuria));
    expect(await saveAsking(send, async () => null)).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
    const conflict = new ApiError(409, 'Changed.', [], 'conflict');
    await expect(saveAsking(() => Promise.reject(conflict), vi.fn())).rejects.toBe(conflict);
  });
});
