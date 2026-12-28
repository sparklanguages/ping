// The auth module's queries. Each takes a transaction from withStaffTx or
// withAnonymousTx, except the user lookup, which reads Better Auth's own table.
import { and, eq, gt, inArray, isNotNull, isNull, like, notLike, or, sql } from 'drizzle-orm';
import { type Database, schema, type Tx } from '../db';
import type { Actor } from '../permissions/actor';

const { auditEvent, session, staffMember, user, verification } = schema;

/**
 * The acting Staff member's role, read through the staff_member policy, which shows a
 * Deactivated (or unknown) Staff member nothing. Undefined means they act for nobody.
 */
export async function findActiveStaffRole(
  tx: Tx,
  staffId: string,
): Promise<Actor['role'] | undefined> {
  const rows = await tx
    .select({ role: staffMember.role })
    .from(staffMember)
    .where(eq(staffMember.id, staffId));
  return rows[0]?.role;
}

/** The staff_member row behind a sign-in, or undefined when there is none. */
export async function findStaffForSignIn(
  tx: Tx,
  staffId: string,
): Promise<{ deactivatedAt: Date | null } | undefined> {
  const rows = await tx
    .select({ deactivatedAt: staffMember.deactivatedAt })
    .from(staffMember)
    .where(eq(staffMember.id, staffId));
  return rows[0];
}

/**
 * Whether the Staff member has joined and isn't Deactivated: only they can reset a
 * password. A row the policy hides counts as not active.
 */
export async function isActiveStaff(tx: Tx, staffId: string): Promise<boolean> {
  const rows = await tx
    .select({ joinedAt: staffMember.joinedAt, deactivatedAt: staffMember.deactivatedAt })
    .from(staffMember)
    .where(eq(staffMember.id, staffId));
  const row = rows[0];
  return Boolean(row?.joinedAt && !row.deactivatedAt);
}

/**
 * An active Staff member's role and name, and when they last stopped being an Admin.
 * Undefined when they haven't joined, are Deactivated, or the policy hides them.
 */
export async function findActiveStaff(
  tx: Tx,
  staffId: string,
): Promise<{ role: Actor['role']; adminUntil: Date | null; name: string } | undefined> {
  const rows = await tx
    .select({ role: staffMember.role, adminUntil: staffMember.adminUntil, name: user.name })
    .from(staffMember)
    .innerJoin(user, eq(user.id, staffMember.id))
    .where(
      and(
        eq(staffMember.id, staffId),
        isNotNull(staffMember.joinedAt),
        isNull(staffMember.deactivatedAt),
      ),
    );
  return rows[0];
}

/** An Admin to email about a change: who they are and the address to tell them at. */
export type AdminContact = { id: string; name: string; email: string };

/** Every active Admin, with the address to tell them at. */
export async function listActiveAdmins(tx: Tx): Promise<AdminContact[]> {
  return tx
    .select({ id: staffMember.id, name: user.name, email: user.email })
    .from(staffMember)
    .innerJoin(user, eq(user.id, staffMember.id))
    .where(
      and(
        eq(staffMember.role, 'admin'),
        isNotNull(staffMember.joinedAt),
        isNull(staffMember.deactivatedAt),
      ),
    );
}

/** Every active Admin but one. */
export async function listOtherActiveAdmins(
  tx: Tx,
  exceptStaffId: string,
): Promise<AdminContact[]> {
  return (await listActiveAdmins(tx)).filter((admin) => admin.id !== exceptStaffId);
}

/** Signs a Staff member out everywhere. */
export async function deleteSessions(tx: Tx, staffId: string): Promise<void> {
  await tx.delete(session).where(eq(session.userId, staffId));
}

/** Whether a session is still there and hasn't expired. */
export async function isSessionLive(tx: Tx, sessionId: string): Promise<boolean> {
  const rows = await tx
    .select({ id: session.id })
    .from(session)
    .where(and(eq(session.id, sessionId), gt(session.expiresAt, sql`now()`)));
  return rows.length > 0;
}

export async function insertAuditEvent(
  tx: Tx,
  event: typeof auditEvent.$inferInsert,
): Promise<void> {
  await tx.insert(auditEvent).values(event);
}

/** The verification row identifier for an email-change token: its hash, never the token. */
const emailChangeIdentifier = (tokenHash: string) => `email-change:${tokenHash}`;

/**
 * Records a new email-change link as the only live one for that Staff member. Better
 * Auth's token is a stateless JWT; this row is what makes the link work once, and makes
 * an older link stop working when a newer one is sent.
 */
export async function recordEmailChangeToken(
  authDb: Database['authDb'],
  input: { staffId: string; tokenHash: string; expiresAt: Date },
): Promise<void> {
  await authDb.transaction(async (tx) => {
    await tx
      .delete(verification)
      .where(
        and(like(verification.identifier, 'email-change:%'), eq(verification.value, input.staffId)),
      );
    await tx.insert(verification).values({
      identifier: emailChangeIdentifier(input.tokenHash),
      value: input.staffId,
      expiresAt: input.expiresAt,
    });
  });
}

