// The actions that ask for your own password again, and the emails about them (product.md ›
// Your password, again; › Staff members and roles). Who may do each action is in the
// permission matrix.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asOwner, createStaffMember, type StaffFixture } from '../../db/test-support';
import {
  createTestApp,
  jsonHeaders,
  resetTokenFor,
  signIn,
  type TestApp,
} from '../../test/test-app';

let testApp: TestApp;
beforeAll(() => {
  testApp = createTestApp();
});
afterAll(async () => {
  await testApp.close();
});

type SignedIn = { staff: StaffFixture; cookie: string };

async function signedIn(options: { role?: 'admin' | 'member'; name?: string } = {}) {
  const staff = await createStaffMember(options);
  return { staff, cookie: await signIn(testApp, staff) };
}

const freshEmail = () => `new-${randomUUID()}@example.test`;

function send(who: SignedIn | undefined, path: string, body: unknown, method = 'POST') {
  return testApp.app.request(path, {
    method,
    headers: jsonHeaders(who ? { cookie: who.cookie } : {}),
    body: JSON.stringify(body),
  });
}

const mailTo = (address: string) => testApp.mailbox.sent.filter((mail) => mail.to === address);

async function rows<T extends object>(text: string, values: unknown[]): Promise<T[]> {
  return asOwner(async (query) => (await query<T>(text, values)).rows);
}

const failedChecks = (staffId: string) =>
  rows<{ actor_id: string; target_staff_id: string; ip_address: string | null }>(
    `select actor_id, target_staff_id, ip_address from audit_event
      where kind = 'password_check_failed' and actor_id = $1`,
    [staffId],
  );

const roleAndState = async (staffId: string) =>
  (
    await rows<{ role: string; deactivated: boolean }>(
      'select role, deactivated_at is not null as deactivated from staff_member where id = $1',
      [staffId],
    )
  )[0];

const errorOf = async (res: Response) =>
  (
    (await res.json()) as {
      error: { code: string; message: string; issues?: { path: string; message: string }[] };
    }
  ).error;

/** Asks for a new own email with this password: the simplest action that checks one. */
const tryPassword = (who: SignedIn, currentPassword: string) =>
  send(who, `/api/staff/${who.staff.id}/email`, { email: freshEmail(), currentPassword });

/** Each action, ready to send for a new Admin, and whether it left everything as it was. */
const ACTIONS: [
  string,
  (admin: SignedIn) => Promise<{
    send(password: { currentPassword?: string }): Response | Promise<Response>;
    nothingChanged(): Promise<boolean>;
  }>,
][] = [
  [
    'changing your own email',
    async (admin) => {
      const email = freshEmail();
      return {
        send: (password) =>
          send(admin, `/api/staff/${admin.staff.id}/email`, { email, ...password }),
        nothingChanged: async () => mailTo(email).length + mailTo(admin.staff.email).length === 0,
      };
    },
  ],
  [
    'changing a Member’s email',
    async (admin) => {
      const member = await createStaffMember();
      const email = freshEmail();
      return {
        send: (password) =>
          send(admin, `/api/staff/${member.id}/admin-email`, { email, ...password }),
        nothingChanged: async () => mailTo(email).length + mailTo(member.email).length === 0,
      };
    },
  ],
  ...(['member', 'admin'] as const).map((role): (typeof ACTIONS)[number] => [
    `inviting someone as ${role}`,
    async (admin) => {
      const email = freshEmail();
      return {
        send: (password) =>
          send(admin, '/api/staff/invites', { name: 'Rosa Ferrer', email, role, ...password }),
        nothingChanged: async () =>
          mailTo(email).length === 0 &&
          (await rows('select 1 from "user" where email = $1', [email])).length === 0,
      };
    },
  ]),
  [
    'making someone an Admin',
    async (admin) => {
      const member = await createStaffMember();
      return {
        send: (password) =>
          send(admin, `/api/staff/${member.id}/role`, { role: 'admin', ...password }, 'PATCH'),
        nothingChanged: async () => (await roleAndState(member.id))?.role === 'member',
      };
    },
  ],
  [
    'reactivating an Admin',
    async (admin) => {
      const gone = await createStaffMember({ role: 'admin', deactivated: true });
      return {
        send: (password) => send(admin, `/api/staff/${gone.id}/reactivate`, password),
        nothingChanged: async () => (await roleAndState(gone.id))?.deactivated === true,
      };
    },
  ],
];

