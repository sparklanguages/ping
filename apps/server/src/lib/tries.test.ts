import { describe, expect, it } from 'vitest';
import { createTries } from './tries';

const WINDOW = 15 * 60 * 1000;

describe('createTries', () => {
  it('allows `max` wrong tries in a window, then none until it ends', () => {
    let time = 0;
    const tries = createTries({ max: 2, windowMs: WINDOW, now: () => time });
    expect(tries.take('rosa')).toBeDefined();
    expect(tries.take('rosa')).toBeDefined();
    time = WINDOW - 1;
    expect(tries.take('rosa')).toBeUndefined();
    time = WINDOW;
    expect(tries.take('rosa')).toBeDefined();
  });

  it('counts each key apart', () => {
    const tries = createTries({ max: 1, windowMs: WINDOW, now: () => 0 });
    tries.take('rosa');
    expect(tries.take('rosa')).toBeUndefined();
    expect(tries.take('jordi')).toBeDefined();
  });

  it('doesn’t count a try given back, and keeps the wrong ones', () => {
    const tries = createTries({ max: 2, windowMs: WINDOW, now: () => 0 });
    tries.take('rosa');
    for (let i = 0; i < 5; i++) {
      const giveBack = tries.take('rosa');
      expect(giveBack).toBeDefined();
      giveBack?.();
    }
    tries.take('rosa');
    expect(tries.take('rosa')).toBeUndefined();
  });

  it('starts again once cleared', () => {
    const tries = createTries({ max: 1, windowMs: WINDOW, now: () => 0 });
    tries.take('rosa');
    tries.clear('rosa');
    expect(tries.take('rosa')).toBeDefined();
  });

  it('forgets keys whose window has ended', () => {
    let time = 0;
    const tries = createTries({ max: 1, windowMs: WINDOW, now: () => time });
    tries.take('rosa');
    time = WINDOW / 2;
    tries.take('jordi');
    time = WINDOW;
    tries.take('laura');
    expect(tries.size()).toBe(2);
    expect(tries.take('jordi')).toBeUndefined();
  });

  it('keeps at most `maxKeys` keys, forgetting the one that started first', () => {
    let time = 0;
    const tries = createTries({ max: 1, windowMs: WINDOW, maxKeys: 2, now: () => time });
    for (const key of ['rosa', 'jordi', 'laura']) {
      tries.take(key);
      time += 1;
    }
    expect(tries.size()).toBe(2);
    expect(tries.take('jordi')).toBeUndefined();
    expect(tries.take('laura')).toBeUndefined();
    expect(tries.take('rosa')).toBeDefined();
  });

  it('orders keys by when their window started, not when they were first seen', () => {
    let time = 0;
    const tries = createTries({ max: 1, windowMs: WINDOW, maxKeys: 2, now: () => time });
    tries.take('rosa');
    time = 1;
    tries.take('jordi');
    time = WINDOW;
    tries.take('rosa');
    tries.take('laura');
    expect(tries.take('rosa')).toBeUndefined();
  });
});
