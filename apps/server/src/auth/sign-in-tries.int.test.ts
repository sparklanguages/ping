// The limit on wrong passwords at sign-in, counted per email whichever IP they come from
// (product.md › Sign-in). Through the real routes, with One-time passwords on.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { asOwner, createStaffMember, type StaffFixture } from '../db/test-support';
import { Browser, oneTimePasswordFor } from '../test/browser';
import {
  createTestApp,
  inviteTokenFor,
  jsonHeaders,
  resetTokenFor,
  startSession,
  type TestApp,
} from '../test/test-app';

let testApp: TestApp;
beforeAll(() => {
  testApp = createTestApp({ signInCodes: true });
});
afterAll(async () => {
  await testApp.close();
});

const WRONG = 'not-the-right-password';

/** One sign-in from an IP of its own. */
const attempt = (email: string, password: string) =>
  new Browser(testApp.app).signIn({ email, password });

/** `count` wrong passwords for `email` at once, each from its own IP. */
async function wrongPasswords(email: string, count: number): Promise<number[]> {
  const answers = await Promise.all(Array.from({ length: count }, () => attempt(email, WRONG)));
  return answers.map((res) => res.status);
}

/** Everything the person signing in can see. */
async function answerTo(res: Response) {
  return { status: res.status, headers: [...res.headers], body: await res.json() };
}

/** Signs in with a One-time password and trusts the device. */
async function trustedBrowser(member: StaffFixture): Promise<Browser> {
  const browser = new Browser(testApp.app);
  await browser.signIn(member);
  await browser.sendOtp();
  const res = await browser.verifyOtp(oneTimePasswordFor(testApp.mailbox, member.email), true);
  expect(res.status).toBe(200);
  return browser;
}

/** The same browser on a new IP, so only the limit per email can refuse it. */
function onNewIp(browser: Browser, password: { email: string; password: string }) {
  return testApp.app.request('/api/auth/sign-in/email', {
    method: 'POST',
    headers: jsonHeaders({ cookie: browser.header() }),
    body: JSON.stringify(password),
  });
}

describe('wrong passwords at sign-in', () => {
  it('are limited to 10 per email from any IP, then even the right password waits', async () => {
    const member = await createStaffMember();
    expect(await wrongPasswords(member.email, 10)).toEqual(Array(10).fill(401));
    const res = await attempt(member.email.toUpperCase(), member.password);
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ code: 'TOO_MANY_WRONG_PASSWORDS' });

    const other = await createStaffMember();
    expect((await attempt(other.email, other.password)).status).toBe(200);
  });

  it('get no more tries when sent at once', async () => {
    const member = await createStaffMember();
    const statuses = await wrongPasswords(member.email, 14);
    expect(statuses.filter((status) => status === 401)).toHaveLength(10);
    expect(statuses.filter((status) => status === 429)).toHaveLength(4);
  });

  it('get the same answers for an email nobody has', async () => {
    const member = await createStaffMember();
    const nobody = `nobody-${randomUUID()}@example.test`;
    expect(await wrongPasswords(nobody, 10)).toEqual(await wrongPasswords(member.email, 10));
    expect(await answerTo(await attempt(nobody, WRONG))).toEqual(
      await answerTo(await attempt(member.email, WRONG)),
    );
  });

  it('don’t include right ones', async () => {
    const member = await createStaffMember();
    await wrongPasswords(member.email, 9);
    for (let i = 0; i < 3; i++) {
      expect((await attempt(member.email, member.password)).status).toBe(200);
    }
    expect((await attempt(member.email, WRONG)).status).toBe(401);
    expect((await attempt(member.email, WRONG)).status).toBe(429);
  });

  it('are recorded as locked once refused, naming the Staff member', async () => {
    const member = await createStaffMember();
    await wrongPasswords(member.email, 10);
    const browser = new Browser(testApp.app);
    await browser.signIn(member);
    const events = await asOwner(async (query) => {
      const result = await query(
        'select kind, target_staff_id, reason from audit_event where ip_address = $1',
        [browser.ip],
      );
      return result.rows;
    });
    expect(events).toEqual([
      { kind: 'sign_in_failed', target_staff_id: member.id, reason: 'locked' },
    ]);
  });

  it('start again after a password reset', async () => {
    const member = await createStaffMember();
    await wrongPasswords(member.email, 10);
    const browser = new Browser(testApp.app);
    await browser.post('/request-password-reset', { email: member.email });
    await testApp.settled();
    const newPassword = 'a-new-password-for-ping';
    const reset = await browser.post('/reset-password', {
      token: resetTokenFor(testApp.mailbox, member.email),
      newPassword,
    });
    expect(reset.status).toBe(200);
    expect((await attempt(member.email, newPassword)).status).toBe(200);
  });
});

