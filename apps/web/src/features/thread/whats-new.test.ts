import { describe, expect, it } from 'vitest';
import { isAtBottom, openAtResponseId, whatsNew } from './whats-new';

const thread = { createdAt: '2026-12-14T09:00:00.000Z' };
const responses = [
  { id: 'r1', createdAt: '2026-12-14T10:00:00.000Z' },
  { id: 'r2', createdAt: '2026-12-15T10:00:00.000Z' },
  { id: 'r3', createdAt: '2026-12-16T10:00:00.000Z' },
  { id: 'r4', createdAt: '2026-12-17T10:00:00.000Z' },
];

describe('whatsNew', () => {
  it('finds nothing new without a Ping', () => {
    expect(whatsNew(thread, responses, null)).toEqual({
      threadIsNew: false,
      firstNewIndex: -1,
      newResponseCount: 0,
    });
  });

  it('marks the Thread Responses from the Ping’s firstAt on as new', () => {
    const ping = { count: 2, firstAt: '2026-12-16T10:00:00.000Z' };
    expect(whatsNew(thread, responses, ping)).toEqual({
      threadIsNew: false,
      firstNewIndex: 2,
      newResponseCount: 2,
    });
  });

  it('counts the Thread Responses under the divider, not the Ping’s count', () => {
    // A Ping's count also counts Mentions, so the two can differ.
    const ping = { count: 5, firstAt: '2026-12-17T10:00:00.000Z' };
    expect(whatsNew(thread, responses, ping).newResponseCount).toBe(1);
  });

  it('marks the Thread itself as new when the Ping began with it', () => {
    const ping = { count: 5, firstAt: thread.createdAt };
    expect(whatsNew(thread, responses, ping)).toEqual({
      threadIsNew: true,
      firstNewIndex: 0,
      newResponseCount: 4,
    });
  });

  it('finds nothing new when the Ping began after every Thread Response', () => {
    // A Mention added in an edit, or a reaction, Pings after everything already in the Thread.
    const ping = { count: 1, firstAt: '2026-12-18T10:00:00.000Z' };
    expect(whatsNew(thread, responses, ping)).toEqual({
      threadIsNew: false,
      firstNewIndex: -1,
      newResponseCount: 0,
    });
  });
});

describe('openAtResponseId', () => {
  const pingAt = (firstAt: string) => ({ count: 1, firstAt });

  it('opens at the first new Thread Response when there is a Ping', () => {
    const news = whatsNew(thread, responses, pingAt('2026-12-16T10:00:00.000Z'));
    expect(openAtResponseId(responses, news, undefined)).toBe('r3');
  });

  it('opens at the top without a Ping', () => {
    const news = whatsNew(thread, responses, null);
    expect(openAtResponseId(responses, news, undefined)).toBeNull();
  });

  it('leaves a search result or Thread Response link to scroll to its own target', () => {
    const news = whatsNew(thread, responses, pingAt('2026-12-16T10:00:00.000Z'));
    expect(openAtResponseId(responses, news, 'r1')).toBeNull();
  });

  it('opens at the top when the Thread itself is new', () => {
    const news = whatsNew(thread, responses, pingAt(thread.createdAt));
    expect(openAtResponseId(responses, news, undefined)).toBeNull();
  });

  it('opens at the top when the Ping has no new Thread Response', () => {
    const news = whatsNew(thread, responses, pingAt('2026-12-18T10:00:00.000Z'));
    expect(openAtResponseId(responses, news, undefined)).toBeNull();
  });
});

describe('isAtBottom', () => {
  it('is at the bottom when scrolled all the way down', () => {
    expect(isAtBottom({ scrollHeight: 2000, scrollTop: 1400, clientHeight: 600 })).toBe(true);
  });

  it('allows a few pixels of slack', () => {
    expect(isAtBottom({ scrollHeight: 2000, scrollTop: 1390, clientHeight: 600 })).toBe(true);
  });

  it('is at the bottom when nothing overflows', () => {
    expect(isAtBottom({ scrollHeight: 400, scrollTop: 0, clientHeight: 600 })).toBe(true);
  });

  it('is not at the bottom when scrolled up', () => {
    expect(isAtBottom({ scrollHeight: 2000, scrollTop: 800, clientHeight: 600 })).toBe(false);
  });
});
