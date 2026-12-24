// Limits on requests whose body is still arriving: how long each may take, and how many one
// client may have at once. This sits in front of Hono, so it covers every route, and a body
// that no route reads.
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { clientIp } from '../auth/client-ip';
import { errorResponse, TooManyRequestsError } from './errors';

/** How long a body may take to arrive. The largest is 1 MiB, Attachments aside. */
const BODY_ARRIVAL_MS = 30_000;
/** Bodies one client may have arriving at once. A whole office can share one address. */
const MAX_ARRIVING_BODIES = 30;
/** How long a refused client gets to read its answer before the connection closes. */
const CLOSE_AFTER_MS = 500;

/**
 * Who an address counts as. One IPv6 customer gets at least a /64, so its first four groups
 * count together.
 */
export function clientKey(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head = '', tail] = ip.toLowerCase().split('::');
  const groups = (part: string) => (part ? part.split(':') : []);
  const start = groups(head);
  const end = tail === undefined ? [] : groups(tail);
  const zeros = Array<string>(Math.max(0, 8 - start.length - end.length)).fill('0');
  return [...start, ...zeros, ...end]
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(':');
}

/** What Hono's `c.env` holds. Set by @hono/node-server; a request made in-process has none. */
function incomingOf(env: unknown): IncomingMessage | undefined {
  return ((env ?? {}) as { incoming?: IncomingMessage }).incoming;
}

/** How to lift the limits from each request that is under them. */
const lifts = new WeakMap<IncomingMessage, () => void>();

/**
 * Takes a request out of these limits, for a route that has checked who is asking and limits
 * its own body. Takes Hono's `c.env`.
 */
export function liftBodyLimits(env: unknown): void {
  const incoming = incomingOf(env);
  if (incoming) lifts.get(incoming)?.();
}

function hasBody({ headers }: IncomingMessage): boolean {
  return headers['transfer-encoding'] !== undefined || Number(headers['content-length'] ?? 0) > 0;
}

/** Whether a request's connection closed before its whole body arrived. Takes Hono's `c.env`. */
export function bodyWasCutOff(env: unknown): boolean {
  const incoming = incomingOf(env);
  return incoming?.destroyed === true && !incoming.complete;
}

function requestKey({ headers }: IncomingMessage): string {
  const flyIp = headers['fly-client-ip'];
  const ip = clientIp(
    typeof flyIp === 'string' ? new Headers({ 'fly-client-ip': flyIp }) : undefined,
  );
  // Without a trusted IP header (local development), everyone counts as one client.
  return ip ? clientKey(ip) : 'unknown';
}

/** Answers 429 in the usual envelope, then closes the connection. */
function refuse(req: IncomingMessage, res: ServerResponse): void {
  const refusal = errorResponse(new TooManyRequestsError());
  res.writeHead(429, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    connection: 'close',
  });
  res.end(JSON.stringify(refusal?.body));
  req.resume();
  const timer = setTimeout(() => req.socket.destroy(), CLOSE_AFTER_MS);
  req.once('close', () => clearTimeout(timer));
}

/** `listener`, closing requests whose body is late and refusing a client that has too many. */
export function limitArrivingBodies(
  listener: (req: IncomingMessage, res: ServerResponse) => unknown,
  { arrivalMs = BODY_ARRIVAL_MS, maxPerClient = MAX_ARRIVING_BODIES } = {},
): RequestListener {
  const arriving = new Map<string, number>();

  return (req, res) => {
    if (!hasBody(req)) {
      listener(req, res);
      return;
    }
    const key = requestKey(req);
    const count = arriving.get(key) ?? 0;
    if (count >= maxPerClient) {
      refuse(req, res);
      return;
    }
    arriving.set(key, count + 1);

    const timer = setTimeout(() => {
      if (req.complete) return;
      // As Node does for its own time limits: the handler may be waiting for the body, so
      // the answer goes straight to the socket.
      if (!res.headersSent && req.socket.writable) {
        req.socket.write('HTTP/1.1 408 Request Timeout\r\nConnection: close\r\n\r\n');
      }
      req.socket.destroySoon();
    }, arrivalMs);
    let limited = true;
    const lift = () => {
      if (!limited) return;
      limited = false;
      clearTimeout(timer);
      const left = (arriving.get(key) ?? 1) - 1;
      if (left > 0) arriving.set(key, left);
      else arriving.delete(key);
    };
    lifts.set(req, lift);
    // Once the body has been read, or the connection has gone.
    req.once('close', lift);
    listener(req, res);
  };
}
