import { describe, expect, it } from 'vitest';
import { type SavedThreadRow, savedItems } from './saved';

const thread = { id: '00000000-0000-4000-8000-0000000000d1' } as SavedThreadRow;

describe('savedItems', () => {
  it('lists what the server sent, in its order', () => {
    const items = [{ kind: 'thread' as const, thread }];
    expect(savedItems({ items, threads: [thread], nextCursor: null })).toBe(items);
  });

  it('lists the Threads of a server that sends no items', () => {
    expect(savedItems({ threads: [thread], nextCursor: null })).toEqual([
      { kind: 'thread', thread },
    ]);
  });
});
