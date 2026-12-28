// The Channel routes, mounted at /api/channels: the exemplar. Each route runs signedIn,
// then validate(), then does all its work in withActorTx, deciding with a require…
// helper before it returns or changes anything, and calls publish() after a change
// commits. The rules are in docs/conventions.md › Server routes.
import {
  addChannelMemberBody,
  browseChannelsQuery,
  type ChannelView,
  channelMemberParams,
  channelParams,
  channelViewQuery,
  createChannelBody,
  deleteChannelBody,
  isChannelNameTyped,
  setChannelAdminBody,
  updateChannelBody,
} from '@ping/shared';
import { Hono } from 'hono';
import type { Auth } from '../../auth';
import { type ActorTx, createWithActorTx, signedIn } from '../../auth/actor';
import type { Database } from '../../db';
import { lockChannelMembership } from '../../db/lock-channel-membership';
import { listOutsideShares } from '../../db/thread-share';
import { NotFoundError, ValidationError } from '../../lib/errors';
import { publish } from '../../lib/sse/publish';
import { validate } from '../../lib/validate';
import {
  channelMemberActions,
  needsCompanyAdminPower,
  requireCanAddChannelMember,
  requireCanAddMembers,
  requireCanArchiveChannel,
  requireCanBrowseChannels,
  requireCanChangeChannelSettings,
  requireCanCreateChannel,
  requireCanDeleteChannel,
  requireCanJoinChannel,
  requireCanLeaveChannel,
  requireCanListOwnChannels,
  requireCanListPrivateChannels,
  requireCanRemoveChannelMember,
  requireCanSeeChannel,
  requireCanSetChannelAdmin,
  requireCanUnarchiveChannel,
  requireCanViewPrivateChannel,
} from '../../permissions/channel';
import {
  adminSetChannelAdmin,
  archiveChannel,
  cleanUpLostAccess,
  createChannel,
  deleteChannel,
  listPrivateChannels,
  makeChannelPrivate,
  setSparkChannel,
  unarchiveChannel,
  withAdminView,
} from '../../system-actions';
import {
  addChannelMember,
  countOthersInChannel,
  findChannel,
  findMemberTarget,
  hasSharedThread,
  joinChannel,
  leaveChannel,
  listBrowseChannels,
  listChannelMembers,
  listMemberCandidates,
  listMemberChannels,
  listPrivateChannelAudience,
  recordChannelMadePrivate,
  recordMembershipChange,
  recordSparkChannelChange,
  removeChannelMember,
  setChannelAdminRole,
  updateChannelSettings,
} from './queries';

/** What was typed to confirm deleting a Channel isn't its name. */
const WRONG_NAME_MESSAGE = 'That isn’t this Channel’s name. Type it exactly as shown.';

