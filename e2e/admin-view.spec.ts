import { expect, type Page, test } from '@playwright/test';
import { sendThreadResponse, signedInAs, signIn, startThread, useOwnClientIp } from './support';

useOwnClientIp();

/** Laura makes a Private channel with one Thread in it, on `page`. */
async function privateChannelWithThread(page: Page, name: string, title: string) {
  await page.getByRole('button', { name: 'Create channel' }).click();
  const create = page.getByRole('dialog', { name: 'Create a Channel' });
  await create.getByLabel('Name').fill(name);
  await create.getByRole('radio', { name: /^Private/ }).check();
  await create.getByRole('button', { name: 'Create channel' }).click();
  await expect(page).toHaveURL(/\/channels\/[0-9a-f-]{36}$/);
  const channelUrl = page.url();
  const channelId = channelUrl.split('/').at(-1) ?? '';
  await expect(await startThread(page, title, { channelId })).toBeVisible();
  return { channelUrl, threadUrl: page.url() };
}

// Marta is a company Admin and isn't in the Channel (#131).
test('an Admin finds a Private channel, reads it, and makes themself its Channel admin', async ({
  page,
  browser,
}) => {
  const run = `${test.info().project.name} ${Date.now()}`;
  const name = `Contracts ${run}`;
  const title = `Salaries ${run}`;
  const laura = await signedInAs(browser, 'laura.gomez@example.com');
  const { channelUrl, threadUrl } = await privateChannelWithThread(laura, name, title);
  await sendThreadResponse(laura, laura.getByRole('region', { name: title }), 'Signed by both.');

  // Only Admins have the link, and the Channel is on no other list.
  await signIn(page, 'marta.ruiz@example.com');
  const sidebar = page.getByRole('navigation', { name: 'Channels' });
  await page.goto('/browse');
  await page.getByRole('link', { name: 'See Private channels' }).click();
  await expect(page).toHaveURL(/list=private/);
  const row = page
    .getByRole('list', { name: 'Private channels' })
    .getByRole('listitem')
    .filter({ hasText: name });
  await expect(row.getByText('Laura Gómez')).toBeVisible();
  await expect(row.getByText('Joined')).toHaveCount(0);
  await row.getByRole('link', { name }).click();

  // The Channel opens straight away, read-only, under the banner.
  await expect(page).toHaveURL(channelUrl);
  const banner = page.getByRole('region', { name: 'Admin view' });
  await expect(banner.getByText('You’re not in this Private channel')).toBeVisible();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New Thread' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Join' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^(React|Save)/ })).toHaveCount(0);
  await expect(sidebar.getByRole('link', { name })).toHaveCount(0);

  // So does a link to its Thread.
  await page.goto(threadUrl);
  const panel = page.getByRole('region', { name: title });
  await expect(panel).toBeVisible();
  // On a phone the Channel stays behind the Thread, so the last banner is the one on screen.
  await expect(banner.last()).toBeVisible();
  await expect(panel.getByText('Signed by both.')).toBeVisible();
  await expect(panel.getByRole('textbox')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: /^(React|Save|Resolve|Share)/ })).toHaveCount(0);

  // Stepping in makes it an ordinary Channel of theirs, with the Thread still open.
  await banner.last().getByRole('button', { name: 'Make me Channel admin' }).click();
  await expect(banner).toHaveCount(0);
  await sendThreadResponse(page, panel, 'Joining to help.');
  await page.goto(channelUrl);
  await expect(page.getByRole('button', { name: 'New Thread' })).toBeVisible();
  await laura.goto(channelUrl);
  await laura.getByRole('link', { name: 'Members' }).click();
  await expect(laura.getByText('Marta Ruiz').first()).toBeVisible();
});

test('a Thread shared with an Admin opens as their own, and the rest of its Private channel read-only', async ({
  page,
  browser,
}) => {
  const run = `${test.info().project.name} ${Date.now()}`;
  const sharedTitle = `Lease ${run}`;
  const otherTitle = `Payroll ${run}`;
  const laura = await signedInAs(browser, 'laura.gomez@example.com');
  const { channelUrl, threadUrl } = await privateChannelWithThread(
    laura,
    `Building ${run}`,
    sharedTitle,
  );
  await laura.getByRole('button', { name: 'Share Thread' }).click();
  const share = laura.getByRole('dialog', { name: 'Share this Thread' });
  await share.getByRole('textbox', { name: 'Add someone by name' }).fill('marta');
  await share.getByRole('button', { name: 'Marta Ruiz' }).click();
  await expect(laura.getByRole('button', { name: 'Shared with 1: Marta Ruiz' })).toBeVisible();
  const channelId = channelUrl.split('/').at(-1) ?? '';
  await laura.goto(channelUrl);
  await expect(await startThread(laura, otherTitle, { channelId })).toBeVisible();
  const otherUrl = laura.url();

  // Her Ping for the shared Thread adds no Mark read to the Channel, which is read-only.
  await signIn(page, 'marta.ruiz@example.com');
  const banner = page.getByRole('region', { name: 'Admin view' });
  await page.goto(channelUrl);
  await expect(banner).toBeVisible();
  await expect(page.getByText(/\d+ new$/)).toBeVisible();
  await expect(page.getByRole('button', { name: `Mark ${sharedTitle} read` })).toHaveCount(0);

  // The shared Thread itself: she takes part, with no banner.
  await page.goto(threadUrl);
  await sendThreadResponse(page, page.getByRole('region', { name: sharedTitle }), 'Agreed.');
  await expect(banner).toHaveCount(0);

  // The Channel, and its other Thread, are the Admin view.
  await page.goto(channelUrl);
  await expect(banner).toBeVisible();
  await expect(page.getByRole('heading', { name: otherTitle })).toBeVisible();
  await page.goto(otherUrl);
  const other = page.getByRole('region', { name: otherTitle });
  await expect(other).toBeVisible();
  await expect(banner.last()).toBeVisible();
  await expect(other.getByRole('textbox')).toHaveCount(0);
});
