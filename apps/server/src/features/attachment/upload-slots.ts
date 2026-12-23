// How many Attachments the server takes in at once. Each one is held in memory while it's
// checked and stored, and prod has 256 MB, so the rest wait for a slot before their bodies
// are read. Slots live in memory: Ping runs exactly one Machine (fly.prod.toml).
import { UploadsBusyError } from '../../lib/errors';

type Limits = {
  /** Slots for everyone together. */
  total: number;
  /** Slots one Staff member can have at a time. */
  perStaff: number;
  /** How many more of one Staff member's uploads can wait; any others are refused at once. */
  waitingPerStaff: number;
  /** How long an upload waits before it's refused. */
  maxWaitMs: number;
};

type Waiter = { staffId: string; start: () => void };

export type UploadSlots = {
  /**
   * Waits for a slot and answers with what releases it, which is safe to call twice. Throws
   * UploadsBusyError after the longest wait, or once `closed` says the client has gone.
   */
  take(staffId: string, closed?: AbortSignal): Promise<() => void>;
};

export function createUploadSlots({
  total,
  perStaff,
  waitingPerStaff,
  maxWaitMs,
}: Limits): UploadSlots {
  /** Who holds a slot, once for each slot they hold. */
  const holders: string[] = [];
  /** First come, first served, except that a Staff member at their limit is passed over. */
  let waiting: Waiter[] = [];

  const countOf = (staffId: string) => holders.filter((holder) => holder === staffId).length;
  const hasRoom = (staffId: string) => holders.length < total && countOf(staffId) < perStaff;

  function hold(staffId: string): () => void {
    holders.push(staffId);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      holders.splice(holders.indexOf(staffId), 1);
      waiting.find((waiter) => hasRoom(waiter.staffId))?.start();
    };
  }

  return {
    async take(staffId, closed) {
      if (closed?.aborted) throw new UploadsBusyError();
      if (hasRoom(staffId)) return hold(staffId);
      if (waiting.filter((waiter) => waiter.staffId === staffId).length >= waitingPerStaff) {
        throw new UploadsBusyError();
      }
      return new Promise((resolve, reject) => {
        const leave = () => {
          waiting = waiting.filter((other) => other !== waiter);
          clearTimeout(timer);
          closed?.removeEventListener('abort', refuse);
        };
        const refuse = () => {
          leave();
          reject(new UploadsBusyError());
        };
        const waiter: Waiter = {
          staffId,
          start: () => {
            leave();
            resolve(hold(staffId));
          },
        };
        const timer = setTimeout(refuse, maxWaitMs);
        closed?.addEventListener('abort', refuse);
        waiting.push(waiter);
      });
    },
  };
}
