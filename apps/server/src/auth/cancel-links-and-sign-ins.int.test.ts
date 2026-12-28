// A Staff member's unused links and sign-ins in progress stop working when their password
// or email changes, or they're Deactivated (product.md › Password reset, › Profiles,
// › Deactivation). Through the real routes, with One-time passwords on.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { asOwner, createStaffMember, type StaffFixture } from '../db/test-support';
import { Browser, oneTimePasswordFor } from '../test/browser';
import {
  createTestApp,
  emailChangeTokenFor,
  jsonHeaders,
  resetTokenFor,
  startSession,
  type TestApp,
} from '../test/test-app';
import { changeStaffEmail } from './queries';

const NEW_PASSWORD = 'a-new-password-for-ping';

let testApp: TestApp;
beforeAll(() => {
  testApp = createTestApp({ signInCodes: true });
});
afterAll(async () => {
  await testApp.close();
});

const freshEmail = () => `new-${randomUUID()}@example.test`;

function post(path: string, body: unknown = {}, cookie?: string) {
  return testApp.app.request(path, {
    method: 'POST',
    headers: jsonHeaders(cookie ? { cookie } : {}),
    body: JSON.stringify(body),
  });
}

/** Asks for a reset link and returns its token. */
async function askForReset(member: StaffFixture): Promise<string> {
  await post('/api/auth/request-password-reset', { email: member.email });
  await testApp.settled();
  return resetTokenFor(testApp.mailbox, member.email);
}

const resetPassword = (token: string) =>
  post('/api/auth/reset-password', { token, newPassword: NEW_PASSWORD });

/** Asks to change the member's own email and returns the link's token. */
async function askForOwnEmailChange(member: StaffFixture, newEmail: string): Promise<string> {
  const cookie = await startSession(testApp, member.id);
  const res = await post(
    `/api/staff/${member.id}/email`,
    { email: newEmail, currentPassword: member.password },
    cookie,
  );
  expect(res.status).toBe(202);
  return emailChangeTokenFor(testApp.mailbox, newEmail);
}

const openEmailChange = (token: string) => post('/api/email-change/confirm', { token });

/** A sign-in waiting for its One-time password, which has been emailed. */
async function startSignIn(member: StaffFixture) {
  const browser = new Browser(testApp.app);
  await browser.signIn(member);
  expect((await browser.sendOtp()).status).toBe(200);
  return {
    browser,
    challenge: browser.challenge(),
    otp: oneTimePasswordFor(testApp.mailbox, member.email),
  };
}

type SignInInProgress = Awaited<ReturnType<typeof startSignIn>>;

/** Finishes a waiting sign-in and expects a session. */
async function expectSignInWorks({ browser, otp }: SignInInProgress) {
  expect((await browser.verifyOtp(otp)).status).toBe(200);
  expect(browser.has('session_token')).toBe(true);
}

/** Tries to finish a waiting sign-in, which was cancelled and left no row behind. */
async function expectSignInCancelled({ browser, challenge, otp }: SignInInProgress) {
  const res = await browser.verifyOtp(otp);
  expect(res.status).toBe(401);
  expect(await res.json()).toMatchObject({ code: 'INVALID_TWO_FACTOR_COOKIE' });
  expect(browser.has('session_token')).toBe(false);
  const rows = await asOwner((query) =>
    query('select identifier from verification where strpos(identifier, $1) > 0', [challenge]),
  );
  expect(rows.rows).toEqual([]);
}

async function expectResetCancelled(token: string) {
  const res = await resetPassword(token);
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ code: 'INVALID_TOKEN' });
}

async function expectEmailChangeCancelled(token: string) {
  expect((await openEmailChange(token)).status).toBe(404);
}

/** One of each: a reset link, an email-change link and a sign-in in progress. */
async function askForEverything(member: StaffFixture) {
  return {
    reset: await askForReset(member),
    emailChange: await askForOwnEmailChange(member, freshEmail()),
    signIn: await startSignIn(member),
  };
}

type Everything = Awaited<ReturnType<typeof askForEverything>>;

