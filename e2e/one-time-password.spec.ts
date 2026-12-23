import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { linkFor, ONE_TIME_PASSWORD_PORT, oneTimePasswordFor } from './outbox';
import { PASSWORD, signIn, useOwnClientIp } from './support';

// Against the second server, with SIGN_IN_CODES=on (#129). Each project signs in as its own
// Staff member, one test at a time, so a spec never reads another's One-time password.
test.use({ baseURL: `http://localhost:${ONE_TIME_PASSWORD_PORT}` });
test.describe.configure({ mode: 'serial' });
useOwnClientIp();

const memberFor = (project: string) =>
  project === 'phone'
    ? { email: 'jordi.puig@example.com', name: 'Jordi Puig' }
    : { email: 'laura.gomez@example.com', name: 'Laura Gómez' };

/** Signs in with the password, and returns when the One-time password step shows. */
async function enterPassword(page: Page, email: string): Promise<number> {
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  const since = Date.now();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  return since;
}

async function signOut(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: `Account: ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to Ping' })).toBeVisible();
}

test('signs in with a One-time password, which submits itself once 6 digits are in', async ({
  page,
}, testInfo) => {
  const member = memberFor(testInfo.project.name);
  const since = await enterPassword(page, member.email);
  const otp = await oneTimePasswordFor(member.email, since);
  // Untrusted, so the next sign-in asks again.
  await page.getByRole('checkbox', { name: 'Trust this device for 30 days' }).uncheck();
  // Pasted with a space, as some mail apps copy it.
  await page.getByLabel('One-time password').fill(`${otp.slice(0, 3)} ${otp.slice(3)}`);
  await expect(page.getByRole('button', { name: `Account: ${member.name}` })).toBeVisible();

  await signOut(page, member.name);
  await enterPassword(page, member.email);
});

test('refuses a wrong One-time password, then takes the right one', async ({ page }, testInfo) => {
  const member = memberFor(testInfo.project.name);
  const since = await enterPassword(page, member.email);
  const otp = await oneTimePasswordFor(member.email, since);
  await page.getByLabel('One-time password').fill(otp === '000000' ? '111111' : '000000');
  await expect(page.getByRole('alert')).toHaveText(
    'That one-time password isn’t right. Check the email and try again.',
  );
  await page.getByLabel('One-time password').fill(otp);
  await expect(page.getByRole('button', { name: `Account: ${member.name}` })).toBeVisible();
});

test('sends a new One-time password after the 60-second wait', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'The wait is the server’s, the same at any size');
  test.setTimeout(120_000);
  const member = memberFor(testInfo.project.name);
  const firstSince = await enterPassword(page, member.email);
  const first = await oneTimePasswordFor(member.email, firstSince);
  const send = page.getByRole('button', { name: /Send a new one-time password/ });
  await expect(send).toBeDisabled();
  await expect(send).toHaveText(/in \d+ s$/);

  await expect(send).toHaveText('Send a new one-time password', { timeout: 65_000 });
  const secondSince = Date.now();
  await send.click();
  const second = await oneTimePasswordFor(member.email, secondSince);
  await expect(send).toBeDisabled();

  // Only the newest One-time password works.
  if (first !== second) {
    await page.getByLabel('One-time password').fill(first);
    await expect(page.getByRole('alert')).toBeVisible();
  }
  await page.getByLabel('One-time password').fill(second);
  await expect(page.getByRole('button', { name: `Account: ${member.name}` })).toBeVisible();
});

test('skips the One-time password on a trusted device', async ({ page }, testInfo) => {
  const member = memberFor(testInfo.project.name);
  const since = await enterPassword(page, member.email);
  await expect(page.getByRole('checkbox', { name: 'Trust this device for 30 days' })).toBeChecked();
  await page.getByLabel('One-time password').fill(await oneTimePasswordFor(member.email, since));
  const account = page.getByRole('button', { name: `Account: ${member.name}` });
  await expect(account).toBeVisible();

  await signOut(page, member.name);
  await page.getByLabel('Email').fill(member.email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(account).toBeVisible();
});

test('a timed-out sign-in from an invite says so on the sign-in page, once', async ({
  page,
  browser,
}, testInfo) => {
  const id = randomUUID().slice(0, 8);
  const email = `nuria-${id}@example.test`;

  // Marta invites Núria from the main server, in a browser of her own.
  const admin = await browser.newContext({
    ...testInfo.project.use,
    baseURL: 'http://localhost:3100',
    extraHTTPHeaders: {
      'fly-client-ip': `10.4.${testInfo.workerIndex % 250}.${testInfo.repeatEachIndex + 1}`,
    },
  });
  try {
    const marta = await admin.newPage();
    await signIn(marta, 'marta.ruiz@example.com');
    await marta.goto('/staff');
    await marta.getByRole('button', { name: 'Invite', exact: true }).click();
    const invite = marta.getByRole('dialog', { name: 'Invite a Staff member' });
    await invite.getByLabel('Name').fill(`Núria ${id}`);
    await invite.getByLabel('Email').fill(email);
    await invite.getByLabel('Your password').fill(PASSWORD);
    await invite.getByRole('button', { name: 'Send invite' }).click();
    await expect(invite).toBeHidden();
  } finally {
    await admin.close();
  }

  // Núria opens the link on the One-time password server and sets her password.
  const link = new URL(await linkFor(email, '/accept-invite'));
  await page.goto(`${link.pathname}${link.hash}`);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Set password and join' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  // The sign-in times out: its challenge cookie is gone, as after 10 minutes.
  await page.context().clearCookies({ name: /two_factor/ });
  await page.getByLabel('One-time password').fill('000000');
  await expect(page.getByRole('heading', { name: 'Sign in to Ping' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('Your sign-in timed out. Sign in again.');
  expect(new URL(page.url()).search).toBe('');

  // Once she signs in, the message is forgotten: signing out shows a clean page.
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  const since = Date.now();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('One-time password').fill(await oneTimePasswordFor(email, since));
  await signOut(page, `Núria ${id}`);
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in to Ping' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
