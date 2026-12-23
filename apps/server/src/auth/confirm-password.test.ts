import { describe, expect, it } from 'vitest';
import { createPasswordTries } from './confirm-password';

const WINDOW = 15 * 60 * 1000;

describe('createPasswordTries', () => {
  it('allows `max` wrong tries in a window, then none until it ends', () => {
    let time = 0;
    const tries = createPasswordTries({ max: 2, windowMs: WINDOW, now: () => time });
    expect(tries.take('rosa')).toBeDefined();
    expect(tries.take('rosa')).toBeDefined();
    time = WINDOW - 1;
    expect(tries.take('rosa')).toBeUndefined();
    time = WINDOW;
    expect(tries.take('rosa')).toBeDefined();
  });

  it('counts each Staff member apart', () => {
    const tries = createPasswordTries({ max: 1, windowMs: WINDOW, now: () => 0 });
    tries.take('rosa');
    expect(tries.take('rosa')).toBeUndefined();
    expect(tries.take('jordi')).toBeDefined();
  });

  it('doesn’t count a try given back, and keeps the wrong ones', () => {
    const tries = createPasswordTries({ max: 2, windowMs: WINDOW, now: () => 0 });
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
    const tries = createPasswordTries({ max: 1, windowMs: WINDOW, now: () => 0 });
    tries.take('rosa');
    tries.clear('rosa');
    expect(tries.take('rosa')).toBeDefined();
  });
});
