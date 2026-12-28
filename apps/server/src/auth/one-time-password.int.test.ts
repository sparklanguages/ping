// One-time passwords at sign-in, with SIGN_IN_CODES=on (#129). Through the real routes:
// POST /api/auth/sign-in/email, /two-factor/send-otp and /two-factor/verify-otp.
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asOwner, createStaffMember } from '../db/test-support';
import { Browser, oneTimePasswordFor, uniqueIp } from '../test/browser';
import {
  createTestApp,
  inviteTokenFor,
  jsonHeaders,
  resetTokenFor,
  type TestApp,
} from '../test/test-app';
import { ONE_TIME_PASSWORD_RATE_LIMITS, UNUSED_TWO_FACTOR_PATHS } from './one-time-password';

let testApp: TestApp;
beforeAll(() => {
  testApp = createTestApp({ signInCodes: true });
});
afterAll(async () => {
  await testApp.close();
});

/** A browser on the app with One-time passwords on. */
const openBrowser = (ip?: string) => new Browser(testApp.app, ip);

/** The One-time password in the latest email to `email`. */
const latestOtp = (email: string) => oneTimePasswordFor(testApp.mailbox, email);

/** A 6-digit One-time password that isn't `otp`. */
const wrong = (otp: string) => (otp === '000000' ? '111111' : '000000');

async function errorCode(res: Response): Promise<string | undefined> {
  const body = (await res.json()) as { code?: string };
  return body.code;
}

type AuditRow = {
  kind: string;
  actor_id: string | null;
  target_staff_id: string | null;
  reason: string | null;
  trusted_device: boolean | null;
};

async function auditFor(ip: string): Promise<AuditRow[]> {
  return asOwner(async (query) => {
    const result = await query<AuditRow>(
      `select kind, actor_id, target_staff_id, reason, trusted_device from audit_event
       where ip_address = $1 order by created_at`,
      [ip],
    );
    return result.rows;
  });
}

/** Moves every send for the member's open challenges past the 60-second gap. */
async function ageSends(): Promise<void> {
  await asOwner((query) =>
    query(
      `update verification set value = split_part(value, ':', 1) || ':' || $1
       where identifier like '2fa-sends-%'`,
      [String(Date.now() - 61_000)],
    ),
  );
}

/** Signs in with a password and a One-time password, and returns the browser. */
async function signedIn(member: { email: string; password: string }, trustDevice = false) {
  const browser = openBrowser();
  await browser.signIn(member);
  await browser.sendOtp();
  const res = await browser.verifyOtp(latestOtp(member.email), trustDevice);
  expect(res.status).toBe(200);
  return browser;
}

describe('the password step', () => {
  it('answers a correct password with a challenge, not a session, and records nothing yet', async () => {
    const member = await createStaffMember();
    const browser = openBrowser();
    const res = await browser.signIn(member);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ twoFactorRedirect: true, twoFactorMethods: ['otp'] });
    expect(browser.has('session_token')).toBe(false);
    expect(browser.has('two_factor')).toBe(true);
    expect(await auditFor(browser.ip)).toEqual([]);
  });

  it('records a wrong password with reason password', async () => {
    const member = await createStaffMember();
    const browser = openBrowser();
    const res = await browser.signIn({ email: member.email, password: 'wrong-password-1' });
    expect(res.status).toBe(401);
    expect(await auditFor(browser.ip)).toEqual([
      {
        kind: 'sign_in_failed',
        actor_id: null,
        target_staff_id: member.id,
        reason: 'password',
        trusted_device: null,
      },
    ]);
  });

  it('refuses a Deactivated Staff member before the One-time password step', async () => {
    const deactivated = await createStaffMember({ deactivated: true });
    const browser = openBrowser();
    const res = await browser.signIn(deactivated);
    expect(res.status).toBe(403);
    expect(browser.has('two_factor')).toBe(false);
    expect(testApp.mailbox.sent.some((mail) => mail.to === deactivated.email)).toBe(false);
    expect(await auditFor(browser.ip)).toEqual([
      {
        kind: 'sign_in_failed',
        actor_id: null,
        target_staff_id: deactivated.id,
        reason: 'deactivated',
        trusted_device: null,
      },
    ]);
  });
});

