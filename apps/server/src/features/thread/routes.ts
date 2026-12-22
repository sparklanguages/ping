// The Thread routes, mounted at /api/channels/:channelId/threads. Each follows the
// exemplar (features/channel/routes.ts): signedIn, validate(), all the work in
// withActorTx with a require… helper inside it, then publish() after a change commits.
import {
  channelParams,
  editThreadBody,
  listThreadsQuery,
  reopenedMessage,
  resolvedMessage,
  resolveThreadBody,
  startThreadBody,
  type ThreadView,
  threadParams,
} from '@ping/shared';
import { Hono } from 'hono';
import type { Auth } from '../../auth';
import { createWithActorTx, signedIn } from '../../auth/actor';
import type { Database } from '../../db';
import { lockChannelMembership } from '../../db/lock-channel-membership';
import { lockThread } from '../../db/lock-thread';
import { NotFoundError } from '../../lib/errors';
import { publish } from '../../lib/sse/publish';
import { validate } from '../../lib/validate';
import { requireCanAttach, requireCanAttachInEdit } from '../../permissions/attachment';
import { requireCanMentionEach } from '../../permissions/mention';
import {
  requireCanAddInEdit,
  requireCanDeleteThread,
  requireCanEditThread,
  requireCanReadThreads,
  requireCanResolveThread,
  requireCanStartThread,
} from '../../permissions/thread';
import { fanOutPings } from '../../system-actions';
import {
  acknowledgePing,
  attachToThread,
  auditAdminChange,
  deleteThread,
  editThread,
  findThread,
  findThreadAuthorship,
  findThreadChannel,
  listThreads,
  planThreadAttachments,
  planThreadMentions,
  postResolveChangeResponse,
  saveThreadMentions,
  setThreadResolved,
  shareWithStarter,
  startThread,
} from './queries';

