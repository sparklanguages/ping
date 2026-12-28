// The live-update hub: fans published events out, in memory, to every open stream. Ping
// runs exactly one app instance (platform.md › Consequences to respect), so there is no
// database table and no LISTEN, and Neon can sleep while streams sit idle.
//
// Each client decides, per event, whether its Staff member may receive it (`receive`, a
// short transaction of its own), so the hub knows nothing about permissions or the
// database. Each client's events go through its own queue, so they arrive in order however
// long each check takes.
import { randomUUID } from 'node:crypto';
import type { LiveEvent } from '@ping/shared';

/**
 * What a client's Staff member may do with an event: get it, not get it, or be cut off
 * (`gone`: Deactivated; `signed-out`: the session that opened the stream has ended).
 */
export type Receive = (event: LiveEvent) => Promise<'deliver' | 'skip' | 'gone' | 'signed-out'>;

/**
 * One frame down a stream, each with the ID a reconnect resumes from: a change; a resync
 * (refetch everything); or a position, telling a new client where it starts, so it can
 * resume even before it has received a change.
 */
export type LiveFrame =
  | { type: 'change'; id: string; event: LiveEvent }
  | { type: 'resync'; id: string }
  | { type: 'position'; id: string };

/** One open stream. */
export type LiveClient = {
  /** Who it belongs to in the log, by ID only: `staff <id>`. */
  label?: string;
  /** The session that opened it, for endSession. */
  sessionId?: string;
  receive: Receive;
  send(frame: LiveFrame): Promise<void> | void;
  heartbeat(): Promise<void> | void;
  close(): void;
};

/** Every 25 seconds: inside the 20–30 seconds product.md asks for. */
const HEARTBEAT_MS = 25_000;

/** How many recent events a reconnecting client can catch up on. */
const BUFFER_SIZE = 1000;

type Entry = { seq: number; event: LiveEvent };

type Connection = { client: LiveClient; queue: Promise<void>; open: boolean };

/** Why a stream closed, for its log line. */
type CloseReason = 'the browser left' | 'Deactivated' | 'signed out' | 'a check or write failed';

export function createLiveHub(
  options: {
    /** Tells this boot's event IDs apart from the last's, so a restart can't be mistaken for "nothing missed". */
    bootId?: string;
    bufferSize?: number;
    /** Sentry, for a check or a write that failed. */
    reportError?: (error: unknown) => void;
    /**
     * One line per stream opened and closed, never per event or heartbeat: the console,
     * which ships it to Sentry Logs (ADR 0012).
     */
    log?: (line: string) => void;
  } = {},
) {
  const bootId = options.bootId ?? randomUUID();
  const bufferSize = options.bufferSize ?? BUFFER_SIZE;
  const reportError = options.reportError ?? (() => undefined);
  const log = options.log ?? ((line: string) => console.info(line));
  const connections = new Set<Connection>();
  const watchers = new Set<(event: LiveEvent) => void>();
  const buffer: Entry[] = [];
  let seq = 0;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  const idOf = (at: number) => `${bootId}:${at}`;

  /** Closes a connection once: a cut-off drops it, then the browser leaving drops it again. */
  function drop(connection: Connection, reason: CloseReason) {
    connection.open = false;
    if (!connections.delete(connection)) return;
    log(
      `Live stream closed for ${connection.client.label ?? 'a client'} (${reason}), ${connections.size} open`,
    );
    if (connections.size === 0 && heartbeat) {
      clearInterval(heartbeat);
      heartbeat = undefined;
    }
  }

  /** Closes a stream from the server's end. */
  function cutOff(connection: Connection, reason: CloseReason) {
    drop(connection, reason);
    connection.client.close();
  }

  /** Runs `step` after everything already queued for this client, never throwing. */
  function enqueue(connection: Connection, step: () => Promise<void> | void) {
    connection.queue = connection.queue.then(async () => {
      if (!connection.open) return;
      try {
        await step();
      } catch (error) {
        reportError(error);
        cutOff(connection, 'a check or write failed');
      }
    });
  }

  function deliver(connection: Connection, entry: Entry) {
    enqueue(connection, async () => {
      const decision = await connection.client.receive(entry.event);
      if (!connection.open) return;
      if (decision === 'gone') {
        cutOff(connection, 'Deactivated');
      } else if (decision === 'signed-out') {
        cutOff(connection, 'signed out');
      } else if (decision === 'deliver') {
        await connection.client.send({
          type: 'change',
          id: idOf(entry.seq),
          event: entry.event,
        });
      }
    });
  }

  /** The buffered events after `lastEventId`, or undefined when they can't be replayed. */
  function missedSince(lastEventId: string): Entry[] | undefined {
    const match = /^(.+):(\d+)$/.exec(lastEventId);
    if (!match || match[1] !== bootId) return undefined;
    const last = Number(match[2]);
    const oldest = buffer[0]?.seq ?? seq + 1;
    if (last > seq || last + 1 < oldest) return undefined;
    return buffer.filter((entry) => entry.seq > last);
  }

  return {
    /** Sends an event to every client that may receive it. Never throws and never waits. */
    publish(event: LiveEvent): void {
      seq += 1;
      const entry = { seq, event };
      buffer.push(entry);
      if (buffer.length > bufferSize) buffer.shift();
      for (const watcher of watchers) watcher(event);
      for (const connection of connections) deliver(connection, entry);
    },

    /**
     * Opens a client's stream. With `lastEventId` (a reconnect), it first replays what the
     * client missed, or tells it to resync when that can't be replayed. Returns disconnect.
     */
    connect(client: LiveClient, lastEventId?: string): () => void {
      const connection: Connection = { client, queue: Promise.resolve(), open: true };
      // Registered and replayed in one synchronous step, so nothing published meanwhile is
      // lost or sent twice.
      connections.add(connection);
      const now = idOf(seq);
      const missed = lastEventId === undefined ? undefined : missedSince(lastEventId);
      if (lastEventId === undefined)
        enqueue(connection, () => client.send({ type: 'position', id: now }));
      else if (missed) for (const entry of missed) deliver(connection, entry);
      else enqueue(connection, () => client.send({ type: 'resync', id: now }));
      const start =
        lastEventId === undefined
          ? 'new'
          : missed
            ? `resumed, ${missed.length} events to replay`
            : 'resumed too late to replay, told to resync';
      log(
        `Live stream opened for ${client.label ?? 'a client'} (${start}), ${connections.size} open`,
      );
      heartbeat ??= setInterval(() => {
        for (const open of connections) enqueue(open, () => open.client.heartbeat());
      }, HEARTBEAT_MS);
      heartbeat.unref?.();
      return () => drop(connection, 'the browser left');
    },

    /** Closes the streams a session opened, now that it has ended. */
    endSession(sessionId: string): void {
      for (const connection of connections) {
        if (connection.client.sessionId === sessionId) cutOff(connection, 'signed out');
      }
    },

    /** Calls `watcher` with every published event: the publish-coverage check. Returns stop. */
    watch(watcher: (event: LiveEvent) => void): () => void {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
  };
}
