// Work a request starts but doesn't wait for, such as a password reset email. Kept track of
// so that a shutdown, or a test, can wait for it.

export type BackgroundWork = {
  /** Keeps track of `work`, which reports its own failures: it must never reject. */
  add(work: Promise<void>): void;
  /** Resolves once everything added so far, and meanwhile, is done. */
  settled(): Promise<void>;
};

export function createBackgroundWork(): BackgroundWork {
  const running = new Set<Promise<void>>();
  return {
    add(work) {
      const tracked = work.finally(() => running.delete(tracked));
      running.add(tracked);
    },
    async settled() {
      while (running.size > 0) await Promise.allSettled(running);
    },
  };
}