export function channelRoutes({ auth, database }: { auth: Auth; database: Database }) {
  const withActorTx = createWithActorTx(database);

  /** The Channel as the actor may see it, or as a company Admin views it once it's open. */
  async function see(ctx: ActorTx, channelId: string, isAdminView: boolean): Promise<ChannelView> {
    const found = await findChannel(ctx, channelId);
    if (!found) throw new NotFoundError();
    if (isAdminView) requireCanViewPrivateChannel(ctx.actor, found);
    else {
      requireCanSeeChannel(ctx.actor, {
        ...found,
        hasSharedThread: await hasSharedThread(ctx, channelId),
      });
    }
    return { ...found, isAdminView };
  }

  return (
    new Hono()
      // The sidebar: the Channels the actor is a member of.
      .get('/', signedIn(auth), async (c) => {
        const channels = await withActorTx(c, (ctx) => {
          requireCanListOwnChannels(ctx.actor);
          return listMemberChannels(ctx);
        });
        return c.json(channels);
      })

      // Create a Channel. Its creator becomes its first Channel admin. Only an Admin may create
      // it as a Spark channel.
      .post('/', signedIn(auth), validate('json', createChannelBody), async (c) => {
        const input = c.req.valid('json');
        const created = await withActorTx(c, async (ctx) => {
          requireCanCreateChannel(ctx.actor, input);
          const id = await createChannel(ctx.tx, input);
          return findChannel(ctx, id);
        });
        // Just created, in the same transaction, by a member: it can't be hidden.
        if (!created) throw new Error('A created Channel did not read back');
        publish({ kind: 'channel.created', channelId: created.id });
        return c.json(created, 201);
      })

      // Browse channels: the Spark channels, the other Public ones, or both when no list is named;
      // or the Archived ones, with the actor's own Private channels among them. Registered before
      // /:channelId, which would refuse "browse" as a Channel ID.
      .get('/browse', signedIn(auth), validate('query', browseChannelsQuery), async (c) => {
        const { list } = c.req.valid('query');
        const channels = await withActorTx(c, (ctx) => {
          requireCanBrowseChannels(ctx.actor);
          return listBrowseChannels(ctx, list);
        });
        return c.json(channels);
      })

      // See Private channels: every one, with its members, for company Admins only. Loading it
      // opens none of them, so it isn't recorded. Registered before /:channelId, as /browse is.
      .get('/private', signedIn(auth), async (c) => {
        const channels = await withActorTx(c, (ctx) => {
          requireCanListPrivateChannels(ctx.actor);
          return listPrivateChannels(ctx.tx);
        });
        return c.json(channels);
      })

      // Open a Channel. Deciding needs the row, so it loads first. A Private channel the actor
      // isn't in answers 404, unless one of its Threads is shared with them, or they're a
      // company Admin: then it opens read-only, and that's recorded.
      .get(
        '/:channelId',
        signedIn(auth),
        validate('param', channelParams),
        validate('query', channelViewQuery),
        async (c) => {
          const { channelId } = c.req.valid('param');
          const { view } = c.req.valid('query');
          const channel = await withActorTx(c, (ctx) =>
            withAdminView(
              ctx,
              { channelId },
              (isAdminView) => see(ctx, channelId, isAdminView),
              view,
            ),
          );
          return c.json(channel);
        },
      )

      // Change a Channel's settings: Channel admins only, outside an Archived channel. Whether
      // a Public channel is a Spark channel is different: only company Admins choose it, and
      // one who isn't Channel admin changes nothing else. That change goes in the audit log,
      // starts no System thread and Pings nobody.
      // Turning a Public channel Private also starts its System thread and, in the same
      // transaction, drops every non-member's Pings and what they Saved there. Nobody makes a
      // Private channel Public.
      .patch(
        '/:channelId',
        signedIn(auth),
        validate('param', channelParams),
        validate('json', updateChannelBody),
        async (c) => {
          const { channelId } = c.req.valid('param');
          const change = c.req.valid('json');
          const { visibility, isSparkChannel, ...settings } = change;
          const result = await withActorTx(c, async (ctx) => {
            // The membership lock first. Turning Private changes who may be in it, so a join or
            // add racing it waits, then finds the Channel Private. And deleting it compares its
            // name, so a rename finishes first, or finds it gone.
            await lockChannelMembership(ctx.tx, channelId);
            const found = await findChannel(ctx, channelId);
            if (!found) throw new NotFoundError();
            requireCanChangeChannelSettings(ctx.actor, found, change);
            await updateChannelSettings(ctx, channelId, settings);
            if (
              isSparkChannel !== undefined &&
              (await setSparkChannel(ctx.tx, channelId, isSparkChannel))
            ) {
              await recordSparkChannelChange(ctx, channelId, isSparkChannel);
            }
            // Visibility first: the clean-up works from the Channel being Private.
            const systemThreadId =
              visibility === 'private' ? await makeChannelPrivate(ctx.tx, channelId) : null;
            if (systemThreadId) {
              await cleanUpLostAccess(ctx.tx, channelId);
              await recordChannelMadePrivate(ctx, channelId);
            }
            return { channel: await findChannel(ctx, channelId), systemThreadId };
          });
          // The actor could change it a moment ago, in the same transaction: it can't be hidden.
          if (!result.channel) throw new Error('A changed Channel did not read back');
          publish({ kind: 'channel.changed', channelId });
          if (result.systemThreadId) {
            const threadId = result.systemThreadId;
            // Everyone hears it, so non-members drop it at once; members see the System thread.
            publish({ kind: 'channel.made_private', channelId });
            publish({ kind: 'thread.created', channelId, threadId });
            publish({ kind: 'ping.changed', channelId, threadId });
          }
          return c.json(result.channel);
        },
      )

      // Archive a Channel: its Channel admins, and company Admins on a Public channel or a
      // Private one they're in. It starts a System thread, which Pings the other active
      // members; nobody else is Pinged and open Pings stay. The membership lock comes
      // first, so a join or add racing it waits, then finds the Channel Archived. A Private
      // channel's Shared Threads are hidden from people outside it until it's unarchived.
      .put('/:channelId/archived', signedIn(auth), validate('param', channelParams), async (c) => {
        const { channelId } = c.req.valid('param');
        const result = await withActorTx(c, async (ctx) => {
          await lockChannelMembership(ctx.tx, channelId);
          const found = await findChannel(ctx, channelId);
          if (!found) throw new NotFoundError();
          requireCanArchiveChannel(ctx.actor, found);
          const systemThreadId = await archiveChannel(ctx.tx, channelId);
          return {
            channel: await findChannel(ctx, channelId),
            systemThreadId,
            sharedWith: await listOutsideShares(ctx.tx, { channelId }),
          };
        });
        // The actor could read it a moment ago, and archiving hides it from nobody.
        if (!result.channel) throw new Error('An archived Channel did not read back');
        publish({ kind: 'channel.changed', channelId });
        if (result.systemThreadId) {
          const threadId = result.systemThreadId;
          publish({ kind: 'thread.created', channelId, threadId });
          publish({ kind: 'ping.changed', channelId, threadId });
          // They can't see it now, so channel.changed misses them.
          for (const staffId of result.sharedWith) publish({ kind: 'share.changed', staffId });
        }
        return c.json(result.channel);
      })

      // Unarchive a Channel: the same people as archiving. It starts a System thread naming
      // who did it, which Pings every other active member. Unarchiving one that isn't
      // Archived changes nothing.
      .delete(
        '/:channelId/archived',
        signedIn(auth),
        validate('param', channelParams),
        async (c) => {
          const { channelId } = c.req.valid('param');
          const result = await withActorTx(c, async (ctx) => {
            await lockChannelMembership(ctx.tx, channelId);
            const found = await findChannel(ctx, channelId);
            if (!found) throw new NotFoundError();
            requireCanUnarchiveChannel(ctx.actor, found);
            const systemThreadId = await unarchiveChannel(ctx.tx, channelId);
            return {
              channel: await findChannel(ctx, channelId),
              systemThreadId,
              sharedWith: await listOutsideShares(ctx.tx, { channelId }),
            };
          });
          if (!result.channel) throw new Error('An unarchived Channel did not read back');
          const threadId = result.systemThreadId;
          if (threadId) {
            publish({ kind: 'channel.changed', channelId });
            publish({ kind: 'thread.created', channelId, threadId });
            publish({ kind: 'ping.changed', channelId, threadId });
            // Its Threads are shared with them again.
            for (const staffId of result.sharedWith) publish({ kind: 'share.changed', staffId });
          }
          return c.json(result.channel);
        },
      )

      // Delete a Channel for good, with everything in it: company Admins only, on a Public
      // channel or a Private one they're in, Archived or not. They type its name to confirm.
      // The membership lock comes first, so nobody joins it, or is told too late, meanwhile.
      // Its files are deleted by the next file sweep.
      .delete(
        '/:channelId',
        signedIn(auth),
        validate('param', channelParams),
        validate('json', deleteChannelBody),
        async (c) => {
          const { channelId } = c.req.valid('param');
          const { name } = c.req.valid('json');
          const audience = await withActorTx(c, async (ctx) => {
            await lockChannelMembership(ctx.tx, channelId);
            const found = await findChannel(ctx, channelId);
            if (!found) throw new NotFoundError();
            requireCanDeleteChannel(ctx.actor, found);
            if (!isChannelNameTyped(name, found.name)) {
              throw new ValidationError(WRONG_NAME_MESSAGE, [
                { path: 'name', message: WRONG_NAME_MESSAGE },
              ]);
            }
            const people =
              found.visibility === 'private'
                ? await listPrivateChannelAudience(ctx, channelId)
                : undefined;
            if (!(await deleteChannel(ctx.tx, channelId))) throw new NotFoundError();
            return people;
          });
          // A Public channel's ID is no secret, so everyone hears it. A Private one's goes only
          // to the people who could open it.
          if (audience) {
            for (const staffId of audience) {
              publish({ kind: 'channel.deleted', channelId, staffId });
            }
          } else publish({ kind: 'channel.deleted', channelId });
          return c.body(null, 204);
        },
      )

      // Join a Public channel. Joining one you're already in changes nothing. A Private
      // channel you aren't in answers 404, as when reading it.
      .post('/:channelId/join', signedIn(auth), validate('param', channelParams), async (c) => {
        const { channelId } = c.req.valid('param');
        const joined = await withActorTx(c, async (ctx) => {
          // The membership lock first, so a Channel turning Private at the same moment
          // can't let this join through.
          await lockChannelMembership(ctx.tx, channelId);
          const found = await findChannel(ctx, channelId);
          if (!found) throw new NotFoundError();
          requireCanJoinChannel(ctx.actor, found);
          if (found.isMember) return { channel: found, changed: false };
          await joinChannel(ctx, channelId);
          await recordMembershipChange(ctx, 'channel_joined', channelId, ctx.actor.staffId);
          return { channel: await findChannel(ctx, channelId), changed: true };
        });
        // Just joined, in the same transaction: a Public channel can't be hidden.
        if (!joined.channel) throw new Error('A joined Channel did not read back');
        if (joined.changed) publish({ kind: 'channel.changed', channelId });
        return c.json(joined.channel);
      })

      // Leave a Channel: deletes the membership. The last active Channel admin can't. The
      // membership lock comes first, so two Channel admins leaving at once can't each
      // count the other as staying.
      .post('/:channelId/leave', signedIn(auth), validate('param', channelParams), async (c) => {
        const { channelId } = c.req.valid('param');
        await withActorTx(c, async (ctx) => {
          await lockChannelMembership(ctx.tx, channelId);
          const found = await findChannel(ctx, channelId);
          if (!found) throw new NotFoundError();
          const others = await countOthersInChannel(ctx, channelId);
          requireCanLeaveChannel(ctx.actor, { ...found, ...others });
          await leaveChannel(ctx, channelId);
          await cleanUpLostAccess(ctx.tx, channelId);
          await recordMembershipChange(ctx, 'channel_left', channelId, ctx.actor.staffId);
        });
        publish({ kind: 'channel.changed', channelId });
        // The leaver's other tabs, which may no longer read a Private channel.
        publish({ kind: 'membership.changed', staffId: c.var.session.staffId });
        publish({ kind: 'ping.changed', channelId });
        return c.body(null, 204);
      })

      // The Members tab: the Channel's members, Channel admins marked, and which member
      // controls the actor gets. Anyone who can see the Channel, and company Admins as above.
      .get(
        '/:channelId/members',
        signedIn(auth),
        validate('param', channelParams),
        validate('query', channelViewQuery),
        async (c) => {
          const { channelId } = c.req.valid('param');
          const { view } = c.req.valid('query');
          const result = await withActorTx(c, (ctx) =>
            withAdminView(
              ctx,
              { channelId },
              async (isAdminView) => {
                const found = await see(ctx, channelId, isAdminView);
                return {
                  members: await listChannelMembers(ctx, channelId),
                  actorStaffId: ctx.actor.staffId,
                  can: channelMemberActions(ctx.actor, found),
                };
              },
              view,
            ),
          );
          return c.json(result);
        },
      )

      // The add-members picker: active Staff members who aren't in the Channel. Only for
      // someone who may add members.
      .get(
        '/:channelId/member-candidates',
        signedIn(auth),
        validate('param', channelParams),
        async (c) => {
          const { channelId } = c.req.valid('param');
          const candidates = await withActorTx(c, async (ctx) => {
            const found = await findChannel(ctx, channelId);
            if (!found) throw new NotFoundError();
            requireCanAddMembers(ctx.actor, found);
            return listMemberCandidates(ctx, channelId);
          });
          return c.json(candidates);
        },
      )

      // Add someone as a plain member: any member of a Public channel, Channel admins of a
      // Private one. Adding someone already in it changes nothing.
      .post(
        '/:channelId/members',
        signedIn(auth),
        validate('param', channelParams),
        validate('json', addChannelMemberBody),
        async (c) => {
          const { channelId } = c.req.valid('param');
          const { staffId } = c.req.valid('json');
          const changed = await withActorTx(c, async (ctx) => {
            // As for joining: a Channel turning Private can't let this add through.
            await lockChannelMembership(ctx.tx, channelId);
            const found = await findChannel(ctx, channelId);
            if (!found) throw new NotFoundError();
            const target = await findMemberTarget(ctx, channelId, staffId);
            requireCanAddChannelMember(ctx.actor, found, target);
            const added = await addChannelMember(ctx, channelId, staffId);
            if (added)
              await recordMembershipChange(ctx, 'channel_member_added', channelId, staffId);
            return added;
          });
          if (changed) publish({ kind: 'channel.changed', channelId });
          return c.body(null, 204);
        },
      )

      // Remove a member: Channel admins only. The membership lock comes first, so two
      // Channel admins removing each other at once can't both go.
      .delete(
        '/:channelId/members/:staffId',
        signedIn(auth),
        validate('param', channelMemberParams),
        async (c) => {
          const { channelId, staffId } = c.req.valid('param');
          await withActorTx(c, async (ctx) => {
            await lockChannelMembership(ctx.tx, channelId);
            const found = await findChannel(ctx, channelId);
            if (!found) throw new NotFoundError();
            const target = await findMemberTarget(ctx, channelId, staffId);
            requireCanRemoveChannelMember(ctx.actor, found, target);
            await removeChannelMember(ctx, channelId, staffId);
            await cleanUpLostAccess(ctx.tx, channelId);
            await recordMembershipChange(ctx, 'channel_member_removed', channelId, staffId);
          });
          publish({ kind: 'channel.changed', channelId });
          // The removed member, who may no longer read a Private channel.
          publish({ kind: 'membership.changed', staffId });
          publish({ kind: 'ping.changed', channelId });
          return c.body(null, 204);
        },
      )

      // Appoint a Channel admin or remove the role: the Channel's Channel admins, and a
      // company Admin on a Public channel, for anyone including themself. In a Private channel
      // a company Admin may appoint only themself, in it or not, Archived or not. The
      // membership lock comes first, so the last active Channel admin always stays.
      .patch(
        '/:channelId/members/:staffId',
        signedIn(auth),
        validate('param', channelMemberParams),
        validate('json', setChannelAdminBody),
        async (c) => {
          const { channelId, staffId } = c.req.valid('param');
          const { isChannelAdmin } = c.req.valid('json');
          const changed = await withActorTx(c, async (ctx) => {
            await lockChannelMembership(ctx.tx, channelId);
            const setRole = async () => {
              const found = await findChannel(ctx, channelId);
              if (!found) throw new NotFoundError();
              const target = await findMemberTarget(ctx, channelId, staffId);
              requireCanSetChannelAdmin(ctx.actor, found, target, isChannelAdmin);
              const viaCompanyAdmin = needsCompanyAdminPower(found, target);
              const done = viaCompanyAdmin
                ? await adminSetChannelAdmin(ctx.tx, {
                    channelId,
                    staffId,
                    makeChannelAdmin: isChannelAdmin,
                  })
                : await setChannelAdminRole(ctx, channelId, staffId, isChannelAdmin);
              // In a Private channel the system function has recorded it already.
              if (done && !(viaCompanyAdmin && found.visibility === 'private')) {
                // A company Admin appointing someone outside the Channel adds them too.
                if (!target.isMember) {
                  await recordMembershipChange(ctx, 'channel_member_added', channelId, staffId);
                }
                await recordMembershipChange(
                  ctx,
                  isChannelAdmin ? 'channel_admin_appointed' : 'channel_admin_removed',
                  channelId,
                  staffId,
                );
              }
              return done;
            };
            // A Private channel a company Admin isn't in is hidden until it's opened. Only
            // "Make me Channel admin" opens it.
            const isStepIn = isChannelAdmin && staffId === ctx.actor.staffId;
            return isStepIn ? withAdminView(ctx, { channelId }, setRole) : setRole();
          });
          if (changed) publish({ kind: 'channel.changed', channelId });
          return c.body(null, 204);
        },
      )
  );
}