/** The Staff member a waiting email-change link is for, without using it up. */
export async function findEmailChangeToken(
  authDb: Database['authDb'],
  tokenHash: string,
): Promise<{ staffId: string } | undefined> {
  const rows = await authDb
    .select({ staffId: verification.value })
    .from(verification)
    .where(eq(verification.identifier, emailChangeIdentifier(tokenHash)));
  return rows[0];
}

/**
 * Uses up an email-change link: deletes its row and returns whose it was and when it
 * expires. Undefined for a link that's unknown, already used, or replaced by a newer one.
 * The delete is atomic, so two tabs opening the same link can't both use it.
 */
export async function takeEmailChangeToken(
  authDb: Database['authDb'],
  tokenHash: string,
): Promise<{ staffId: string; expiresAt: Date } | undefined> {
  const rows = await authDb
    .delete(verification)
    .where(eq(verification.identifier, emailChangeIdentifier(tokenHash)))
    .returning({ staffId: verification.value, expiresAt: verification.expiresAt });
  return rows[0];
}

/** The user an email belongs to, matched case-insensitively. Never logged. */
export async function findUserIdByEmail(
  authDb: Database['authDb'],
  email: string,
): Promise<string | undefined> {
  const rows = await authDb
    .select({ id: user.id })
    .from(user)
    .where(sql`lower(${user.email}) = lower(${email})`);
  return rows[0]?.id;
}

/**
 * Forgets every device the Staff member trusted, so their next sign-in asks for a One-time
 * password. Better Auth keeps each trusted device as a verification row, `trust-device-…`,
 * whose value is the user's ID; the browser's cookie stops working once its row is gone.
 */
export async function deleteTrustedDevices(
  authDb: Database['authDb'] | Tx,
  staffId: string,
): Promise<void> {
  await authDb
    .delete(verification)
    .where(and(like(verification.identifier, 'trust-device-%'), eq(verification.value, staffId)));
}

/**
 * Cancels a Staff member's unused links and sign-ins in progress: reset links, email-change
 * links, and sign-in challenges with their One-time passwords. Call it whenever their
 * password or email changes or they're Deactivated: in that change's transaction, or right
 * after it when Better Auth commits the change itself.
 *
 * Better Auth keeps each as a verification row whose value is the user's ID, so every such
 * row goes, a kind added later included. Only Trusted devices stay: deleteTrustedDevices
 * forgets those. The rows that hang off a challenge (its One-time password, wrong guesses
 * and Ping's send count) hold no user ID, so they're found by the challenge's identifier.
 * The Staff member's own count of One-time password sends goes too, so they can sign in
 * again right away.
 */
export async function cancelLinksAndSignIns(tx: Tx, staffId: string): Promise<void> {
  const cancelled = await tx
    .delete(verification)
    .where(
      or(
        and(eq(verification.value, staffId), notLike(verification.identifier, 'trust-device-%')),
        eq(verification.identifier, staffSendsIdentifier(staffId)),
      ),
    )
    .returning({ identifier: verification.identifier });
  const challengeRows = cancelled
    .filter(({ identifier }) => identifier.startsWith('2fa-'))
    .flatMap(({ identifier }) => [
      `2fa-otp-${identifier}`,
      `2fa-attempts-${identifier}`,
      `2fa-sends-${identifier}`,
    ]);
  if (challengeRows.length === 0) return;
  await tx.delete(verification).where(inArray(verification.identifier, challengeRows));
}

/** What a request for another One-time password gets: sent, wait, or out of sends. */
export type OneTimePasswordSend =
  | { allowed: true }
  | { allowed: false; reason: 'wait'; retryAfterSeconds: number }
  | { allowed: false; reason: 'challenge-limit' | 'staff-limit' };

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The verification row holding when each of a Staff member's recent sends was, in ms. */
const staffSendsIdentifier = (staffId: string) => `one-time-password-sends-${staffId}`;

async function findVerification(tx: Tx, identifier: string) {
  const rows = await tx
    .select({ id: verification.id, value: verification.value })
    .from(verification)
    .where(eq(verification.identifier, identifier));
  return rows[0];
}

async function saveVerification(
  tx: Tx,
  row: { id: string } | undefined,
  values: { identifier: string; value: string; expiresAt: Date },
): Promise<void> {
  if (row) await tx.update(verification).set(values).where(eq(verification.id, row.id));
  else await tx.insert(verification).values(values);
}