describe('the One-time password step', () => {
  it('emails a One-time password and signs in with it', async () => {
    const member = await createStaffMember();
    const browser = openBrowser();
    await browser.signIn(member);
    expect((await browser.sendOtp()).status).toBe(200);
    const otp = latestOtp(member.email);
    expect(otp).toMatch(/^\d{6}$/);
    const mail = testApp.mailbox.sent.findLast((sent) => sent.to === member.email);
    expect(mail?.headers).toEqual({ 'OTP-Token': `"${otp}"; origin="http://localhost:5173"` });

    const res = await browser.verifyOtp(otp);
    expect(res.status).toBe(200);
    expect(browser.has('session_token')).toBe(true);
    expect(browser.has('two_factor')).toBe(false);
    expect(await auditFor(browser.ip)).toEqual([
      {
        kind: 'sign_in_succeeded',
        actor_id: member.id,
        target_staff_id: member.id,
        reason: null,
        trusted_device: null,
      },
    ]);
  });

  it('stores only a hash of the One-time password, for 10 minutes', async () => {
    const member = await createStaffMember();
    const browser = openBrowser();
    await browser.signIn(member);
    const before = Date.now();
    await browser.sendOtp();
    const otp = latestOtp(member.email);
    const row = await asOwner(async (query) => {
      const result = await query<{ value: string; expires_at: Date }>(
        `select value, expires_at from verification where identifier = $1`,
        [`2fa-otp-${browser.challenge()}`],
      );
      return result.rows[0];
    });
    const hash = createHash('sha256').update(otp).digest('base64url');
    expect(row?.value).toBe(`${hash}:0`);
    const minutes = ((row?.expires_at.getTime() ?? 0) - before) / 60_000;
    expect(minutes).toBeGreaterThan(9.9);
    expect(minutes).toBeLessThanOrEqual(10.1);
  });

  it('refuses a wrong One-time password and records it with reason code', async () => {
    const member = await createStaffMember();
    const browser = openBrowser();
    await browser.signIn(member);
    await browser.sendOtp();
    const res = await browser.verifyOtp(wrong(latestOtp(member.email)));
    expect(res.status).toBe(401);
    expect(await errorCode(res)).toBe('INVALID_CODE');
    expect(browser.has('session_token')).toBe(false);
    expect(await auditFor(browser.ip)).toEqual([
      {
        kind: 'sign_in_failed',
        actor_id: null,
        target_staff_id: member.id,
        reason: 'code',
        trusted_device: null,
      },
    ]);
  });

  it('refuses a Staff member Deactivated while signing in, and records it with reason deactivated', async () => {
    const member = await createStaffMember();
    const admin = await createStaffMember();
    const browser = openBrowser();
    await browser.signIn(member);
    await browser.sendOtp();
    await asOwner((query) =>
      query('update staff_member set deactivated_at = now(), deactivated_by = $2 where id = $1', [
        member.id,
        admin.id,
      ]),
    );
    const res = await browser.verifyOtp(latestOtp(member.email));
    expect(res.status).toBe(403);
    expect(await errorCode(res)).toBe('STAFF_MEMBER_DEACTIVATED');
    expect(browser.has('session_token')).toBe(false);
    expect(await auditFor(browser.ip)).toEqual([
      {
        kind: 'sign_in_failed',
        actor_id: null,
        target_staff_id: member.id,
        reason: 'deactivated',
        trusted_device: null,
      },
    ]);
  });

  it('records a check with no sign-in in progress with reason no_challenge', async () => {
    const browser = openBrowser();
    const res = await browser.verifyOtp('123456');
    expect(res.status).toBe(401);
    expect(await errorCode(res)).toBe('INVALID_TWO_FACTOR_COOKIE');
    expect(await auditFor(browser.ip)).toEqual([
      {
        kind: 'sign_in_failed',
        actor_id: null,
        target_staff_id: null,
        reason: 'no_challenge',
        trusted_device: null,
      },
    ]);
  });

  it('records a check after the sign-in timed out with reason no_challenge, naming the Staff member', async () => {
    const member = await createStaffMember();
    const browser = openBrowser();
    await browser.signIn(member);
    await browser.sendOtp();
    await asOwner((query) =>
      query(
        `update verification set expires_at = now() - interval '1 second' where identifier = $1`,
        [browser.challenge()],
      ),
    );
    const res = await browser.verifyOtp(latestOtp(member.email));
    expect(res.status).toBe(401);
    expect(await errorCode(res)).toBe('INVALID_TWO_FACTOR_COOKIE');
    expect(await auditFor(browser.ip)).toEqual([
      {
        kind: 'sign_in_failed',
        actor_id: null,
        target_staff_id: member.id,
        reason: 'no_challenge',
        trusted_device: null,
      },
    ]);
  });

  it('stops working once used', async () => {
    const member = await createStaffMember();
    const browser = openBrowser();
    await browser.signIn(member);
    await browser.sendOtp();
    const otp = latestOtp(member.email);
    const challenge = browser.header();
    expect((await browser.verifyOtp(otp)).status).toBe(200);
    // The same challenge and One-time password again, from a copy of the old cookies.
    const replay = await testApp.app.request('/api/auth/two-factor/verify-otp', {
      method: 'POST',
      headers: jsonHeaders({ 'fly-client-ip': uniqueIp(), cookie: challenge }),
      body: JSON.stringify({ code: otp }),
    });
    expect(replay.status).toBe(401);
  });

  it('stops working after 5 wrong guesses', async () => {
    const member = await createStaffMember();
    const browser = openBrowser();
    await browser.signIn(member);
    await browser.sendOtp();
    const otp = latestOtp(member.email);
    for (let i = 0; i < 5; i++) {
      expect((await browser.verifyOtp(wrong(otp))).status).toBe(401);
    }
    const res = await browser.verifyOtp(otp);
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe('TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE');
    expect(browser.has('session_token')).toBe(false);
  });

  it('stops working once it expires', async () => {
    const member = await createStaffMember();
    const browser = openBrowser();
    await browser.signIn(member);
    await browser.sendOtp();
    await asOwner((query) =>
      query(
        `update verification set expires_at = now() - interval '1 second'
         where identifier like '2fa-otp-%'`,
      ),
    );
    const res = await browser.verifyOtp(latestOtp(member.email));
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe('OTP_HAS_EXPIRED');
  });

  it('locks the account for 15 minutes after 10 consecutive failures', async () => {
    const member = await createStaffMember();
    const browser = openBrowser();
    await browser.signIn(member);
    for (let round = 0; round < 2; round++) {
      await ageSends();
      expect((await browser.sendOtp()).status).toBe(200);
      const otp = latestOtp(member.email);
      for (let i = 0; i < 5; i++) await browser.verifyOtp(wrong(otp));
    }
    const locked = await asOwner(async (query) => {
      const result = await query<{ failed: number; locked_until: Date | null }>(
        'select failed_verification_count as failed, locked_until from two_factor where user_id = $1',
        [member.id],
      );
      return result.rows[0];
    });
    expect(locked?.failed).toBe(10);
    const minutes = ((locked?.locked_until?.getTime() ?? 0) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(14.9);
    expect(minutes).toBeLessThanOrEqual(15);

    // Even a fresh challenge and the right One-time password are refused while locked.
    const next = openBrowser();
    await next.signIn(member);
    await next.sendOtp();
    const res = await next.verifyOtp(latestOtp(member.email));
    expect(res.status).toBe(429);
    expect(await errorCode(res)).toBe('ACCOUNT_TEMPORARILY_LOCKED');
    expect(await auditFor(next.ip)).toEqual([
      {
        kind: 'sign_in_failed',
        actor_id: null,
        target_staff_id: member.id,
        reason: 'locked',
        trusted_device: null,
      },
    ]);
  });

  it('needs a sign-in challenge: a signed-in session can’t mail itself One-time passwords', async () => {
    const member = await createStaffMember();
    const browser = await signedIn(member);
    const sentBefore = testApp.mailbox.sent.length;
    const res = await browser.sendOtp();
    expect(res.status).toBe(401);
    expect(testApp.mailbox.sent.length).toBe(sentBefore);
  });
});

describe('sending a new One-time password', () => {
  it('waits 60 seconds between sends, and allows 3 per sign-in challenge', async () => {
    const member = await createStaffMember();
    const browser = openBrowser();
    await browser.signIn(member);
    expect((await browser.sendOtp()).status).toBe(200);

    const tooSoon = await browser.sendOtp();
    expect(tooSoon.status).toBe(429);
    const body = (await tooSoon.json()) as { code: string; retryAfterSeconds: number };
    expect(body.code).toBe('ONE_TIME_PASSWORD_WAIT');
    expect(body.retryAfterSeconds).toBeGreaterThan(55);
    expect(body.retryAfterSeconds).toBeLessThanOrEqual(60);

    await ageSends();
    expect((await browser.sendOtp()).status).toBe(200);
    await ageSends();
    expect((await browser.sendOtp()).status).toBe(200);
    await ageSends();
    const fourth = await browser.sendOtp();
    expect(fourth.status).toBe(429);
    expect(await errorCode(fourth)).toBe('ONE_TIME_PASSWORD_SEND_LIMIT');

    const sent = testApp.mailbox.sent.filter((mail) => mail.to === member.email);
    expect(sent).toHaveLength(3);
    // Each new One-time password replaces the last.
    const res = await browser.verifyOtp(latestOtp(member.email));
    expect(res.status).toBe(200);
  });
});

describe('One-time passwords across a Staff member’s sign-ins', () => {
  /** Signs in from an IP of its own and asks for a One-time password. */
  async function send(member: { email: string; password: string }) {
    const browser = openBrowser();
    await browser.signIn(member);
    return { browser, res: await browser.sendOtp() };
  }
  const sentTo = (email: string) => testApp.mailbox.sent.filter((mail) => mail.to === email);

  /** Moves every counted send for the Staff member `ms` into the past. */
  async function ageStaffSends(staffId: string, ms: number) {
    await asOwner((query) =>
      query(
        `update verification set value = (
           select string_agg((at::bigint - $2::bigint)::text, ',')
             from unnest(string_to_array(value, ',')) as at)
         where identifier = $1`,
        [`one-time-password-sends-${staffId}`, ms],
      ),
    );
  }

  it('are sent at most 10 times an hour, even at once', async () => {
    const member = await createStaffMember();
    const browsers = Array.from({ length: 13 }, () => openBrowser());
    // One after another: passwords being checked at once count towards the limit on wrong ones.
    for (const browser of browsers) await browser.signIn(member);
    const answers = await Promise.all(browsers.map((browser) => browser.sendOtp()));
    expect(answers.filter((res) => res.status === 200)).toHaveLength(10);
    const refused = answers.filter((res) => res.status === 429);
    expect(refused).toHaveLength(3);
    for (const res of refused) {
      expect(await errorCode(res)).toBe('ONE_TIME_PASSWORD_STAFF_LIMIT');
    }
    expect(sentTo(member.email)).toHaveLength(10);

    const other = await createStaffMember();
    expect((await send(other)).res.status).toBe(200);

    await ageStaffSends(member.id, 60 * 60 * 1000);
    expect((await send(member)).res.status).toBe(200);
  });

  it('are sent at most 20 times in 24 hours', async () => {
    const member = await createStaffMember();
    for (let hour = 0; hour < 2; hour++) {
      for (let i = 0; i < 10; i++) expect((await send(member)).res.status).toBe(200);
      await ageStaffSends(member.id, 60 * 60 * 1000);
    }
    expect((await send(member)).res.status).toBe(429);
    await ageStaffSends(member.id, 22 * 60 * 60 * 1000);
    expect((await send(member)).res.status).toBe(200);
  });

  it('give back a send whose email failed', async () => {
    const member = await createStaffMember();
    testApp.mailbox.failingTo = member.email;
    try {
      for (let i = 0; i < 10; i++) await send(member);
    } finally {
      testApp.mailbox.failingTo = undefined;
    }
    expect((await send(member)).res.status).toBe(200);
  });

  it('start again after a password reset', async () => {
    const member = await createStaffMember();
    for (let i = 0; i < 10; i++) await send(member);
    const browser = openBrowser();
    await browser.post('/request-password-reset', { email: member.email });
    await testApp.settled();
    const password = 'a-new-password-for-ping';
    await browser.post('/reset-password', {
      token: resetTokenFor(testApp.mailbox, member.email),
      newPassword: password,
    });
    expect((await send({ email: member.email, password })).res.status).toBe(200);
  });

  it('allow 10 wrong guesses in all, even at once on different sign-ins', async () => {
    const member = await createStaffMember();
    const sends = await Promise.all(Array.from({ length: 6 }, () => send(member)));
    const otps = testApp.mailbox.sent
      .filter((mail) => mail.to === member.email)
      .map((mail) => mail.text.match(/^\d{6}$/m)?.[0]);
    const guess = ['000000', '111111', '222222'].find((code) => !otps.includes(code)) ?? '';
    const codes: (string | undefined)[] = [];
    // Two at once would race for one sign-in's One-time password, so one each per round.
    for (let round = 0; round < 3; round++) {
      const answers = await Promise.all(sends.map(({ browser }) => browser.verifyOtp(guess)));
      codes.push(...(await Promise.all(answers.map(errorCode))));
    }
    expect(codes.filter((code) => code === 'INVALID_CODE')).toHaveLength(10);
    expect(codes.filter((code) => code === 'ACCOUNT_TEMPORARILY_LOCKED')).toHaveLength(8);
  });

  it('count wrong guesses again from none after a right one', async () => {
    const member = await createStaffMember();
    for (let round = 0; round < 3; round++) {
      const { browser } = await send(member);
      const otp = latestOtp(member.email);
      for (let i = 0; i < 4; i++) {
        expect((await browser.verifyOtp(wrong(otp))).status).toBe(401);
      }
      expect((await browser.verifyOtp(otp)).status).toBe(200);
    }
  });
});

describe('a One-time password email that fails to send', () => {
  it('gives the send back, so it doesn’t use up the sign-in’s 3 sends', async () => {
    const member = await createStaffMember();
    const browser = openBrowser();
    await browser.signIn(member);
    testApp.mailbox.failingTo = member.email;
    try {
      // The plugin still answers that it was sent.
      expect((await browser.sendOtp()).status).toBe(200);
    } finally {
      testApp.mailbox.failingTo = undefined;
    }

    // The 60-second gap still applies after a failed send.
    expect((await browser.sendOtp()).status).toBe(429);
    for (let i = 0; i < 3; i++) {
      await ageSends();
      expect((await browser.sendOtp()).status).toBe(200);
    }
    await ageSends();
    expect(await errorCode(await browser.sendOtp())).toBe('ONE_TIME_PASSWORD_SEND_LIMIT');
    expect(testApp.mailbox.sent.filter((mail) => mail.to === member.email)).toHaveLength(3);
  });
});

describe('trusted devices', () => {
  it('skips the One-time password on a device trusted at sign-in, and records it', async () => {
    const member = await createStaffMember();
    const browser = await signedIn(member, true);
    expect(browser.has('trust_device')).toBe(true);

    const res = await browser.signIn(member);
    expect(res.status).toBe(200);
    expect(await res.json()).not.toHaveProperty('twoFactorRedirect');
    expect(browser.has('session_token')).toBe(true);
    expect((await auditFor(browser.ip)).at(-1)).toEqual({
      kind: 'sign_in_succeeded',
      actor_id: member.id,
      target_staff_id: member.id,
      reason: null,
      trusted_device: true,
    });
  });

  it('trusts the device for 30 days', async () => {
    const member = await createStaffMember();
    await signedIn(member, true);
    const rows = await asOwner(async (query) => {
      const result = await query<{ expires_at: Date }>(
        `select expires_at from verification where identifier like 'trust-device-%' and value = $1`,
        [member.id],
      );
      return result.rows;
    });
    expect(rows).toHaveLength(1);
    const days = ((rows[0]?.expires_at.getTime() ?? 0) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
  });

  it('forgets every trusted device when the password is reset', async () => {
    const member = await createStaffMember();
    const browser = await signedIn(member, true);
    await browser.post('/request-password-reset', { email: member.email });
    await testApp.settled();
    const res = await browser.post('/reset-password', {
      token: resetTokenFor(testApp.mailbox, member.email),
      newPassword: 'a-new-password-for-ping',
    });
    expect(res.status).toBe(200);
    const again = await browser.signIn({
      email: member.email,
      password: 'a-new-password-for-ping',
    });
    expect(await again.json()).toMatchObject({ twoFactorRedirect: true });
  });
});

describe('the two-factor routes Ping doesn’t use', () => {
  it.each(UNUSED_TWO_FACTOR_PATHS)('turns off %s, so nobody can opt out', async (path) => {
    const member = await createStaffMember();
    const browser = await signedIn(member);
    const res = await browser.post(path, { password: member.password, code: '123456' });
    expect(res.status).toBe(404);
  });
});

describe('the rate limits on the One-time password routes', () => {
  // Everyone on a school's network shares one public IP (#129 review).
  it('leaves room for a whole office signing in from one IP', async () => {
    const office = uniqueIp();
    const setCount = (path: string, count: number) =>
      asOwner((query) =>
        query(
          `insert into rate_limit (id, key, count, last_request) values (gen_random_uuid(), $1, $2, $3)
           on conflict (key) do update set count = excluded.count, last_request = excluded.last_request`,
          [`${office}|${path}`, count, Date.now()],
        ),
      );
    // 30 Staff members have each had a One-time password, 10 asked for another, and each
    // typed one wrong: the next Staff member still gets through.
    await setCount('/two-factor/send-otp', 30 + 10);
    await setCount('/two-factor/verify-otp', 30 * 2);
    const member = await createStaffMember();
    const browser = openBrowser(office);
    await browser.signIn(member);
    expect((await browser.sendOtp()).status).toBe(200);
    expect((await browser.verifyOtp(latestOtp(member.email))).status).toBe(200);
  });

  // The limiter keeps its counts in the rate_limit table, not in the process, so a deploy or
  // restart doesn't hand anyone a fresh set of guesses (#129).
  it.each(Object.entries(ONE_TIME_PASSWORD_RATE_LIMITS))(
    'keeps the %s limit in the database, where a restart leaves it in place',
    async (path, rule) => {
      const browser = openBrowser();
      const key = `${browser.ip}|${path}`;
      await browser.post(path, { code: '000000' });
      const counted = await asOwner(async (query) => {
        const result = await query<{ count: number }>(
          'select count from rate_limit where key = $1',
          [key],
        );
        return result.rows;
      });
      expect(counted).toEqual([{ count: 1 }]);
      await asOwner((query) =>
        query('update rate_limit set count = $1, last_request = $2 where key = $3', [
          rule.max,
          Date.now(),
          key,
        ]),
      );

      // The row decides, not the process: a fresh app refuses the next attempt while the row
      // stands, and lets it through once the row is gone. (Two apps in one test process
      // share Better Auth's in-memory store, so only the second half tells the stores apart.)
      const fresh = createTestApp({ signInCodes: true });
      const attempt = () =>
        fresh.app.request(`/api/auth${path}`, {
          method: 'POST',
          headers: jsonHeaders({ 'fly-client-ip': browser.ip }),
          body: JSON.stringify({ code: '000000' }),
        });
      try {
        expect((await attempt()).status).toBe(429);
        await asOwner((query) => query('delete from rate_limit where key = $1', [key]));
        expect((await attempt()).status).toBe(401);
      } finally {
        await fresh.close();
      }
    },
  );
});

describe('with SIGN_IN_CODES off', () => {
  it('signs in with the password alone, as before', async () => {
    const off = createTestApp();
    try {
      const member = await createStaffMember();
      const browser = new Browser(off.app);
      const res = await browser.signIn(member);
      expect(res.status).toBe(200);
      expect(browser.has('session_token')).toBe(true);
      expect(await auditFor(browser.ip)).toEqual([
        {
          kind: 'sign_in_succeeded',
          actor_id: member.id,
          target_staff_id: member.id,
          reason: null,
          trusted_device: null,
        },
      ]);
    } finally {
      await off.close();
    }
  });
});

describe('accepting an invite', () => {
  it('creates the two_factor row and goes on to the One-time password step', async () => {
    const admin = await createStaffMember({ role: 'admin' });
    const email = `invitee-${randomUUID()}@example.test`;
    const adminBrowser = await signedIn(admin);
    const invited = await testApp.app.request('/api/staff/invites', {
      method: 'POST',
      headers: jsonHeaders({ cookie: adminBrowser.header() }),
      body: JSON.stringify({
        name: 'Nuria Soler',
        email,
        role: 'member',
        currentPassword: admin.password,
      }),
    });
    expect(invited.status).toBe(201);

    const accept = await testApp.app.request('/api/invites/accept', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({
        token: inviteTokenFor(testApp.mailbox, email),
        password: 'a-new-password-for-ping',
      }),
    });
    expect(accept.status).toBe(200);
    expect(await accept.json()).toEqual({ ok: true, oneTimePassword: true });
    const cookies = accept.headers.getSetCookie().join('\n');
    expect(cookies).toContain('two_factor=');
    expect(cookies).not.toMatch(/session_token=[^;]/);
    const rows = await asOwner((query) =>
      query('select 1 from two_factor tf join "user" u on u.id = tf.user_id where u.email = $1', [
        email,
      ]),
    );
    expect(rows.rowCount).toBe(1);
  });
});