export function threadRoutes({ auth, database }: { auth: Auth; database: Database }) {
  const withActorTx = createWithActorTx(database);

  /**
   * Resolve or reopen, for both routes: the work in withActorTx with the require… helper
   * inside it, then publish() once it commits. A change posts a Thread Response by the
   * actor saying so, which Pings and moves Latest activity as any Thread Response does. Resolving a Resolved thread, or reopening an open one, posts
   * nothing, so a double click sends no second Ping.
   */
  async function setResolved(
    c: Parameters<typeof withActorTx>[0],
    { channelId, threadId }: { channelId: string; threadId: string },
    change: { resolved: true; reason: string | undefined } | { resolved: false },
  ): Promise<ThreadView> {
    const done = await withActorTx(c, async (ctx) => {
      const channel = await findThreadChannel(ctx, channelId);
      if (!channel) throw new NotFoundError();
      requireCanReadThreads(ctx.actor, channel);
      const authorship = await findThreadAuthorship(ctx, channelId, threadId);
      if (!authorship) throw new NotFoundError();
      requireCanResolveThread(ctx.actor, channel, authorship);
      const changed = await setThreadResolved(ctx, channelId, threadId, change.resolved);
      let threadResponseId: string | undefined;
      if (changed) {
        threadResponseId = await postResolveChangeResponse(ctx, { channelId, threadId }, (name) =>
          change.resolved ? resolvedMessage(name, change.reason) : reopenedMessage(name),
        );
        await fanOutPings(ctx.tx, { threadId, threadResponseId });
        // Acknowledges the actor's own Ping, as sending any Thread Response does.
        await acknowledgePing(ctx, threadId);
      }
      const view = await findThread(ctx, channel, channelId, threadId);
      return view && { view, threadResponseId };
    });
    if (!done) throw new Error('A resolved or reopened Thread did not read back');
    publish({ kind: 'thread.changed', channelId, threadId });
    if (done.threadResponseId) {
      publish({
        kind: 'thread_response.created',
        channelId,
        threadId,
        threadResponseId: done.threadResponseId,
      });
      publish({ kind: 'ping.changed', channelId, threadId });
    }
    return done.view;
  }

  return (
    new Hono()
      // The Channel's Thread list, a page at a time, as the Thread list controls choose:
      // Status, Pings, sort and direction.
      .get(
        '/',
        signedIn(auth),
        validate('param', channelParams),
        validate('query', listThreadsQuery),
        async (c) => {
          const { channelId } = c.req.valid('param');
          const view = c.req.valid('query');
          const page = await withActorTx(c, async (ctx) => {
            const found = await findThreadChannel(ctx, channelId);
            if (!found) throw new NotFoundError();
            requireCanReadThreads(ctx.actor, found);
            return listThreads(ctx, found, channelId, view);
          });
          return c.json(page);
        },
      )

      // Start a Thread: anyone who can read the Channel, not in an Archived channel. Someone
      // who isn't a member doesn't join: the Thread is shared with them. The body schema has
      // already held the description to the allowlist.
      .post(
        '/',
        signedIn(auth),
        validate('param', channelParams),
        validate('json', startThreadBody),
        async (c) => {
          const { channelId } = c.req.valid('param');
          const input = c.req.valid('json');
          const started = await withActorTx(c, async (ctx) => {
            let found = await findThreadChannel(ctx, channelId);
            if (found && !found.isMember) {
              // Read again under the lock, so the Thread isn't shared with them while the
              // Channel turns Private.
              await lockChannelMembership(ctx.tx, channelId);
              found = await findThreadChannel(ctx, channelId);
            }
            if (!found) throw new NotFoundError();
            requireCanStartThread(ctx.actor, found);
            const mentions = await planThreadMentions(ctx, channelId, undefined, input.body);
            requireCanMentionEach(ctx.actor, found, mentions);
            requireCanAttach(await planThreadAttachments(ctx, undefined, input.attachmentIds));
            const id = await startThread(ctx, channelId, input);
            if (!found.isMember) await shareWithStarter(ctx, channelId, id);
            await saveThreadMentions(ctx, channelId, id, mentions);
            await attachToThread(ctx, channelId, id, input.attachmentIds);
            // Every other member, and everyone Mentioned.
            await fanOutPings(ctx.tx, { threadId: id });
            const view = await findThread(ctx, found, channelId, id);
            return view && { view, sharedWith: found.isMember ? null : ctx.actor.staffId };
          });
          // Just started, in the same transaction, by someone who can read it: it can't be hidden.
          if (!started) throw new Error('A started Thread did not read back');
          const { view, sharedWith } = started;
          publish({ kind: 'thread.created', channelId, threadId: view.id });
          publish({ kind: 'ping.changed', channelId, threadId: view.id });
          if (sharedWith) publish({ kind: 'share.changed', staffId: sharedWith });
          return c.json(view, 201);
        },
      )

      // Open a Thread. One in another Channel answers 404, like a missing one.
      .get('/:threadId', signedIn(auth), validate('param', threadParams), async (c) => {
        const { channelId, threadId } = c.req.valid('param');
        const found = await withActorTx(c, async (ctx) => {
          const channel = await findThreadChannel(ctx, channelId);
          if (!channel) throw new NotFoundError();
          requireCanReadThreads(ctx.actor, channel);
          const view = await findThread(ctx, channel, channelId, threadId);
          if (!view) throw new NotFoundError();
          return view;
        });
        return c.json(found);
      })

      // Edit a Thread's title and description: its author, or a company Admin in a
      // Channel they can read. Latest activity doesn't move. On a Resolved thread it adds no
      // Mention or Attachment.
      .patch(
        '/:threadId',
        signedIn(auth),
        validate('param', threadParams),
        validate('json', editThreadBody),
        async (c) => {
          const { channelId, threadId } = c.req.valid('param');
          const input = c.req.valid('json');
          const edited = await withActorTx(c, async (ctx) => {
            const channel = await findThreadChannel(ctx, channelId);
            if (!channel) throw new NotFoundError();
            requireCanReadThreads(ctx.actor, channel);
            const authorship = await findThreadAuthorship(ctx, channelId, threadId);
            if (!authorship) throw new NotFoundError();
            requireCanEditThread(ctx.actor, channel, authorship);
            const state = await lockThread(ctx.tx, threadId);
            if (!state) throw new NotFoundError();
            const mentions = await planThreadMentions(ctx, channelId, threadId, input.body);
            requireCanAddInEdit(state, {
              mentions: mentions.changes.added.length,
              attachments: input.attachmentIds.length,
            });
            requireCanMentionEach(ctx.actor, channel, mentions);
            if (input.attachmentIds.length > 0) {
              requireCanAttachInEdit(ctx.actor, channel, authorship);
            }
            requireCanAttach(await planThreadAttachments(ctx, threadId, input.attachmentIds));
            await editThread(ctx, threadId, input);
            await saveThreadMentions(ctx, channelId, threadId, mentions);
            await attachToThread(ctx, channelId, threadId, input.attachmentIds);
            // An edit Pings only the newly Mentioned.
            const pinged = await fanOutPings(ctx.tx, { threadId });
            await auditAdminChange(ctx, 'admin_edited_thread', {
              channelId,
              authorId: authorship.authorId,
            });
            const view = await findThread(ctx, channel, channelId, threadId);
            return view && { view, pinged };
          });
          if (!edited) throw new Error('An edited Thread did not read back');
          publish({ kind: 'thread.changed', channelId, threadId });
          if (edited.pinged > 0) publish({ kind: 'ping.changed', channelId, threadId });
          return c.json(edited.view);
        },
      )

      // Resolve a Thread (PUT, with an optional reason) or reopen it (DELETE), as the
      // Channel's "Who can resolve threads?" setting allows, or as someone it's shared with. Each posts a Thread Response
      // saying who did it, which Pings and moves Latest activity as any Thread Response does.
      .put(
        '/:threadId/resolved',
        signedIn(auth),
        validate('param', threadParams),
        validate('json', resolveThreadBody),
        async (c) => {
          const { reason } = c.req.valid('json');
          return c.json(await setResolved(c, c.req.valid('param'), { resolved: true, reason }));
        },
      )
      .delete('/:threadId/resolved', signedIn(auth), validate('param', threadParams), async (c) =>
        c.json(await setResolved(c, c.req.valid('param'), { resolved: false })),
      )

      // Delete a Thread, for real, with its Thread Responses: its author, or a company
      // Admin in a Channel they can read; in an Archived channel, only Admins.
      .delete('/:threadId', signedIn(auth), validate('param', threadParams), async (c) => {
        const { channelId, threadId } = c.req.valid('param');
        await withActorTx(c, async (ctx) => {
          const channel = await findThreadChannel(ctx, channelId);
          if (!channel) throw new NotFoundError();
          requireCanReadThreads(ctx.actor, channel);
          const authorship = await findThreadAuthorship(ctx, channelId, threadId);
          if (!authorship) throw new NotFoundError();
          requireCanDeleteThread(ctx.actor, channel, authorship);
          await deleteThread(ctx, threadId);
          await auditAdminChange(ctx, 'admin_deleted_thread', {
            channelId,
            authorId: authorship.authorId,
          });
        });
        publish({ kind: 'thread.deleted', channelId, threadId });
        // Its Pings went with it.
        publish({ kind: 'ping.changed', channelId, threadId });
        return c.body(null, 204);
      })
  );
}
