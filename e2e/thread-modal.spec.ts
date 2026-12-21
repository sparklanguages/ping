import { expect, test } from '@playwright/test';
import { SEED, sendThreadResponse, signIn, startThread, useOwnClientIp } from './support';

useOwnClientIp();

test('the Thread view expands into a modal and collapses back to the side panel', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'A phone has no Expand: the Thread fills it.');
  const run = `${testInfo.project.name} ${Date.now()}`;
  const other = `Laundry rota ${run}`;
  const title = `Boiler service ${run}`;
  await signIn(page, 'jordi.puig@example.com');
  // A second Thread first, to open from a link once the mode is kept.
  await startThread(page, other);
  const otherUrl = page.url();
  const panel = await startThread(page, title);
  const threadUrl = page.url();
  // The header names the Channel, as plain text.
  await expect(panel.locator('header').getByText('# Front desk')).toBeVisible();
  await sendThreadResponse(page, panel, 'Booked for Tuesday');

  // Expand: a modal over the whole app, named for the Thread, with focus inside it.
  await panel.getByRole('button', { name: 'Expand Thread' }).click();
  const modal = page.getByRole('dialog', { name: title });
  await expect(modal).toBeVisible();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(threadUrl);
  const collapse = modal.getByRole('button', { name: 'Collapse Thread' });
  await expect(collapse).toBeFocused();
  await expect(modal.locator('header').getByText('# Front desk')).toBeVisible();
  // More presses than the modal has controls, so focus would leave it if it could.
  for (let i = 0; i < 12; i++) await page.keyboard.press('Shift+Tab');
  await expect(modal.locator(':focus')).toHaveCount(1);

  // Esc goes first to the ⋯ menu, then to the Mention picker, and only then to the modal.
  await modal.getByRole('button', { name: 'Thread actions' }).click();
  const menu = page.getByRole('menu', { name: 'Thread actions' });
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(modal).toBeVisible();
  await modal.getByRole('textbox', { name: 'Thread Response' }).click();
  await page.keyboard.type('@Lau');
  const picker = page.getByRole('listbox');
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(modal).toBeVisible();
  // A dialog opened from the modal stacks above it, with its own backdrop. A click on that
  // backdrop, or Esc, closes only the dialog.
  const resolve = page.getByRole('dialog', { name: 'Resolve this Thread?' });
  await modal.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(resolve).toBeVisible();
  await page.mouse.click(10, 10);
  await expect(resolve).toBeHidden();
  await expect(modal).toBeVisible();
  await modal.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(resolve.getByRole('textbox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(resolve).toBeHidden();
  await expect(modal).toBeVisible();
  await modal.getByRole('textbox', { name: 'Thread Response' }).click();
  await page.keyboard.type(' still here');

  // Esc collapses to the side panel, without closing the Thread, and focus returns to Expand.
  // The composer keeps what was typed just before, though its draft save is debounced.
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(panel).toBeVisible();
  await expect(page).toHaveURL(threadUrl);
  await expect(panel.getByRole('button', { name: 'Expand Thread' })).toBeFocused();
  await expect(panel.getByRole('textbox', { name: 'Thread Response' })).toContainText('still here');

  // So does a click on the backdrop.
  await panel.getByRole('button', { name: 'Expand Thread' }).click();
  await expect(modal).toBeVisible();
  await page.mouse.click(10, 10);
  await expect(modal).toBeHidden();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Expand Thread' })).toBeFocused();

  // Kept in this browser: a reload, and another Thread opened from a link, open expanded.
  await panel.getByRole('button', { name: 'Expand Thread' }).click();
  await expect(modal).toBeVisible();
  await page.reload();
  await expect(modal).toBeVisible();
  await expect(collapse).toBeFocused();
  await page.goto(otherUrl);
  const otherModal = page.getByRole('dialog', { name: other });
  await expect(otherModal).toBeVisible();
  await expect(otherModal.getByRole('button', { name: 'Collapse Thread' })).toBeFocused();

  // Search opens over it; Esc closes only the search, and focus goes back into the modal.
  await page.keyboard.press('ControlOrMeta+k');
  const search = page.getByRole('combobox', { name: 'Search Channels and Threads' });
  await expect(search).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(search).toBeHidden();
  await expect(otherModal).toBeVisible();
  await expect(otherModal.locator(':focus')).toHaveCount(1);

  // A search result opens expanded, with focus in the new modal.
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type(title);
  await page
    .getByRole('option')
    .filter({ hasText: title })
    .filter({ hasNotText: 'All results' })
    .click();
  await expect(modal).toBeVisible();
  await expect(collapse).toBeFocused();
  await page.goto(otherUrl);
  await expect(otherModal).toBeVisible();

  // A toast shows above it, and a click on the toast isn't a click on the backdrop.
  await otherModal.getByRole('button', { name: 'Thread actions' }).click();
  await page.getByRole('menuitem', { name: 'Copy link' }).click();
  const toast = page.getByText(/^(Link copied|Couldn’t copy link)$/);
  await expect(toast).toBeVisible();
  await toast.click();
  await expect(otherModal).toBeVisible();

  // A Thread Response link opens at its Thread Response, marked, in the modal.
  await page.goto(threadUrl);
  const response = modal
    .getByRole('region', { name: 'Thread Responses' })
    .locator('[id^="thread-response-"]')
    .filter({ hasText: 'Booked for Tuesday' });
  const responseId = (await response.getAttribute('id'))?.replace('thread-response-', '');
  await page.goto(`${threadUrl}?response=${responseId}`);
  await expect(modal).toBeVisible();
  await expect(modal.locator(`#thread-response-${responseId}`)).toHaveClass(/ring-1/);

  // The X closes the Thread.
  await modal.getByRole('link', { name: 'Close Thread' }).click();
  await expect(page).toHaveURL(new RegExp(`/channels/${SEED.frontDesk}$`));
  await expect(modal).toHaveCount(0);
});