describe('a Trusted device', () => {
  it('still signs in while other devices wait, with 10 wrong passwords of its own', async () => {
    const member = await createStaffMember();
    const browser = await trustedBrowser(member);
    await wrongPasswords(member.email, 10);

    for (let i = 0; i < 10; i++) {
      const res = await onNewIp(browser, { email: member.email, password: WRONG });
      expect(res.status).toBe(401);
    }
    expect((await onNewIp(browser, member)).status).toBe(429);
  });

  it('signs in with the right password while other devices wait', async () => {
    const member = await createStaffMember();
    const browser = await trustedBrowser(member);
    await wrongPasswords(member.email, 10);
    expect((await onNewIp(browser, member)).status).toBe(200);
  });

  it('only counts for the Staff member who trusted it', async () => {
    const [member, other] = [await createStaffMember(), await createStaffMember()];
    const browser = await trustedBrowser(other);
    await wrongPasswords(member.email, 10);
    expect((await onNewIp(browser, member)).status).toBe(429);
  });

  it('waits like any other once it is forgotten', async () => {
    const member = await createStaffMember();
    const browser = await trustedBrowser(member);
    await wrongPasswords(member.email, 10);
    await asOwner((query) =>
      query(
        `update verification set expires_at = now() - interval '1 second'
         where identifier like 'trust-device-%' and value = $1`,
        [member.id],
      ),
    );
    expect((await onNewIp(browser, member)).status).toBe(429);
  });
});

describe('a sign-in that fails with a server error', () => {
  /** Runs `work` while one of Better Auth's database calls fails. */
  async function whileFailing(
    call: 'createSession' | 'consumeVerificationValue',
    work: () => Promise<void>,
  ) {
    const { internalAdapter } = await testApp.auth.$context;
    const failing = vi
      .spyOn(internalAdapter, call)
      .mockRejectedValue(new Error('database unreachable'));
    try {
      await work();
    } finally {
      failing.mockRestore();
    }
  }

  it('doesn’t count as a wrong password', async () => {
    const member = await createStaffMember();
    await whileFailing('createSession', async () => {
      for (let i = 0; i < 10; i++) {
        expect((await attempt(member.email, member.password)).status).toBe(500);
      }
    });
    expect((await attempt(member.email, member.password)).status).toBe(200);
  });

  it('doesn’t count as a wrong One-time password', async () => {
    const member = await createStaffMember();
    const browser = new Browser(testApp.app);
    await browser.signIn(member);
    await browser.sendOtp();
    const otp = oneTimePasswordFor(testApp.mailbox, member.email);
    await whileFailing('consumeVerificationValue', async () => {
      for (let i = 0; i < 10; i++) expect((await browser.verifyOtp(otp)).status).toBe(500);
    });
    expect((await browser.verifyOtp(otp)).status).toBe(200);
  });
});

describe('accepting an invite', () => {
  it('signs the person in, whatever was tried at their email before', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const email = `invitee-${randomUUID()}@example.test`;
    const invited = await testApp.app.request('/api/staff/invites', {
      method: 'POST',
      headers: jsonHeaders({ cookie: await startSession(testApp, admin.id) }),
      body: JSON.stringify({
        name: 'Nuria Soler',
        email,
        role: 'member',
        currentPassword: admin.password,
      }),
    });
    expect(invited.status).toBe(201);
    expect(await wrongPasswords(email, 10)).toEqual(Array(10).fill(401));

    const accepted = await testApp.app.request('/api/invites/accept', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({
        token: inviteTokenFor(testApp.mailbox, email),
        password: 'a-new-password-for-ping',
      }),
    });
    expect(accepted.status).toBe(200);
  });
});
