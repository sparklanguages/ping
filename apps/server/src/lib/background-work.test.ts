import { describe, expect, it } from 'vitest';
import { createBackgroundWork } from './background-work';

describe('createBackgroundWork', () => {
  it('settles once all the work is done, work added meanwhile included', async () => {
    const background = createBackgroundWork();
    const done: string[] = [];
    const work = async (name: string, then?: () => void) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      done.push(name);
      then?.();
    };
    background.add(work('first', () => background.add(work('second'))));
    await background.settled();
    expect(done).toEqual(['first', 'second']);
  });

  it('settles at once with nothing running', async () => {
    await expect(createBackgroundWork().settled()).resolves.toBeUndefined();
  });
});