describe('asking for your password again', () => {
  it.each(ACTIONS)('%s needs it, refuses a wrong one, then goes ahead', async (_name, prepare) => {
    const admin = await signedIn({ role: 'admin' });
    const action = await prepare(admin);

    const missing = await action.send({});
    expect(missing.status).toBe(400);
    expect((await errorOf(missing)).issues).toEqual([
      { path: 'currentPassword', message: 'Enter your password.' },
    ]);
    expect(await failedChecks(admin.staff.id)).toEqual([]);

    const wrong = await action.send({ currentPassword: 'not-my-password' });
    expect(wrong.status).toBe(400);
    expect((await errorOf(wrong)).issues).toEqual([
      { path: 'currentPassword', message: 'That isn’t your password.' },
    ]);
    expect(await action.nothingChanged()).toBe(true);
    expect(await failedChecks(admin.staff.id)).toEqual([
      {
        actor_id: admin.staff.id,
        target_staff_id: admin.staff.id,
        ip_address: expect.stringMatching(/^10\./),
      },
    ]);

    const right = await action.send({ currentPassword: admin.staff.password });
    expect(right.status).toBeLessThan(300);
    expect(await action.nothingChanged()).toBe(false);
  });

  it('isn’t needed to reactivate a Member or to make an Admin a Member', async () => {
    const admin = await signedIn({ role: 'admin' });
    const gone = await createStaffMember({ deactivated: true });
    const other = await createStaffMember({ role: 'admin' });
    // As a page loaded before this release sends it: no body at all.
    const res = await testApp.app.request(`/api/staff/${gone.id}/reactivate`, {
      method: 'POST',
      headers: { ...jsonHeaders({ cookie: admin.cookie }), 'content-type': '' },
    });
    expect(res.status).toBe(200);
    const demoted = await send(admin, `/api/staff/${other.id}/role`, { role: 'member' }, 'PATCH');
    expect(demoted.status).toBe(200);
  });

  it('refuses the sixth try after five wrong ones, right or not, for that person only', async () => {
    const rosa = await signedIn();
    for (let i = 0; i < 5; i++) expect((await tryPassword(rosa, 'wrong')).status).toBe(400);
    const sixth = await tryPassword(rosa, rosa.staff.password);
    expect(sixth.status).toBe(429);
    expect(await errorOf(sixth)).toEqual({
      code: 'rate_limited',
      message: 'Too many tries. Wait 15 minutes, or reset your password.',
    });
    // They can still sign in, and nobody else is affected.
    await signIn(testApp, rosa.staff);
    const jordi = await signedIn();
    expect((await tryPassword(jordi, jordi.staff.password)).status).toBe(202);
  });

  it('gives no more tries to requests sent at once', async () => {
    const rosa = await signedIn();
    const statuses = await Promise.all(
      Array.from({ length: 9 }, async () => (await tryPassword(rosa, 'wrong')).status),
    );
    expect(statuses.filter((status) => status === 400)).toHaveLength(5);
    expect(statuses.filter((status) => status === 429)).toHaveLength(4);
  });

  it('starts counting again once they reset their password', async () => {
    const rosa = await signedIn();
    for (let i = 0; i < 5; i++) await tryPassword(rosa, 'wrong');
    await send(undefined, '/api/auth/request-password-reset', { email: rosa.staff.email });
    await testApp.settled();
    const newPassword = 'a-new-password-for-ping';
    const reset = await send(undefined, '/api/auth/reset-password', {
      token: resetTokenFor(testApp.mailbox, rosa.staff.email),
      newPassword,
    });
    expect(reset.status).toBe(200);
    const cookie = await signIn(testApp, { email: rosa.staff.email, password: newPassword });
    expect((await tryPassword({ ...rosa, cookie }, newPassword)).status).toBe(202);
  });

  it('refuses a Member before checking the password, and counts nothing', async () => {
    const member = await signedIn();
    const target = await createStaffMember();
    for (let i = 0; i < 6; i++) {
      const res = await send(
        member,
        `/api/staff/${target.id}/role`,
        { role: 'admin', currentPassword: 'wrong' },
        'PATCH',
      );
      expect(res.status).toBe(403);
    }
    expect(await failedChecks(member.staff.id)).toEqual([]);
    expect((await tryPassword(member, member.staff.password)).status).toBe(202);
  });
});

