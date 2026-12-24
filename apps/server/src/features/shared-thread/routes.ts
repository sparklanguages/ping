// The Shared Thread routes. Each follows the exemplar (features/channel/routes.ts):
// signedIn, validate(), all the work in withActorTx with a require… helper inside it, then
// publish() after a change commits.
//
// - sharedThreadRoutes, mounted at /api/shared-threads: the Shared Threads screen and its
//   count.
// - shareRoutes, mounted at /api/channels/:channelId/threads/:threadId/share: who the Thread
//   is shared with. Starting a Thread without being a member, and Mentioning someone outside
//   it, add people too (features/thread and features/thread-response).
import { listSharedThreadsQuery, threadParams, threadShareParams } from '@ping/shared';
import { Hono } from 'hono';
import type { Auth } from '../../auth';
import { type ActorTx, createWithActorTx, signedIn } from '../../auth/actor';
import type { Database } from '../../db';
import { lockChannelMembership } from '../../db/lock-channel-membership';
import { lockThread } from '../../db/lock-thread';
import { addShares } from '../../db/thread-share';
import { NotFoundError } from '../../lib/errors';
import { publish } from '../../lib/sse/publish';
import { validate } from '../../lib/validate';
import {
  requireCanAddSelfToThread,
  requireCanAddToThread,
  requireCanListSharedWithSelf,
  requireCanRemoveSelfFromThread,
  requireCanUnshareThread,
} from '../../permissions/thread-share';
import { pingNewlyShared } from '../../system-actions';
import {
  findPersonToAdd,
  findSharedBy,
  findSharedChannel,
  listSharedThreads,
  removeShare,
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

/** Who a Thread is shared with: add or remove yourself, or someone else. */
export function shareRoutes({ auth, database }: Options) {
  const withActorTx = createWithActorTx(database);

  /** Tells everyone reading the Thread, and the person themself, wherever they are. */
  function publishShare(
    { channelId, threadId }: { channelId: string; threadId: string },
    staffId: string,
  ) {
    publish({ kind: 'thread.changed', channelId, threadId });
    publish({ kind: 'share.changed', staffId });
  }

  /**
   * The Thread, read under both locks: the Channel's, so nobody is added while it turns
   * Private, then the Thread's, so nobody posts after being unshared or is added by someone
   * just unshared. A Private channel's Thread the actor can't read is missing.
   */
  async function lockedAccess(
    ctx: ActorTx,
    { channelId, threadId }: { channelId: string; threadId: string },
  ) {
    await lockChannelMembership(ctx.tx, channelId);
    await lockThread(ctx.tx, threadId);
    const access = await findSharedChannel(ctx, channelId, threadId);
    if (!access) throw new NotFoundError();
    return access;
  }

  return (
    new Hono()
      // Add yourself, which Pings nobody. It changes nothing for a member, or someone it's
      // shared with already.
      .put('/', signedIn(auth), validate('param', threadParams), async (c) => {
        const where = c.req.valid('param');
        const added = await withActorTx(c, async (ctx) => {
          const access = await lockedAccess(ctx, where);
          requireCanAddSelfToThread(ctx.actor, access, access);
          if (access.isMember || access.isShared) return [];
          const { visibility } = access;
          return addShares(ctx.tx, ctx.actor.staffId, { ...where, visibility }, [
            ctx.actor.staffId,
          ]);
        });
        for (const staffId of added) publishShare(where, staffId);
        return c.body(null, 204);
      })

      // Remove yourself. In a Public channel it leaves any open Ping alone, and doing it again
      // changes nothing. A Private channel's Thread is gone for them, with their Ping on it.
      .delete('/', signedIn(auth), validate('param', threadParams), async (c) => {
        const where = c.req.valid('param');
        const removed = await withActorTx(c, async (ctx) => {
          const access = await lockedAccess(ctx, where);
          requireCanRemoveSelfFromThread(ctx.actor, access, access);
          const { staffId } = ctx.actor;
          const { visibility } = access;
          return (await removeShare(ctx, { ...where, visibility }, staffId)) ? staffId : undefined;
        });
        if (removed) publishShare(where, removed);
        return c.body(null, 204);
      })

      // Add someone else, which Pings them once. It changes nothing, and Pings nobody, when
      // they're a member or it's shared with them already, as it is with a non-member who adds
      // themself in a Private channel.
      .put('/:staffId', signedIn(auth), validate('param', threadShareParams), async (c) => {
        const { staffId, ...where } = c.req.valid('param');
        const added = await withActorTx(c, async (ctx) => {
          const access = await lockedAccess(ctx, where);
          const target = await findPersonToAdd(ctx, where.channelId, staffId);
          requireCanAddToThread(ctx.actor, access, access, target);
          if (target.isMember) return false;
          if (staffId === ctx.actor.staffId && access.isShared) return false;
          const { visibility } = access;
          const shared = await addShares(ctx.tx, ctx.actor.staffId, { ...where, visibility }, [
            staffId,
          ]);
          if (shared.length === 0) return false;
          await pingNewlyShared(ctx.tx, where.threadId);
          return true;
        });
        if (added) {
          publishShare(where, staffId);
          publish({ kind: 'ping.changed', ...where });
        }
        return c.body(null, 204);
      })

      // Unshare it with someone. Leaves any open Ping of theirs alone in a Public channel; in a
      // Private one it goes, because they can't read the Thread any more.
      .delete('/:staffId', signedIn(auth), validate('param', threadShareParams), async (c) => {
        const { staffId, ...where } = c.req.valid('param');
        const removed = await withActorTx(c, async (ctx) => {
          const access = await lockedAccess(ctx, where);
          requireCanUnshareThread(ctx.actor, access, {
            staffId,
            sharedBy: await findSharedBy(ctx, where.threadId, staffId),
            threadAuthorId: access.threadAuthorId,
            isShared: access.isShared,
          });
          return removeShare(ctx, { ...where, visibility: access.visibility }, staffId);
        });
        if (removed) publishShare(where, staffId);
        return c.body(null, 204);
      })
  );
}
