import { isIP } from 'node:net';

/**
 * Request headers that carry the client's IP. Only ones the hosting proxy sets and
 * overwrites are trusted: Fly sets Fly-Client-IP. X-Forwarded-For is left out, because
 * any client can send it. Better Auth's rate limiter keys on the same list.
 */
export const CLIENT_IP_HEADERS = ['fly-client-ip'];

/** The request's client IP, or null when no trusted header carries a valid one. */
export function clientIp(headers: Headers | undefined): string | null {
  for (const name of CLIENT_IP_HEADERS) {
    const value = headers?.get(name)?.trim();
    if (value && isIP(value)) return value;
  }
  return null;
}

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