test('switching mode keeps the composer’s Attachments and where the Thread is scrolled', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'A phone has no Expand.');
  // Short, so a few Thread Responses scroll.
  await page.setViewportSize({ width: 1280, height: 600 });
  const title = `Rota swap ${Date.now()}`;
  await signIn(page, 'jordi.puig@example.com');
  const panel = await startThread(page, title);
  for (let i = 1; i <= 6; i++) await sendThreadResponse(page, panel, `Update ${i}`);

  // An Attachment added but not sent, and the view scrolled to an earlier Thread Response.
  await panel.locator('input[type=file]').setInputFiles({
    name: 'rota.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('name,room\nMarta,2\n'),
  });
  const picked = (frame: typeof panel) => frame.getByRole('list', { name: 'Attachments' });
  await expect(picked(panel).getByText('rota.csv')).toBeVisible();
  await expect(picked(panel).getByRole('progressbar')).toHaveCount(0);
  const earlier = (frame: typeof panel) =>
    frame.locator('[id^="thread-response-"]').filter({ hasText: 'Update 2' });
  await earlier(panel).evaluate((element) => element.scrollIntoView({ block: 'start' }));
  await expect(earlier(panel)).toBeInViewport();
  await expect(
    panel.locator('[id^="thread-response-"]').filter({ hasText: 'Update 6' }),
  ).not.toBeInViewport();

  await panel.getByRole('button', { name: 'Expand Thread' }).click();
  const modal = page.getByRole('dialog', { name: title });
  await expect(picked(modal).getByText('rota.csv')).toBeVisible();
  await expect(earlier(modal)).toBeInViewport();

  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await expect(picked(panel).getByText('rota.csv')).toBeVisible();
  await expect(earlier(panel)).toBeInViewport();
});

test('in the side panel, Tab from outside reaches the Thread header', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'The panel fills a phone; nothing sits beside it.');
  // Short, so the Thread scrolls: Chromium lets Tab focus a scroll area.
  await page.setViewportSize({ width: 1280, height: 600 });
  await signIn(page, 'jordi.puig@example.com');
  const panel = await startThread(page, `Keys left at reception ${Date.now()}`);
  for (let i = 1; i <= 4; i++) await sendThreadResponse(page, panel, `Spare set ${i}`);
  // Tab out of the panel's end, then come back from the resize handle on its left edge.
  await panel.getByRole('button', { name: 'Send' }).focus();
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: 'Send' })).not.toBeFocused();
  await page.getByRole('separator', { name: 'Resize panel' }).focus();
  const expand = panel.getByRole('button', { name: 'Expand Thread' });
  for (let i = 0; i < 8; i++) {
    if (await expand.evaluate((element) => element.matches(':focus'))) break;
    await page.keyboard.press('Tab');
  }
  await expect(expand).toBeFocused();
});

test('the Thread header shows a Private channel’s lock', async ({ page }, testInfo) => {
  const run = `${testInfo.project.name} ${Date.now()}`;
  const name = `Budgets ${run}`;
  const title = `Next year ${run}`;
  // A Private channel of its own, so Owners stays empty for channel.spec.ts.
  await signIn(page, 'pablo.serra@example.com');
  await page.getByRole('button', { name: 'Create channel' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create a Channel' });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByRole('radio', { name: /^Private/ }).check();
  await dialog.getByRole('button', { name: 'Create channel' }).click();
  await expect(page).toHaveURL(/\/channels\/[0-9a-f-]{36}$/);
  const channelId = new URL(page.url()).pathname.split('/').at(-1);
  const header = (await startThread(page, title, { channelId })).locator('header');
  // The Channel's name is on laptop only: a phone's header has the way back instead.
  if (testInfo.project.name === 'laptop') {
    await expect(header.getByText(`# ${name}, Private`)).toBeVisible();
    await expect(header.locator('svg.lucide-lock')).toBeVisible();
  } else {
    await expect(header.getByRole('link', { name: 'Back to Channel' })).toBeVisible();
  }
});

test('a phone has no Expand, and opens the full-screen Thread even when Expand is kept', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'Phone only.');
  await page.addInitScript(() => localStorage.setItem('ping-thread-view-mode', 'modal'));
  await signIn(page, 'jordi.puig@example.com');
  const title = `Fridge left open ${Date.now()}`;
  const panel = await startThread(page, title);
  await expect(panel).toBeVisible();
  await expect(page.getByRole('dialog', { name: title })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Expand Thread' })).toHaveCount(0);
});
