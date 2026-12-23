import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UploadsBusyError } from '../../lib/errors';
import { createUploadSlots } from './upload-slots';

const limits = { total: 2, perStaff: 1, waitingPerStaff: 2, maxWaitMs: 1000 };

/** Asks for a slot and records when it arrives, so a test can see who is still waiting. */
function ask(slots: ReturnType<typeof createUploadSlots>, staffId: string, signal?: AbortSignal) {
  const asked: { release?: () => void; error?: unknown } = {};
  slots.take(staffId, signal).then(
    (release) => {
      asked.release = release;
    },
    (error: unknown) => {
      asked.error = error;
    },
  );
  return asked;
}

const settle = () => vi.advanceTimersByTimeAsync(0);

describe('createUploadSlots', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives each Staff member one slot at a time, and the next when it is released', async () => {
    const slots = createUploadSlots(limits);
    const first = ask(slots, 'marta');
    const second = ask(slots, 'marta');
    await settle();
    expect(first.release).toBeDefined();
    expect(second.release).toBeUndefined();
    first.release?.();
    await settle();
    expect(second.release).toBeDefined();
  });

  it('gives out no more than the total, first come first served', async () => {
    const slots = createUploadSlots(limits);
    const [marta, jordi, laura, pablo] = ['marta', 'jordi', 'laura', 'pablo'].map((id) =>
      ask(slots, id),
    );
    await settle();
    expect([marta, jordi, laura, pablo].map((asked) => Boolean(asked?.release))).toEqual([
      true,
      true,
      false,
      false,
    ]);
    jordi?.release?.();
    await settle();
    expect(laura?.release).toBeDefined();
    expect(pablo?.release).toBeUndefined();
  });

  it('lets someone else past a Staff member who already has a slot', async () => {
    const slots = createUploadSlots(limits);
    ask(slots, 'marta');
    const waiting = ask(slots, 'marta');
    const jordi = ask(slots, 'jordi');
    await settle();
    expect(waiting.release).toBeUndefined();
    expect(jordi.release).toBeDefined();
  });

  it('counts a slot released twice once', async () => {
    const slots = createUploadSlots({ ...limits, total: 1 });
    const marta = ask(slots, 'marta');
    const jordi = ask(slots, 'jordi');
    const laura = ask(slots, 'laura');
    await settle();
    marta.release?.();
    marta.release?.();
    await settle();
    expect(jordi.release).toBeDefined();
    expect(laura.release).toBeUndefined();
  });

  it('refuses after the longest wait, and forgets who was waiting', async () => {
    const slots = createUploadSlots(limits);
    const first = ask(slots, 'marta');
    const second = ask(slots, 'marta');
    await vi.advanceTimersByTimeAsync(limits.maxWaitMs);
    expect(second.error).toBeInstanceOf(UploadsBusyError);
    first.release?.();
    const third = ask(slots, 'marta');
    await settle();
    expect(third.release).toBeDefined();
  });

  it('refuses at once when a Staff member already has enough waiting', async () => {
    const slots = createUploadSlots(limits);
    const asked = [1, 2, 3, 4].map(() => ask(slots, 'marta'));
    const jordi = ask(slots, 'jordi');
    await settle();
    expect(asked.map((one) => one.error instanceof UploadsBusyError)).toEqual([
      false,
      false,
      false,
      true,
    ]);
    expect(jordi.release).toBeDefined();
  });

  it('drops a waiting upload whose connection closed', async () => {
    const slots = createUploadSlots(limits);
    const first = ask(slots, 'marta');
    const closed = new AbortController();
    const second = ask(slots, 'marta', closed.signal);
    const third = ask(slots, 'marta');
    closed.abort();
    await settle();
    expect(second.error).toBeInstanceOf(UploadsBusyError);
    first.release?.();
    await settle();
    expect(second.release).toBeUndefined();
    expect(third.release).toBeDefined();
  });
});
