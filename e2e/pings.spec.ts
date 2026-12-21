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
