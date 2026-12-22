import { expect, test } from '@playwright/test';
import {
  SEED,
  sendThreadResponse,
  signedInAs,
  signIn,
  startThread,
  useOwnClientIp,
} from './support';

useOwnClientIp();

// From "Start a Thread in a Public channel without joining it, and the Shared Threads
// screen" (#120). Pablo isn't in Teaching; Laura is.
test('a Staff member starts a Thread in a Channel they haven’t joined, follows it in Shared Threads, and removes themself', async ({
  page,
  browser,
}) => {
  const title = `Whiteboard ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'pablo.serra@example.com');
  const panel = await startThread(page, title, { channelId: SEED.teaching });
  await expect(panel).toBeVisible();
  // They respond without joining.
  await sendThreadResponse(page, panel, 'The one in room 3.');

  // Laura, a member, answers and resolves it.
  const laura = await signedInAs(browser, 'laura.gomez@example.com');
  await laura.goto(page.url());
  const lauraPanel = laura.getByRole('region', { name: title });
  await sendThreadResponse(laura, lauraPanel, 'I have ordered a new one.');

  // The sidebar counts the Open ones; the screen lists it with its Channel and Ping.
  await page.goto('/');
  const entry = page.getByRole('link', { name: /^Shared Threads/ });
  await expect(entry).toHaveText(/Shared Threads\d+ Open$/);
  await entry.click();
  await expect(page.getByRole('heading', { name: 'Shared Threads', level: 1 })).toBeVisible();
  const main = page.getByRole('main');
  const row = main
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: title }) });
  await expect(row.getByText('1 new')).toBeVisible();
  await expect(row.getByText('Teaching')).toBeVisible();
  await expect(row.getByText('2 Thread Responses')).toBeVisible();

  // Resolved, it leaves the list live, and shows under Resolved. The choice is remembered.
  await lauraPanel.getByRole('button', { name: 'Resolve' }).click();
  const confirm = laura.getByRole('dialog', { name: 'Resolve this Thread?' });
  await confirm.getByRole('button', { name: 'Resolve' }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole('button', { name: 'Status: Open' }).click();
  await page.getByRole('menuitemradio', { name: 'Resolved' }).click();
  await page.keyboard.press('Escape');
  await expect(row.getByText('2 new')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Status: Resolved' })).toBeVisible();

  // It opens in its Channel. Anyone it's shared with may reopen it.
  await row.getByRole('link', { name: title }).click();
  await expect(page).toHaveURL(new RegExp(`/channels/${SEED.teaching}/threads/`));
  await panel
    .getByRole('status')
    .filter({ hasText: 'Reopen it to respond.' })
    .getByRole('button', { name: 'Reopen' })
    .click();
  const composer = panel.getByRole('textbox', { name: 'Thread Response' });
  await expect(composer).toBeVisible();

  // Remove me acts at once: they still read it, and no longer respond.
  await panel.getByRole('button', { name: 'Shared with you' }).click();
  const shared = page.getByRole('dialog', { name: 'Shared with' });
  await expect(shared.getByText('Started this Thread')).toBeVisible();
  await shared.getByRole('button', { name: 'Remove me' }).click();
  await expect(shared).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Shared with you' })).toHaveCount(0);
  await expect(composer).toHaveCount(0);
  await expect(panel.getByText('The one in room 3.')).toBeVisible();
  await page.goto('/shared');
  await expect(page.getByRole('button', { name: 'Status: Resolved' })).toBeVisible();
  await expect(row).toHaveCount(0);
});

test('being added to the Channel keeps an open New Thread dialog, with its text and files', async ({
  page,
  browser,
}) => {
  // Laura creates a Channel of her own, so nobody joins a seeded one.
  const laura = await signedInAs(browser, 'laura.gomez@example.com');
  await laura.getByRole('button', { name: 'Create channel' }).click();
  const create = laura.getByRole('dialog', { name: 'Create a Channel' });
  await create.getByLabel('Name').fill(`Lost ${test.info().project.name} ${Date.now()}`);
  await create.getByRole('button', { name: 'Create channel' }).click();
  await expect(laura).toHaveURL(/\/channels\/[0-9a-f-]{36}$/);

  await signIn(page, 'pablo.serra@example.com');
  await page.goto(laura.url());
  await page.getByRole('button', { name: 'New Thread' }).click();
  const dialog = page.getByRole('dialog', { name: 'New Thread' });
  await dialog.getByLabel('Title').fill('Lost keys');
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'keys.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('key,room\nA,3\n'),
  });
  await expect(dialog.getByText('keys.csv')).toBeVisible();

  await laura.getByRole('link', { name: 'Members' }).click();
  await laura.getByRole('button', { name: 'Add members' }).click();
  await laura.getByRole('button', { name: 'Add Pablo Serra' }).click();

  // Join goes once Pablo's page hears of it. The page behind a dialog is hidden from roles.
  await expect(page.getByText('Join', { exact: true })).toHaveCount(0);
  await expect(dialog.getByLabel('Title')).toHaveValue('Lost keys');
  await expect(dialog.getByText('keys.csv')).toBeVisible();
});

test('a failed Load more keeps the Shared Threads already listed, and can be tried again', async ({
  page,
}) => {
  const title = `Projector ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'pablo.serra@example.com');
  await startThread(page, title, { channelId: SEED.teaching });

  // No live updates here: a refetch set off by another test would cancel the failing load.
  await page.route('**/api/live', (route) => route.abort());
  // The first page says there is another, without starting 50 Threads. The next one fails.
  let failing = true;
  await page.route('**/api/shared-threads?*', async (route) => {
    const after = new URL(route.request().url()).searchParams.has('after');
    if (after && failing) return route.abort();
    const response = await route.fetch();
    const body = await response.json();
    return route.fulfill({
      response,
      json: { ...body, nextCursor: after ? null : body.threads.at(-1).id },
    });
  });
  await page.goto('/shared');
  const main = page.getByRole('main');
  const row = main.getByRole('heading', { name: title });
  await expect(row).toBeVisible();
  const more = main.getByRole('button', { name: 'Load more' });
  await more.click();
  await expect(main.getByRole('alert')).toBeVisible({ timeout: 15_000 });
  await expect(row).toBeVisible();

  failing = false;
  await more.click();
  await expect(more).toHaveCount(0);
  await expect(main.getByRole('alert')).toHaveCount(0);
  await expect(row).toBeVisible();
});
