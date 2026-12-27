import { expect, test } from '@playwright/test';
import { sendThreadResponse, signedInAs, signIn, startThread, useOwnClientIp } from './support';

useOwnClientIp();

test('a Thread Response is Saved from its Thread, opens in place from Saved, and leaves when removed or deleted', async ({
  page,
  browser,
}, testInfo) => {
  const run = `${testInfo.project.name} ${Date.now()}`;
  const title = `Keys ${run}`;
  const text = `The spare key is in room 2 ${run}`;
  const doomed = `Ask Marta for it ${run}`;

  const jordi = await signedInAs(browser, 'jordi.puig@example.com');
  const jordiPanel = await startThread(jordi, title);
  await sendThreadResponse(jordi, jordiPanel, text);
  await sendThreadResponse(jordi, jordiPanel, doomed);

  // Saving one Acknowledges the Thread's Ping, and leaves the Thread itself out of Saved.
  await signIn(page, 'laura.gomez@example.com');
  await page.goto(jordi.url());
  const panel = page.getByRole('region', { name: title });
  const responses = panel.getByRole('region', { name: 'Thread Responses' });
  const item = (words: string) => responses.getByRole('listitem').filter({ hasText: words });
  await expect(panel.locator('[data-new]').first()).toBeVisible();
  for (const words of [text, doomed]) {
    const save = item(words).getByRole('button', { name: 'Save Thread Response' });
    await expect(save).toHaveAttribute('aria-pressed', 'false');
    await save.click();
    await expect(save).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(panel.locator('[data-new]')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: `Save ${title}` })).toHaveText('Save');

  // Saved shows its own text and author, with the Thread's title, newest saved first.
  await page.goto('/saved');
  const main = page.getByRole('main');
  const row = (words: string) => main.getByRole('listitem').filter({ hasText: words });
  await expect(main.getByRole('listitem').first()).toContainText(doomed);
  await expect(row(text)).toContainText('Jordi Puig');
  await expect(row(text)).toContainText(title);
  await expect(row(text)).toContainText('Front desk');

  // The author deletes one: it goes from Laura's list by itself.
  await jordiPanel
    .getByRole('listitem')
    .filter({ hasText: doomed })
    .getByRole('button', { name: 'Thread Response actions' })
    .click();
  await jordi.getByRole('menuitem', { name: 'Delete…' }).click();
  await jordi.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(row(doomed)).toHaveCount(0);

  // The whole card opens the Thread at that Thread Response.
  await row(text).click({ position: { x: 6, y: 6 } });
  await expect(page).toHaveURL(/\?response=[0-9a-f-]{36}$/);
  const id = new URL(page.url()).searchParams.get('response');
  const target = page.locator(`#thread-response-${id}`);
  await expect(target).toContainText(text);
  await expect(target).toHaveClass(/ring-1/);

  await page.goBack();
  await row(text).getByRole('button', { name: 'Save Thread Response' }).click();
  await expect(row(text)).toHaveCount(0);
});
