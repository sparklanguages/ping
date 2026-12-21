import { expect, test } from '@playwright/test';
import { SEED, signedInAs, signIn, startThread, useOwnClientIp } from './support';

useOwnClientIp();

test('a Pings row shows what’s new without the author, preview or reactions', async ({
  page,
  browser,
}, testInfo) => {
  const title = `Pings row ${testInfo.project.name} ${Date.now()}`;
  await signIn(page, 'jordi.puig@example.com');
  await startThread(page, title, {
    description: 'The coach leaves at nine',
    channelId: SEED.teaching,
  });

  // Laura is in Teaching, so the new Thread Pings her.
  const laura = await signedInAs(browser, 'laura.gomez@example.com');
  const rowIn = (list: 'pings' | 'feed') =>
    (list === 'feed' ? laura.getByRole('region', { name: 'Threads' }) : laura.getByRole('main'))
      .getByRole('listitem')
      .filter({ has: laura.getByRole('heading', { name: title }) });

  await laura.goto('/pings');
  const row = rowIn('pings');
  // The heading is the title alone: no Thread number.
  await expect(row.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(row.getByText('1 new')).toBeVisible();
  await expect(row.getByText('Teaching')).toBeVisible();
  await expect(row.getByText('0 Thread Responses')).toBeVisible();
  await expect(row.getByText('Jordi Puig')).toBeHidden();
  await expect(row.getByText('The coach leaves at nine')).toBeHidden();
  // Mark read is its only action.
  await expect(row.getByRole('button')).toHaveCount(1);
  await expect(row.getByRole('button', { name: `Mark ${title} read` })).toBeVisible();

  // The Channel's feed keeps the full row.
  await laura.goto(`/channels/${SEED.teaching}`);
  await expect(rowIn('feed').getByText('Jordi Puig')).toBeVisible();
  await expect(rowIn('feed').getByText('The coach leaves at nine')).toBeVisible();

  // The whole card opens the Thread, not only its title.
  await laura.goto('/pings');
  await row.click({ position: { x: 6, y: 6 } });
  await expect(laura.getByRole('region', { name: title })).toBeVisible();
});

test('a second click on Mark read, while the first is still saving, stays in the Pings view', async ({
  page,
  browser,
}, testInfo) => {
  const title = `Mark read twice ${testInfo.project.name} ${Date.now()}`;
  await signIn(page, 'jordi.puig@example.com');
  await startThread(page, title, { channelId: SEED.teaching });

  const laura = await signedInAs(browser, 'laura.gomez@example.com');
  let save = () => {};
  const saving = new Promise<void>((resolve) => {
    save = resolve;
  });
  await laura.route('**/threads/*/ping', async (route) => {
    await saving;
    await route.continue();
  });
  await laura.goto('/pings');
  const markRead = laura.getByRole('button', { name: `Mark ${title} read` });
  await markRead.click();
  await expect(markRead).toBeDisabled();
  // Forced, because Playwright won't click a disabled button and a person will.
  await markRead.click({ force: true });
  save();
  await expect(markRead).toBeHidden();
  await expect(laura).toHaveURL(/\/pings$/);
});

test('a Pings row from a server without the Ping’s time shows the Latest activity', async ({
  page,
  browser,
}, testInfo) => {
  const title = `Older server ${testInfo.project.name} ${Date.now()}`;
  await signIn(page, 'jordi.puig@example.com');
  await startThread(page, title, { channelId: SEED.teaching });

  const laura = await signedInAs(browser, 'laura.gomez@example.com');
  // The release before pingLastAt, which answers an open tab after a rollback.
  await laura.route(/\/api\/pings(\?|$)/, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { threads: { pingLastAt?: string }[] };
    for (const thread of body.threads) delete thread.pingLastAt;
    await route.fulfill({ response, json: body });
  });
  await laura.goto('/pings');
  const row = laura.getByRole('listitem').filter({ hasText: title });
  await expect(row.getByRole('time')).toHaveText(/^\d{2}:\d{2}$/);
  // A live update can refetch the list as the test ends.
  await laura.unrouteAll({ behavior: 'ignoreErrors' });
});
