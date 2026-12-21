import { expect, type Locator, type Page, test } from '@playwright/test';
import { SEED, signedInAs, signIn, startThread, useOwnClientIp } from './support';

useOwnClientIp();

/** Sends Thread Responses through the API from the page, so a Thread can fill quickly. */
async function sendResponses(page: Page, threadId: string, texts: string[]): Promise<void> {
  await page.evaluate(
    async ({ path, texts }) => {
      for (const text of texts) {
        const res = await fetch(path, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            body: {
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
            },
          }),
        });
        if (!res.ok) throw new Error(`Sending failed: ${res.status}`);
      }
    },
    { path: `/api/channels/${SEED.frontDesk}/threads/${threadId}/responses`, texts },
  );
}

/** The Thread view's scroll container: the Thread's own article sits in it. */
function scroller(panel: Locator): Locator {
  // The scroll area around the Thread, whatever wraps the article inside it.
  return panel
    .getByRole('article')
    .first()
    .locator('xpath=ancestor::div[contains(@class, "overflow-auto")][1]');
}

function scrollTop(panel: Locator): Promise<number> {
  return scroller(panel).evaluate((element) => element.scrollTop);
}

test('a Thread opens at what’s new, tinted until Acknowledged', async ({
  page,
  browser,
}, testInfo) => {
  const title = `What's new ${testInfo.project.name} ${Date.now()}`;
  await signIn(page, 'jordi.puig@example.com');
  await startThread(page, title);
  const threadId = page.url().split('/threads/')[1]?.split('?')[0] ?? '';
  const older = Array.from({ length: 14 }, (_, i) => `Older note ${i + 1}`);
  await sendResponses(page, threadId, older);

  // Laura is in Front desk, so the new Thread Pings her.
  const laura = await signedInAs(browser, 'laura.gomez@example.com');
  const threadUrl = `/channels/${SEED.frontDesk}/threads/${threadId}`;
  await laura.goto(threadUrl);
  const panel = laura.getByRole('region', { name: title });
  const list = panel.getByRole('region', { name: 'Thread Responses' });
  const divider = list.getByText(/^\d+ new$/);
  const tinted = panel.locator('[data-new]');

  // The Thread itself is new to her: it's tinted, with every Thread Response, and the
  // view stays at the top.
  await expect(divider).toHaveText('14 new');
  await expect(panel.getByRole('article').first()).toHaveAttribute('data-new', '');
  await expect(tinted).toHaveCount(15);
  expect(await scrollTop(panel)).toBe(0);

  // Acknowledging clears the tint and the divider.
  await panel.getByRole('button', { name: 'Mark read' }).click();
  await expect(tinted).toHaveCount(0);
  await expect(divider).toBeHidden();

  // Thread Responses arriving live, while she's at the top, are tinted and counted, and
  // the view doesn't jump to them.
  await sendResponses(page, threadId, ['New note 1', 'New note 2', 'New note 3']);
  await expect(divider).toHaveText('3 new');
  await expect(tinted).toHaveCount(3);
  expect(await scrollTop(panel)).toBe(0);

  // Reopened, the Thread opens at the divider, still tinted.
  await laura.reload();
  await expect(divider).toHaveText('3 new');
  await expect(divider).toBeInViewport();
  await expect(tinted).toHaveCount(3);
  expect(await scrollTop(panel)).toBeGreaterThan(0);

  // At the bottom, the view follows a Thread Response arriving live.
  await scroller(panel).evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  await sendResponses(page, threadId, ['New note 4']);
  await expect(divider).toHaveText('4 new');
  await expect(list.getByText('New note 4')).toBeInViewport();

  // A Thread Response link scrolls to its own target, not the divider.
  const firstId = await list
    .getByRole('listitem')
    .first()
    .evaluate((li) => li.id.replace('thread-response-', ''));
  await laura.goto(`${threadUrl}?response=${firstId}`);
  await expect(list.getByText('Older note 1', { exact: true })).toBeInViewport();
  await expect(divider).not.toBeInViewport();

  // Acknowledged, the tint stays gone after a reopen.
  await panel.getByRole('button', { name: 'Mark read' }).click();
  await expect(tinted).toHaveCount(0);
  await laura.goto(threadUrl);
  await expect(list.getByText('New note 4')).toBeVisible();
  await expect(tinted).toHaveCount(0);
  await expect(divider).toBeHidden();
  expect(await scrollTop(panel)).toBe(0);

  await laura.context().close();
});