/** Makes concurrent sends and give-backs for one Staff member queue, until `tx` ends. */
async function lockStaffSends(tx: Tx, staffId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${staffSendsIdentifier(staffId)}))`);
}

const parseSends = (value: string | undefined) => (value ? value.split(',').map(Number) : []);

/**
 * Counts a One-time password send, against its sign-in challenge (at most `max` sends, at
 * least `gapMs` apart) and against the Staff member, whichever sign-in it's for (at most
 * `maxPerHour` and `maxPerDay`, over rolling windows). A refusal counts nothing.
 *
 * Both counts are verification rows, so a restart keeps them. The challenge's,
 * `2fa-sends-<challenge>`, is valued `<count>:<last send in ms>` and expires with the
 * challenge. A transaction-scoped advisory lock makes one Staff member's sends queue.
 */
export async function takeOneTimePasswordSend(
  authDb: Database['authDb'],
  input: {
    challenge: string;
    staffId: string;
    expiresAt: Date;
    max: number;
    gapMs: number;
    maxPerHour: number;
    maxPerDay: number;
    now: number;
  },
): Promise<OneTimePasswordSend> {
  const { now, staffId } = input;
  const identifier = `2fa-sends-${input.challenge}`;
  return authDb.transaction(async (tx) => {
    await lockStaffSends(tx, staffId);
    const row = await findVerification(tx, identifier);
    const [count = 0, last = 0] = (row?.value ?? '0:0').split(':').map(Number);
    if (count >= input.max) return { allowed: false, reason: 'challenge-limit' };
    const wait = last + input.gapMs - now;
    // `last`, not `count`: a send given back after a failed email still starts the gap.
    if (last > 0 && wait > 0) {
      return { allowed: false, reason: 'wait', retryAfterSeconds: Math.ceil(wait / 1000) };
    }

    const staffRow = await findVerification(tx, staffSendsIdentifier(staffId));
    const lastDay = parseSends(staffRow?.value).filter((at) => now - at < DAY_MS);
    const lastHour = lastDay.filter((at) => now - at < HOUR_MS);
    if (lastDay.length >= input.maxPerDay || lastHour.length >= input.maxPerHour) {
      return { allowed: false, reason: 'staff-limit' };
    }

    await saveVerification(tx, row, {
      identifier,
      value: `${count + 1}:${now}`,
      expiresAt: input.expiresAt,
    });
    await saveVerification(tx, staffRow, {
      identifier: staffSendsIdentifier(staffId),
      value: [...lastDay, now].join(','),
      expiresAt: new Date(now + DAY_MS),
    });
    return { allowed: true };
  });
}

/**
 * Gives back a send that takeOneTimePasswordSend counted, when the email then failed to go
 * out: the challenge's count drops by one, never below 0, and the Staff member's loses that
 * send. The time of the challenge's last send stays, so the gap before the next one still
 * applies. Does nothing when no send was counted.
 */
export async function giveBackOneTimePasswordSend(
  authDb: Database['authDb'],
  input: { challenge: string; staffId: string },
): Promise<void> {
  await authDb.transaction(async (tx) => {
    await lockStaffSends(tx, input.staffId);
    const row = await findVerification(tx, `2fa-sends-${input.challenge}`);
    if (!row) return;
    const [count = 0, last = 0] = row.value.split(':').map(Number);
    await tx
      .update(verification)
      .set({ value: `${Math.max(count - 1, 0)}:${last}` })
      .where(eq(verification.id, row.id));

    const staffRow = await findVerification(tx, staffSendsIdentifier(input.staffId));
    const sends = parseSends(staffRow?.value);
    const given = sends.indexOf(last);
    if (!staffRow || given === -1) return;
    await tx
      .update(verification)
      .set({ value: sends.toSpliced(given, 1).join(',') })
      .where(eq(verification.id, staffRow.id));
  });
}

/** Why `pnpm staff:change-email` refused. */
export type ChangeEmailRefusal = 'unknown-email' | 'email-in-use';

/**
 * Recovery for a Staff member who lost their inbox (#129): moves them to a new address,
 * signs them out everywhere, forgets their trusted devices, cancels their unused links and
 * sign-ins in progress, and records `email_changed` with no actor (a system action), all in
 * one transaction. Refuses an address any Staff member uses, Active, Invited or Deactivated:
 * every one has a user row.
 */
export async function changeStaffEmail(
  authDb: Database['authDb'],
  input: { currentEmail: string; newEmail: string },
): Promise<{ changed: true; staffId: string } | { changed: false; reason: ChangeEmailRefusal }> {
  return authDb.transaction(async (tx) => {
    const found = await tx
      .select({ id: user.id })
      .from(user)
      .where(sql`lower(${user.email}) = lower(${input.currentEmail})`)
      .for('update');
    const staffId = found[0]?.id;
    if (!staffId) return { changed: false, reason: 'unknown-email' };
    const taken = await tx
      .select({ id: user.id })
      .from(user)
      .where(sql`lower(${user.email}) = lower(${input.newEmail})`);
    if (taken.length > 0) return { changed: false, reason: 'email-in-use' };
    await tx.update(user).set({ email: input.newEmail }).where(eq(user.id, staffId));
    await deleteSessions(tx, staffId);
    await deleteTrustedDevices(tx, staffId);
    await cancelLinksAndSignIns(tx, staffId);
    await tx.insert(auditEvent).values({ kind: 'email_changed', targetStaffId: staffId });
    return { changed: true, staffId };
  });
}