async function expectEverythingCancelled({ reset, emailChange, signIn }: Everything) {
  await expectSignInCancelled(signIn);
  await expectResetCancelled(reset);
  await expectEmailChangeCancelled(emailChange);
}

describe('a Staff member’s unused links and sign-ins in progress', () => {
  it('stop working when they reset their password', async () => {
    const member = await createStaffMember();
    const waiting = await askForEverything(member);
    expect((await resetPassword(await askForReset(member))).status).toBe(200);
    await expectEverythingCancelled(waiting);
  });

  it('stop working after a password reset even when the database fails for a moment', async () => {
    const member = await createStaffMember();
    const waiting = await askForEverything(member);
    const token = await askForReset(member);
    // Better Auth's own transaction, which uses the reset link up, goes through. The next
    // one, cancelling the rest, fails once.
    const { authDb } = testApp.database;
    const realTransaction = authDb.transaction.bind(authDb);
    const transaction = vi
      .spyOn(authDb, 'transaction')
      .mockImplementationOnce(realTransaction)
      .mockRejectedValueOnce(new Error('Connection terminated unexpectedly'));
    try {
      expect((await resetPassword(token)).status).toBe(200);
      expect(transaction).toHaveBeenCalledTimes(3);
    } finally {
      transaction.mockRestore();
    }
    await expectEverythingCancelled(waiting);
  });

  it('stop working when they change their own email', async () => {
    const member = await createStaffMember();
    const reset = await askForReset(member);
    const signIn = await startSignIn(member);
    const link = await askForOwnEmailChange(member, freshEmail());
    expect((await openEmailChange(link)).status).toBe(200);
    await expectSignInCancelled(signIn);
    await expectResetCancelled(reset);
  });

  it('stop working when the link an Admin asked for changes their email', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const member = await createStaffMember();
    const reset = await askForReset(member);
    const signIn = await startSignIn(member);
    const newEmail = freshEmail();
    const asked = await post(
      `/api/staff/${member.id}/admin-email`,
      { email: newEmail, currentPassword: admin.password },
      await startSession(testApp, admin.id),
    );
    expect(asked.status).toBe(202);
    expect((await openEmailChange(emailChangeTokenFor(testApp.mailbox, newEmail))).status).toBe(
      200,
    );
    await expectSignInCancelled(signIn);
    await expectResetCancelled(reset);
  });

  it('stop working when pnpm staff:change-email moves them to a new address', async () => {
    const member = await createStaffMember();
    const waiting = await askForEverything(member);
    const result = await changeStaffEmail(testApp.database.authDb, {
      currentEmail: member.email,
      newEmail: freshEmail(),
    });
    expect(result).toMatchObject({ changed: true });
    await expectEverythingCancelled(waiting);
  });

  it('stop working when they’re Deactivated, and stay that way once reactivated', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const cookie = await startSession(testApp, admin.id);
    const member = await createStaffMember();
    const waiting = await askForEverything(member);
    expect((await post(`/api/staff/${member.id}/deactivate`, {}, cookie)).status).toBe(200);
    expect((await post(`/api/staff/${member.id}/reactivate`, {}, cookie)).status).toBe(200);
    await expectEverythingCancelled(waiting);
  });

  it('keep working when it’s someone else whose password changes', async () => {
    const member = await createStaffMember();
    const other = await createStaffMember();
    const waiting = await askForEverything(member);
    expect((await resetPassword(await askForReset(other))).status).toBe(200);
    await expectSignInWorks(waiting.signIn);
    // The reset link goes last: using it cancels the rest.
    expect((await resetPassword(waiting.reset)).status).toBe(200);
  });

  it('keep an email-change link working when it’s someone else who’s Deactivated', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const cookie = await startSession(testApp, admin.id);
    const member = await createStaffMember();
    const other = await createStaffMember();
    const link = await askForOwnEmailChange(member, freshEmail());
    expect((await post(`/api/staff/${other.id}/deactivate`, {}, cookie)).status).toBe(200);
    expect((await openEmailChange(link)).status).toBe(200);
  });
});
