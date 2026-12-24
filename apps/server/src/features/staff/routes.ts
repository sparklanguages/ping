// The Staff member routes, mounted at /api/staff: the Admins' Staff members screen, and
// inviting, Resend and Cancel (product.md › Invites). Each route runs signedIn, then
// validate(), then does its work in withActorTx with a require… helper, like the Channel
// exemplar. Invite emails go out after the transaction commits, so a rolled-back invite
// never sends a link; a failed send marks the invite and is reported to Sentry.
//
// Actions that change who can get into Ping ask for the Staff member's own password too
// (auth/confirm-password.ts). They check permission in one transaction, then the password
// with none open. Inviting, changing a role and reactivating then check permission again in
// the transaction that acts; an email changes only when its link is opened, which checks too.
import {
  changeEmailBody,
  changeNameBody,
  changeRoleBody,
  changeStaffEmailBody,
  inviteStaffBody,
  type NameChanged,
  PASSWORD_MESSAGES,
  reactivateBody,
  type StaffMemberView,
  type StaffState,
  staffParams,
} from '@ping/shared';
import { type Context, Hono } from 'hono';
import type { Auth } from '../../auth';
import { type ActorTx, createWithActorTx, signedIn } from '../../auth/actor';
import { confirmPassword, passwordError } from '../../auth/confirm-password';
import {
  mintAdminEmailChangeToken,
  recordEmailChangeLink,
  requestEmailChange,
} from '../../auth/email-change';
import { type AdminContact, listActiveAdmins } from '../../auth/queries';
import type { Database } from '../../db';
import { type AdminChange, adminChangeNotice } from '../../lib/admin-notices';
import type { Mailer, SendResult } from '../../lib/email';
import {
  adminEmailChangeEmail,
  emailChangeNoticeEmail,
  ownEmailChangeNotice,
} from '../../lib/email-change';
import {
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from '../../lib/errors';
import { inviteEmail, inviteExpiry, newInviteToken } from '../../lib/invite';
import { rateLimit } from '../../lib/rate-limit';
import { publish } from '../../lib/sse/publish';
import { isUniqueViolation } from '../../lib/unique-violation';
import { validate } from '../../lib/validate';
import {
  requireCanChangeProfile,
  requireCanChangeStaffEmail,
  requireCanListStaffMembers,
  requireCanManageInvites,
  requireCanManageStaffMember,
  requireCanReadOwnStaffMember,
  type StaffManagement,
} from '../../permissions/staff';
import { deactivateStaffMember } from '../../system-actions';
import {
  cancelInvite,
  changeOwnName,
  changeRole,
  createInvite,
  currentStaffMember,
  deactivate,
  findEmailOwner,
  findEmailOwnerState,
  findStaffMember,
  listStaffMembers,
  lockAndReadActiveAdmins,
  markInviteEmailFailed,
  reactivate,
  recordAdminEmailChangeRequested,
  recordEmailChangeRequested,
  replaceInvite,
} from './queries';

/** When the link to a new address can't be sent: trying another address may help. */
const EMAIL_NOT_SENT = 'We couldn’t send an email to that address. Check it, then try again.';

/** One message for any address in use: a Member mustn't learn whether someone is Invited. */
const EMAIL_TAKEN = 'Someone in Ping already uses that email.';

const EMAIL_IN_USE: Record<StaffState, string> = {
  active: 'Someone with that email is already in Ping.',
  invited: 'That person has already been invited. Resend their invite from the list.',
  deactivated: 'That email belongs to a Deactivated Staff member. Reactivate them instead.',
};

/**
 * How changing a role, Deactivating and reactivating start: take the staff-management
 * lock, decide with the active Admins read under it, then load the target (404 when
 * unknown). A Member is refused before anything about the target is read.
 */
async function loadManagedStaffMember(
  ctx: ActorTx,
  action: StaffManagement['action'],
  staffId: string,
): Promise<StaffMemberView> {
  const activeAdminIds = await lockAndReadActiveAdmins(ctx);
  requireCanManageStaffMember(ctx.actor, { action, targetStaffId: staffId, activeAdminIds });
  const found = await findStaffMember(ctx, staffId);
  if (!found) throw new NotFoundError();
  return found;
}

/** Someone whose role an Admin may change; a Deactivated person's stays as it is. */
async function loadForRoleChange(ctx: ActorTx, staffId: string): Promise<StaffMemberView> {
  const found = await loadManagedStaffMember(ctx, 'changeRole', staffId);
  if (found.state === 'deactivated') {
    throw new ConflictError('Reactivate them before changing their role.');
  }
  return found;
}

/** Someone an Admin may reactivate. */
async function loadForReactivation(ctx: ActorTx, staffId: string): Promise<StaffMemberView> {
  const found = await loadManagedStaffMember(ctx, 'reactivate', staffId);
  if (found.state !== 'deactivated') throw new ConflictError('They aren’t Deactivated.');
  return found;
}

/** An Invited person as the list shows them, with a fresh invite just sent (or not). */
function invitedView(
  person: Pick<StaffMemberView, 'id' | 'name' | 'email' | 'role' | 'emailHeldUntil'>,
  emailSent: boolean,
): StaffMemberView {
  return {
    id: person.id,
    name: person.name,
    email: person.email,
    role: person.role,
    state: 'invited',
    invite: { expired: false, emailFailed: !emailSent },
    emailHeldUntil: person.emailHeldUntil,
  };
}

export function staffRoutes(options: {
  auth: Auth;
  database: Database;
  mailer: Mailer;
  /** The URL people open, for invite links. */
  appUrl: string;
  /** Reports an error the route recovered from (Sentry, in production). */
  reportError(error: unknown, c: Context): void;
}) {
  const { auth, database, mailer, appUrl } = options;
  const withActorTx = createWithActorTx(database);
  // Invite, Resend and Cancel are limited per client IP; the first two send email.
  const inviteLimit = rateLimit({ name: 'staff-invite', max: 30, windowMs: 10 * 60 * 1000 });
  // Each email-change request sends an email. Server-side auth.api calls skip Better
  // Auth's own limiter, so Ping limits it here.
  const emailChangeLimit = rateLimit({ name: 'email-change', max: 10, windowMs: 60 * 60 * 1000 });

  /**
   * Sends the invite email, after the invite's transaction has committed, so a rolled-back
   * invite never sends a link and SMTP never holds a pooled connection open. On failure the
   * invite stays, marked in a second transaction so the list shows "Email not sent,
   * Resend", and the error goes to Sentry. Returns whether it was sent. This is the one
   * deliberate exception to "one withActorTx per route".
   */
  async function sendInvite(
    c: Context<{ Variables: { session: { staffId: string } } }>,
    person: { staffId: string; name: string; email: string; token: string },
  ): Promise<boolean> {
    let result: SendResult;
    try {
      result = await mailer.send(
        inviteEmail({ to: person.email, name: person.name, appUrl, token: person.token }),
      );
    } catch (error) {
      options.reportError(error, c);
      result = 'held';
    }
    if (result === 'sent') return true;
    // Failed, or held back by staging's allowlist (working as configured, so not reported).
    // The invite exists either way: failing to mark it is reported, not a 500.
    await withActorTx(c, (ctx) => markInviteEmailFailed(ctx, person.staffId)).catch(
      (markError: unknown) => options.reportError(markError, c),
    );
    return false;
  }

  /**
   * Emails everyone in `recipients` about a change to who is an Admin, once it has
   * committed. A failed email is reported and never undoes or fails the change.
   */
  async function tellAdmins(
    c: Context,
    input: {
      recipients: AdminContact[];
      change: AdminChange;
      actorId: string;
      person: { id: string; name: string };
    },
  ): Promise<void> {
    const { recipients, change, actorId, person } = input;
    // The actor is an active Admin when the recipients are read, so they're among them.
    const name = recipients.find((admin) => admin.id === actorId)?.name ?? 'A Ping Admin';
    await Promise.all(
      recipients.map((to) =>
        mailer
          .send(adminChangeNotice({ to, change, actor: { id: actorId, name }, person, appUrl }))
          .catch((error: unknown) => options.reportError(error, c)),
      ),
    );
  }

  return (
    new Hono()
      // The Admins' Staff members screen: everyone, Invited people included.
      .get('/', signedIn(auth), async (c) => {
        const staff = await withActorTx(c, (ctx) => {
          requireCanListStaffMembers(ctx.actor);
          return listStaffMembers(ctx);
        });
        return c.json(staff);
      })

      // The signed-in Staff member's role, so the SPA shows Admin-only controls.
      .get('/me', signedIn(auth), async (c) => {
        const me = await withActorTx(c, async (ctx) => {
          requireCanReadOwnStaffMember(ctx.actor);
          return currentStaffMember(ctx);
        });
        return c.json(me);
      })

      // Change someone's company role: Admins only. Making someone an Admin asks for the
      // acting Admin's password. Every active Admin is emailed about either change, someone
      // demoted included, so they're read before the role changes.
      .patch(
        '/:staffId/role',
        signedIn(auth),
        validate('param', staffParams),
        validate('json', changeRoleBody),
        async (c) => {
          const { staffId } = c.req.valid('param');
          const body = c.req.valid('json');
          const { role } = body;
          if (body.role === 'admin') {
            await withActorTx(c, (ctx) => loadForRoleChange(ctx, staffId));
            await confirmPassword(c, options, body.currentPassword);
          }
          const { person, recipients } = await withActorTx(c, async (ctx) => {
            await loadForRoleChange(ctx, staffId);
            const admins = await listActiveAdmins(ctx.tx);
            const changed = await changeRole(ctx, staffId, role);
            // Read again: becoming a Member also holds their email for 7 days.
            const updated = await findStaffMember(ctx, staffId);
            if (!updated) throw new NotFoundError();
            return { person: updated, recipients: changed ? admins : [] };
          });
          publish({ kind: 'staff.changed', staffId });
          await tellAdmins(c, {
            recipients,
            change: role === 'admin' ? 'promoted' : 'demoted',
            actorId: c.var.session.staffId,
            person,
          });
          return c.json(person);
        },
      )

      // Deactivate someone who has left, in one transaction: deactivated_at and _by, every
      // session ended, then deactivate_staff_member promotes replacement sole Channel
      // admins and archives Channels left with no active members, Private ones included.
      .post('/:staffId/deactivate', signedIn(auth), validate('param', staffParams), async (c) => {
        const { staffId } = c.req.valid('param');
        const { person, changes } = await withActorTx(c, async (ctx) => {
          const found = await loadManagedStaffMember(ctx, 'deactivate', staffId);
          if (found.state === 'invited') {
            throw new ConflictError('They haven’t joined yet. Cancel their invite instead.');
          }
          if (found.state === 'deactivated') {
            throw new ConflictError('They’re already Deactivated.');
          }
          await deactivate(ctx, staffId);
          return {
            person: { ...found, state: 'deactivated' } satisfies StaffMemberView,
            changes: await deactivateStaffMember(ctx.tx, staffId),
          };
        });
        publish({ kind: 'staff.changed', staffId });
        for (const change of changes) {
          publish({ kind: 'channel.changed', channelId: change.channelId });
          // They can't see it now, so channel.changed misses them.
          for (const sharee of change.sharedWith) {
            publish({ kind: 'share.changed', staffId: sharee });
          }
        }
        return c.json(person);
      })

      // Reactivate: memberships and Channel admin roles come back as they were. So does the
      // Admin role, which is why reactivating an Admin asks for the acting Admin's password.
      .post(
        '/:staffId/reactivate',
        signedIn(auth),
        validate('param', staffParams),
        validate('json', reactivateBody),
        async (c) => {
          const { staffId } = c.req.valid('param');
          const { currentPassword } = c.req.valid('json');
          const before = await withActorTx(c, (ctx) => loadForReactivation(ctx, staffId));
          const confirmed = before.role === 'admin';
          if (confirmed) {
            if (currentPassword === undefined) throw passwordError(PASSWORD_MESSAGES.missing);
            await confirmPassword(c, options, currentPassword);
          }
          const person = await withActorTx(c, async (ctx) => {
            const found = await loadForReactivation(ctx, staffId);
            // Read again under the lock: their role may have changed since.
            if (found.role === 'admin' && !confirmed) {
              throw passwordError(PASSWORD_MESSAGES.missing);
            }
            await reactivate(ctx, staffId);
            return { ...found, state: 'active' } satisfies StaffMemberView;
          });
          publish({ kind: 'staff.changed', staffId });
          return c.json(person);
        },
      )

      // Change your own display name. Nobody can change someone else's, Admins included.
      .patch(
        '/:staffId/name',
        signedIn(auth),
        validate('param', staffParams),
        validate('json', changeNameBody),
        async (c) => {
          const { staffId } = c.req.valid('param');
          const { name } = c.req.valid('json');
          await withActorTx(c, async (ctx) => {
            requireCanChangeProfile(ctx.actor, staffId);
            await changeOwnName(ctx, name);
          });
          publish({ kind: 'staff.changed', staffId });
          return c.json({ id: staffId, name } satisfies NameChanged);
        },
      )

      // Change your own email: Better Auth's change-email flow sends a link to the new
      // address, and the email changes only when it's opened (/api/email-change/confirm).
      // It asks for your password, and the current address gets a notice. Your own only: an
      // Admin changes a Member's through /:staffId/admin-email.
      .post(
        '/:staffId/email',
        signedIn(auth),
        emailChangeLimit,
        validate('param', staffParams),
        validate('json', changeEmailBody),
        async (c) => {
          const { staffId } = c.req.valid('param');
          // Parsed: the email is already lowercased.
          const { email, currentPassword } = c.req.valid('json');
          const me = await withActorTx(c, async (ctx) => {
            requireCanChangeProfile(ctx.actor, staffId);
            const owner = await findEmailOwner(ctx, email);
            if (owner === 'self') {
              const message = 'That’s already your email.';
              throw new ValidationError(message, [{ path: 'email', message }]);
            }
            // Better Auth answers 200 for an address in use, to hide it, so Ping checks.
            if (owner === 'taken') throw new ConflictError(EMAIL_TAKEN);
            const self = await findStaffMember(ctx, staffId);
            if (!self) throw new NotFoundError();
            return self;
          });
          await confirmPassword(c, options, currentPassword);

          // After the check's transaction, so SMTP never holds a pooled connection open. A
          // failed send was already reported; `held` is staging working as configured.
          const sent = await requestEmailChange(auth, {
            headers: c.req.raw.headers,
            newEmail: email,
          });
          if (sent === 'taken') throw new ConflictError(EMAIL_TAKEN);
          if (sent !== 'sent') {
            throw new ServiceUnavailableError(EMAIL_NOT_SENT);
          }
          // The current inbox may be the one they've lost, so a failed notice is reported and
          // never blocks the change.
          await mailer
            .send(ownEmailChangeNotice({ to: me.email, name: me.name, newEmail: email, appUrl }))
            .catch((error: unknown) => options.reportError(error, c));
          // A second transaction, after the send (conventions.md › Server routes): the
          // request is recorded only once the link went.
          await withActorTx(c, (ctx) => recordEmailChangeRequested(ctx));
          return c.body(null, 202);
        },
      )

      // An Admin changes a Member's email, for someone who has lost their inbox (#147). A
      // link goes to the new address, which changes the email when it's opened (the same
      // confirm route as above), and a notice goes to the old one. Every rule that makes an
      // abuse noisy is listed in ADR 0004's amendment of 2026-12-16. Someone who was an Admin
      // in the last 7 days is refused.
      .post(
        '/:staffId/admin-email',
        signedIn(auth),
        emailChangeLimit,
        validate('param', staffParams),
        validate('json', changeStaffEmailBody),
        async (c) => {
          const { staffId } = c.req.valid('param');
          // Parsed: the email is already lowercased.
          const { email, currentPassword } = c.req.valid('json');
          const { member, admin } = await withActorTx(c, async (ctx) => {
            const activeAdminIds = await lockAndReadActiveAdmins(ctx);
            const found = await findStaffMember(ctx, staffId);
            requireCanChangeStaffEmail(ctx.actor, { activeAdminIds, target: found });
            if (!found) throw new NotFoundError();
            const owner = await findEmailOwner(ctx, email, staffId);
            if (owner === 'self') {
              const message = 'That’s already their email.';
              throw new ValidationError(message, [{ path: 'email', message }]);
            }
            if (owner === 'taken') throw new ConflictError(EMAIL_TAKEN);
            const self = await findStaffMember(ctx, ctx.actor.staffId);
            return {
              member: found,
              admin: { id: ctx.actor.staffId, name: self?.name ?? 'A Ping Admin' },
            };
          });
          await confirmPassword(c, options, currentPassword);

          // After the check's transaction, so SMTP never holds a pooled connection open.
          const token = await mintAdminEmailChangeToken(auth, {
            staffId,
            currentEmail: member.email,
            newEmail: email,
            requestedBy: admin.id,
          });
          let sent: SendResult | 'failed';
          try {
            sent = await mailer.send(
              adminEmailChangeEmail({
                to: email,
                name: member.name,
                adminName: admin.name,
                appUrl,
                token,
              }),
            );
          } catch (error) {
            options.reportError(error, c);
            sent = 'failed';
          }
          // `held` is staging working as configured: refused, but not reported.
          if (sent !== 'sent') throw new ServiceUnavailableError(EMAIL_NOT_SENT);
          await recordEmailChangeLink(database.authDb, { staffId, token });

          // The old inbox is often dead in the case this is for, so a failed notice is
          // reported and never blocks the change.
          await mailer
            .send(
              emailChangeNoticeEmail({
                to: member.email,
                name: member.name,
                adminName: admin.name,
                newEmail: email,
              }),
            )
            .catch((error: unknown) => options.reportError(error, c));

          // A second transaction, after the send (conventions.md › Server routes): the
          // request is recorded only once the link went. In the Admin's name without
          // checking them again: the link is out whatever happened to their session since,
          // so it's recorded, and a failure is reported rather than answered (an error
          // here would only invite sending a second link).
          await database
            .withStaffTx(admin.id, (tx) =>
              recordAdminEmailChangeRequested(tx, { adminId: admin.id, staffId }),
            )
            .catch((error: unknown) => options.reportError(error, c));
          return c.body(null, 202);
        },
      )

      // Invite someone by name, email and role, with the inviting Admin's password. Every
      // active Admin is emailed when the role is Admin.
      .post(
        '/invites',
        signedIn(auth),
        inviteLimit,
        validate('json', inviteStaffBody),
        async (c) => {
          // Parsed: the email is already lowercased.
          const input = c.req.valid('json');
          const requireCanInvite = async (ctx: ActorTx) => {
            requireCanManageInvites(ctx.actor);
            const owner = await findEmailOwnerState(ctx, input.email);
            if (owner) throw new ConflictError(EMAIL_IN_USE[owner]);
          };
          await withActorTx(c, requireCanInvite);
          await confirmPassword(c, options, input.currentPassword);

          const { token, tokenHash } = newInviteToken();
          const { staffId, recipients } = await withActorTx(c, async (ctx) => {
            await requireCanInvite(ctx);
            const created = await createInvite(ctx, {
              name: input.name,
              email: input.email,
              role: input.role,
              tokenHash,
              expiresAt: inviteExpiry(),
            });
            return {
              staffId: created,
              recipients: input.role === 'admin' ? await listActiveAdmins(ctx.tx) : [],
            };
          }).catch((error: unknown) => {
            if (isUniqueViolation(error)) throw new ConflictError(EMAIL_IN_USE.invited);
            throw error;
          });
          publish({ kind: 'staff.changed', staffId });

          const sent = await sendInvite(c, {
            staffId,
            name: input.name,
            email: input.email,
            token,
          });
          await tellAdmins(c, {
            recipients,
            change: 'invited',
            actorId: c.var.session.staffId,
            person: { id: staffId, name: input.name },
          });
          return c.json(
            invitedView(
              {
                id: staffId,
                name: input.name,
                email: input.email,
                role: input.role,
                emailHeldUntil: null,
              },
              sent,
            ),
            201,
          );
        },
      )

      // Resend: a new token, which invalidates the old one, and a new email.
      .post(
        '/:staffId/invite/resend',
        signedIn(auth),
        inviteLimit,
        validate('param', staffParams),
        async (c) => {
          const { staffId } = c.req.valid('param');
          const { token, tokenHash } = newInviteToken();
          const person = await withActorTx(c, async (ctx) => {
            requireCanManageInvites(ctx.actor);
            const found = await findStaffMember(ctx, staffId);
            if (!found) throw new NotFoundError();
            if (found.state !== 'invited') throw new ConflictError('They’ve already joined Ping.');
            // Checked again under the row lock: they may have joined since `found` was read.
            if (!(await replaceInvite(ctx, { staffId, tokenHash, expiresAt: inviteExpiry() }))) {
              throw new ConflictError('They’ve already joined Ping.');
            }
            return found;
          });
          publish({ kind: 'staff.changed', staffId });

          const sent = await sendInvite(c, {
            staffId,
            name: person.name,
            email: person.email,
            token,
          });
          return c.json(invitedView(person, sent));
        },
      )

      // Cancel: hard-deletes the Invited person, who has written nothing.
      .delete(
        '/:staffId/invite',
        signedIn(auth),
        inviteLimit,
        validate('param', staffParams),
        async (c) => {
          const { staffId } = c.req.valid('param');
          await withActorTx(c, async (ctx) => {
            requireCanManageInvites(ctx.actor);
            const found = await findStaffMember(ctx, staffId);
            if (!found) throw new NotFoundError();
            if (!(await cancelInvite(ctx, staffId))) {
              throw new ConflictError('They’ve already joined Ping. Deactivate them instead.');
            }
          });
          publish({ kind: 'staff.changed', staffId });
          return c.body(null, 204);
        },
      )
  );
}