describe('the emails about these changes', () => {
  it('tell your current address when you ask to change your own email', async () => {
    const rosa = await signedIn({ name: 'Rosa Ferrer' });
    const email = freshEmail();
    const body = { email, currentPassword: rosa.staff.password };
    expect((await send(rosa, `/api/staff/${rosa.staff.id}/email`, body)).status).toBe(202);
    const notices = mailTo(rosa.staff.email);
    expect(notices).toHaveLength(1);
    expect(notices[0]?.text).toContain(`asked to change your Ping email to ${email}`);
    expect(notices[0]?.text).toContain('/forgot-password');
    expect(notices[0]?.text).not.toContain('#token=');
  });

  it('don’t stop your own email change when the current address can’t be reached', async () => {
    const rosa = await signedIn();
    testApp.mailbox.failingTo = rosa.staff.email;
    const reportedBefore = testApp.reported.length;
    try {
      expect((await tryPassword(rosa, rosa.staff.password)).status).toBe(202);
    } finally {
      delete testApp.mailbox.failingTo;
    }
    expect(testApp.reported.length).toBe(reportedBefore + 1);
  });

  it('tell every active Admin when someone is invited as an Admin, and nobody for a Member', async () => {
    const marta = await signedIn({ role: 'admin', name: 'Marta Ruiz' });
    const other = await createStaffMember({ role: 'admin' });
    const gone = await createStaffMember({ role: 'admin', deactivated: true });
    const invite = (role: 'admin' | 'member') =>
      send(marta, '/api/staff/invites', {
        name: 'Nuria Soler',
        email: freshEmail(),
        role,
        currentPassword: marta.staff.password,
      });

    expect((await invite('member')).status).toBe(201);
    expect(mailTo(other.email)).toHaveLength(0);

    expect((await invite('admin')).status).toBe(201);
    expect(mailTo(other.email).map((mail) => mail.text)).toEqual([
      expect.stringContaining('Marta Ruiz invited Nuria Soler to Ping as an Admin.'),
    ]);
    expect(mailTo(marta.staff.email)[0]?.text).toContain('This was done from your Ping account');
    expect(mailTo(gone.email)).toHaveLength(0);
  });

  it('tell every active Admin about a new Admin, and the person too when they’re made a Member', async () => {
    const marta = await signedIn({ role: 'admin', name: 'Marta Ruiz' });
    const other = await createStaffMember({ role: 'admin' });
    const jordi = await createStaffMember({ name: 'Jordi Puig' });
    const setRole = (role: 'admin' | 'member') =>
      send(
        marta,
        `/api/staff/${jordi.id}/role`,
        role === 'admin' ? { role, currentPassword: marta.staff.password } : { role },
        'PATCH',
      );

    expect((await setRole('admin')).status).toBe(200);
    expect(mailTo(other.email).at(-1)?.text).toContain('Marta Ruiz made Jordi Puig a Ping Admin.');
    expect(mailTo(jordi.email)).toHaveLength(0);

    expect((await setRole('member')).status).toBe(200);
    expect(mailTo(other.email).at(-1)?.text).toContain('Marta Ruiz made Jordi Puig a Member.');
    expect(mailTo(marta.staff.email)).toHaveLength(2);
    expect(mailTo(jordi.email).map((mail) => mail.text)).toEqual([
      expect.stringContaining('Marta Ruiz made you a Member in Ping.'),
    ]);

    // Already a Member: nothing changes, so nobody is told.
    expect((await setRole('member')).status).toBe(200);
    expect(mailTo(other.email)).toHaveLength(2);
  });

  it('send one email, not two, to an Admin who makes themself a Member', async () => {
    const marta = await signedIn({ role: 'admin' });
    const body = { role: 'member' };
    expect((await send(marta, `/api/staff/${marta.staff.id}/role`, body, 'PATCH')).status).toBe(
      200,
    );
    expect(mailTo(marta.staff.email)).toHaveLength(1);
    expect(mailTo(marta.staff.email)[0]?.text).toContain('They made themself a Member.');
  });

  it('don’t undo the change when they fail', async () => {
    const marta = await signedIn({ role: 'admin' });
    const jordi = await createStaffMember();
    testApp.mailbox.failing = true;
    try {
      const body = { role: 'admin', currentPassword: marta.staff.password };
      expect((await send(marta, `/api/staff/${jordi.id}/role`, body, 'PATCH')).status).toBe(200);
    } finally {
      testApp.mailbox.failing = false;
    }
    expect((await roleAndState(jordi.id))?.role).toBe('admin');
    expect(testApp.reported.length).toBeGreaterThan(0);
  });
});
