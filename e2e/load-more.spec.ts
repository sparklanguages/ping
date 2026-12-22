import { type Browser, expect, type Page, test } from '@playwright/test';
import { SEED, signedInAs, signIn, startThread, useOwnClientIp } from './support';

useOwnClientIp();

/** Each paged view, and how `page`'s Staff member comes to have the Thread in it. */
const VIEWS: {
  name: string;
  path: string;
  api: RegExp;
  list(page: Page, browser: Browser, title: string): Promise<void>;
}[] = [
  {
    name: 'Pings',
    path: '/pings',
    api: /\/api\/pings(\?|$)/,
    // Laura is in Teaching, so Jordi's new Thread Pings her.
    list: async (page, browser, title) => {
      const jordi = await signedInAs(browser, 'jordi.puig@example.com');
      await startThread(jordi, title, { channelId: SEED.teaching });
      await signIn(page, 'laura.gomez@example.com');
    },
  },
  {
    name: 'Saved',
    path: '/saved',
    api: /\/api\/saved(\?|$)/,
    list: async (page, _browser, title) => {
      await signIn(page, 'pablo.serra@example.com');
      const panel = await startThread(page, title);
      const save = panel.getByRole('button', { name: `Save ${title}` });
      await save.click();
      await expect(save).toHaveText('Saved');
    },
  },
  {
    name: 'Shared Threads',
    path: '/shared',
    api: /\/api\/shared-threads(\?|$)/,
    // Pablo isn't in Teaching, so a Thread he starts there is shared with him.
    list: async (page, _browser, title) => {
      await signIn(page, 'pablo.serra@example.com');
      await startThread(page, title, { channelId: SEED.teaching });
    },
  },
];

for (const { name, path, api, list } of VIEWS) {
  test(`a failed Load more in ${name} keeps the Threads already listed, and can be tried again`, async ({
    page,
    browser,
  }) => {
    const title = `Projector for ${name} ${test.info().project.name} ${Date.now()}`;
    await list(page, browser, title);

    // No live updates here: a refetch set off by another test would cancel the failing load.
    await page.route('**/api/live', (route) => route.abort());
    // The first page says there is another, without starting 50 Threads. The next one fails.
    let failing = true;
    await page.route(api, async (route) => {
      const after = new URL(route.request().url()).searchParams.has('after');
      if (after && failing) return route.abort();
      const response = await route.fetch();
      const body = await response.json();
      return route.fulfill({
        response,
        json: { ...body, nextCursor: after ? null : body.threads.at(-1).id },
      });
    });
    await page.goto(path);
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
}
