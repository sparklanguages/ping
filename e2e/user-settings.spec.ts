import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { linkFor } from './outbox';
import { PASSWORD, signedInAs, useOwnClientIp } from './support';

useOwnClientIp();

/** Invites someone new and joins as them on `page`, so no test renames a seeded person. */
async function joinAs(page: Page, admin: Page, name: string, email: string): Promise<void> {
  await admin.goto('/staff');
  await admin.getByRole('button', { name: 'Invite', exact: true }).click();
  const invite = admin.getByRole('dialog', { name: 'Invite a Staff member' });
  await invite.getByLabel('Name').fill(name);
  await invite.getByLabel('Email').fill(email);
  await invite.getByRole('button', { name: 'Send invite' }).click();
  await expect(invite).toBeHidden();
  await page.goto(await linkFor(email, '/accept-invite'));
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Set password and join' }).click();
  await expect(page.getByRole('button', { name: `Account: ${name}` })).toBeVisible();
}

test('User settings, from the avatar menu, changes your display name and asks for a new email', async ({
  page,
  browser,
}) => {
  const id = randomUUID().slice(0, 8);
  const name = `Nuria ${id}`;
  const newName = `Nuria Soler ${id}`;
  const email = `nuria-${id}@example.test`;
  const newEmail = `nuria-new-${id}@example.test`;
  const admin = await signedInAs(browser, 'marta.ruiz@example.com');
  await joinAs(page, admin, name, email);
  await admin.context().close();

  await page.getByRole('button', { name: `Account: ${name}` }).click();
  await expect(page.getByRole('menuitem', { name: 'Edit profile' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'User settings' }).click();
  await expect(page).toHaveURL('/settings');
  await expect(page.getByRole('heading', { name: 'User settings', level: 1 })).toBeVisible();

  // Display name: refused when empty, then saved and shown in the top bar.
  const profile = page.getByRole('region', { name: 'Profile' });
  const displayName = profile.getByLabel('Display name');
  await expect(displayName).toHaveValue(name);
  await displayName.fill('');
  await profile.getByRole('button', { name: 'Save name' }).click();
  await expect(profile.getByText('Enter your name.')).toBeVisible();
  await expect(displayName).toBeFocused();
  await displayName.fill(newName);
  await profile.getByRole('button', { name: 'Save name' }).click();
  await expect(profile.getByRole('status')).toHaveText('Saved.');
  await expect(page.getByRole('button', { name: `Account: ${newName}` })).toBeVisible();

  // Email: a bad address is refused; a good one gets a link, and nothing changes yet.
  const emailSection = page.getByRole('region', { name: 'Email' });
  await expect(emailSection).toContainText(email);
  await emailSection.getByLabel('New email').fill('nuria');
  await emailSection.getByRole('button', { name: 'Send link' }).click();
  await expect(
    emailSection.getByText('Enter an email address like name@example.com.'),
  ).toBeVisible();
  await emailSection.getByLabel('New email').fill(newEmail);
  await emailSection.getByRole('button', { name: 'Send link' }).click();
  await expect(emailSection.getByRole('status')).toContainText(`Check ${newEmail} for the link.`);
  await expect(emailSection.getByRole('status')).toContainText(`you sign in with ${email}`);

  // The page opens from its address too, with the saved name.
  await page.reload();
  await expect(page.getByLabel('Display name')).toHaveValue(newName);

  // The link in the email changes it.
  await page.goto(await linkFor(newEmail, '/confirm-email'));
  await page.getByRole('button', { name: 'Confirm new email' }).click();
  await expect(page.getByRole('heading', { name: 'Your email is changed' })).toBeVisible();
});
