import { describe, expect, it } from 'vitest';
import { listSavedQuery, type SavedThreadRow, savedItems } from './saved';

const thread = { id: '00000000-0000-4000-8000-0000000000d1' } as SavedThreadRow;

describe('listSavedQuery', () => {
  it('takes a cursor with when the item was saved, or an older one without', () => {
    expect(listSavedQuery.parse({ after: `${thread.id}_1798408178178123` }).after).toEqual({
      id: thread.id,
      savedAtMicros: '1798408178178123',
    });
    expect(listSavedQuery.parse({ after: thread.id }).after).toEqual({ id: thread.id });
  });

  it.each(['nope', `${thread.id}_`, `${thread.id}_12x`])('refuses the cursor %s', (after) => {
    expect(listSavedQuery.safeParse({ after }).success).toBe(false);
  });
});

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
