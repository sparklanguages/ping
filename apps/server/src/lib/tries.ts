// Counting tries per key (a Staff member, an email, a client's IP) in fixed windows. Counts
// live in memory, so a restart resets them: Ping runs exactly one Machine (fly.prod.toml).

/** Keys one counter holds at once: far more than Spark needs, about 2 MB when full. */
const MAX_KEYS = 10_000;

export type Tries = {
  /** Takes a try, or answers undefined when none is left. Call the result to give it back. */
  take(key: string): (() => void) | undefined;
  /** Forgets a key's tries. */
  clear(key: string): void;
  /** How many keys it holds. */
  size(): number;
};

/**
 * Counts tries per key, `max` in each window, which starts at the key's first try. A try is
 * taken before the work it guards, so requests sent at once can't get more than ones sent
 * one after another, and given back when it shouldn't count.
 */
export function createTries(options: {
  max: number;
  windowMs: number;
  maxKeys?: number;
  now?: () => number;
}): Tries {
  const now = options.now ?? Date.now;
  const maxKeys = options.maxKeys ?? MAX_KEYS;
  // In the order their windows started, so the ones to forget come first.
  const windows = new Map<string, { start: number; count: number }>();

  /** Drops ended windows, and the oldest ones while there's no room for another key. */
  function makeRoom(time: number) {
    for (const [key, { start }] of windows) {
      if (time - start < options.windowMs && windows.size < maxKeys) return;
      windows.delete(key);
    }
  }

  return {
    take(key) {
      const time = now();
      let current = windows.get(key);
      if (!current || time - current.start >= options.windowMs) {
        windows.delete(key);
        makeRoom(time);
        current = { start: time, count: 0 };
        windows.set(key, current);
      }
      if (current.count >= options.max) return undefined;
      const taken = current;
      taken.count += 1;
      let givenBack = false;
      return () => {
        if (givenBack) return;
        givenBack = true;
        taken.count -= 1;
      };
    },
    clear: (key) => void windows.delete(key),
    size: () => windows.size,
  };
}
