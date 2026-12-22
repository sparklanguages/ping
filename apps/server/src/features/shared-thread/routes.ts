// The Shared Thread routes. Each follows the exemplar (features/channel/routes.ts):
// signedIn, validate(), all the work in withActorTx with a require… helper inside it, then
// publish() after a change commits.
//
// - sharedThreadRoutes, mounted at /api/shared-threads: the Shared Threads screen and its
//   count.
// - shareRoutes, mounted at /api/channels/:channelId/threads/:threadId/share: the actor's
//   own share, which they can remove. Starting a Thread without being a member adds it
//   (features/thread/routes.ts).
import { listSharedThreadsQuery, threadParams } from '@ping/shared';
import { Hono } from 'hono';
import type { Auth } from '../../auth';
import { createWithActorTx, signedIn } from '../../auth/actor';
import type { Database } from '../../db';
import { NotFoundError } from '../../lib/errors';
import { publish } from '../../lib/sse/publish';
import { validate } from '../../lib/validate';
import {
  requireCanListSharedWithSelf,
  requireCanRemoveSelfFromThread,
} from '../../permissions/thread-share';
import {
  findSharedChannel,
  listSharedThreads,
  removeOwnShare,
  summariseSharedThreads,
} from './queries';

type Options = { auth: Auth; database: Database };

/** The Threads shared with the Staff member, and how many are open. */
export function sharedThreadRoutes({ auth, database }: Options) {
  const withActorTx = createWithActorTx(database);

  return (
    new Hono()
      .get('/', signedIn(auth), validate('query', listSharedThreadsQuery), async (c) => {
        const view = c.req.valid('query');
        const page = await withActorTx(c, (ctx) => {
          requireCanListSharedWithSelf(ctx.actor);
          return listSharedThreads(ctx, view);
        });
        return c.json(page);
      })

      // The count in the sidebar. The list comes a page at a time, and filtered, so it can't
      // be counted from that.
      .get('/summary', signedIn(auth), async (c) => {
        const summary = await withActorTx(c, (ctx) => {
          requireCanListSharedWithSelf(ctx.actor);
          return summariseSharedThreads(ctx);
        });
        return c.json(summary);
      })
  );
}

/** Stop a Thread being shared with yourself. */
export function shareRoutes({ auth, database }: Options) {
  const withActorTx = createWithActorTx(database);

  return (
    new Hono()
      // Leaves any open Ping alone. Removing yourself again changes nothing.
      .delete('/', signedIn(auth), validate('param', threadParams), async (c) => {
        const { channelId, threadId } = c.req.valid('param');
        const staffId = await withActorTx(c, async (ctx) => {
          const access = await findSharedChannel(ctx, channelId, threadId);
          if (!access) throw new NotFoundError();
          requireCanRemoveSelfFromThread(ctx.actor, access);
          await removeOwnShare(ctx, threadId);
          return ctx.actor.staffId;
        });
        // Only they see who it's shared with now, so only their own sessions need telling.
        publish({ kind: 'share.changed', staffId });
        return c.body(null, 204);
      })
  );
}
