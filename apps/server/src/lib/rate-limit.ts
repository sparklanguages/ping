// A fixed-window rate limiter for Ping's own routes, keyed by the client's IP. Better
// Auth's limiter covers only /api/auth/*. Counts live in memory (lib/tries.ts), so a restart
// resets them. Better Auth's limiter keeps its counts in the rate_limit table instead (#129).
import { createMiddleware } from 'hono/factory';
import { clientIp, clientKey } from '../auth/client-ip';
import { TooManyRequestsError } from './errors';
import { createTries } from './tries';

export function rateLimit(options: {
  /** Separates one route's counts from another's. */
  name: string;
  max: number;
  windowMs: number;
  now?: () => number;
}) {
  const tries = createTries(options);

  return createMiddleware(async (c, next) => {
    const ip = clientIp(c.req.raw.headers);
    // Without a trusted IP header (local development), everyone shares one bucket.
    const key = `${options.name}:${ip ? clientKey(ip) : 'unknown'}`;
    if (!tries.take(key)) throw new TooManyRequestsError();
    await next();
  });
}
