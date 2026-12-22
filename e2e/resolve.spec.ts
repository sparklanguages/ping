import { expect, type Locator, test } from '@playwright/test';
import {
  SEED,
  sendThreadResponse,
  signedInAs,
  signIn,
  startThread,
  useOwnClientIp,
} from './support';

useOwnClientIp();

/** The box in the composer's place on a Resolved thread, apart from the strip's own Reopen. */
const lockedNote = (panel: Locator) =>
  panel.getByRole('status').filter({ hasText: 'This Thread is ResolvedReopen it to respond.' });

// From "Resolved Thread improvements" (#113) and "Require a reason when resolving a
// Thread" (#119), and "Lock Resolved threads" (#242).
test('a member resolves a Thread with a reason, can’t respond until it’s reopened, and reopens it', async ({
  page,
}) => {
  // Laptop and phone share the database, so each run's Thread has its own title.
  const title = `Projector ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'jordi.puig@example.com');
  await page.goto(`/channels/${SEED.frontDesk}`);
  await page.getByRole('button', { name: 'New Thread' }).click();
  const dialog = page.getByRole('dialog', { name: 'New Thread' });
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByRole('button', { name: 'Start Thread' }).click();
  await expect(dialog).toBeHidden();

  const panel = page.getByRole('region', { name: title });
  const row = page
    .getByRole('region', { name: 'Threads' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: title }) });
  const strip = panel.getByText(/^Resolved by Jordi Puig · /);
  const note = lockedNote(panel);

  const responses = panel.getByRole('region', { name: 'Thread Responses' });

  // Resolve: a dialog says what that means and takes an optional reason. The header button
  // then gives way to the strip, which says who resolved it, and the reason is posted.
  await panel.getByRole('button', { name: 'Resolve' }).click();
  const confirm = page.getByRole('dialog', { name: 'Resolve this Thread?' });
  await expect(confirm.getByText(/closes it for everyone/)).toBeVisible();
  await confirm.getByLabel('Why is it resolved? (optional)').fill('Swapped the lamp.');
  await confirm.getByRole('button', { name: 'Resolve' }).click();
  await expect(confirm).toBeHidden();
  await expect(strip).toBeVisible();
  await expect(responses.getByText('Resolved by Jordi Puig: Swapped the lamp.')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Resolve' })).toHaveCount(0);
  await expect(note).toBeVisible();
  // The Channel's Thread list shows open Threads by default.
  await expect(row).toHaveCount(0);

  // The note takes the composer's place.
  const composer = panel.getByRole('textbox', { name: 'Thread Response' });
  await expect(composer).toBeHidden();
  await expect(panel.getByRole('button', { name: 'Send' })).toBeHidden();

  // Editing still works, without Attach files: that would continue the conversation.
  await responses.getByRole('button', { name: 'Thread Response actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(responses.getByRole('textbox', { name: 'Edit Thread Response' })).toBeVisible();
  await expect(responses.getByRole('button', { name: 'Attach files' })).toHaveCount(0);
  await responses.getByRole('button', { name: 'Cancel' }).click();

  // Reopen, from the note: no dialog. The strip and the note go, Resolve returns, the reopen
  // is posted, and the row is listed again.
  await lockedNote(panel).getByRole('button', { name: 'Reopen' }).click();
  await expect(responses.getByText('Reopened by Jordi Puig')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Resolve' })).toBeVisible();
  await expect(strip).toHaveCount(0);
  await expect(note).toHaveCount(0);
  await expect(row.getByRole('heading', { name: title })).toBeVisible();
  await sendThreadResponse(page, panel, 'Fixed the cable.');
});

test('what someone is writing survives the Thread being resolved and reopened', async ({
  page,
  browser,
}) => {
  const title = `Draft ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'jordi.puig@example.com');
  const panel = await startThread(page, title);
  const composer = panel.getByRole('textbox', { name: 'Thread Response' });
  await expect(composer).toBeVisible();
  const note = lockedNote(panel);

  const other = await signedInAs(browser, 'laura.gomez@example.com');
  await other.goto(page.url());
  const otherPanel = other.getByRole('region', { name: title });
  const resolve = async () => {
    await otherPanel.getByRole('button', { name: 'Resolve' }).click();
    const confirm = other.getByRole('dialog', { name: 'Resolve this Thread?' });
    await confirm.getByRole('button', { name: 'Resolve' }).click();
    // It closes once the server has resolved the Thread.
    await expect(confirm).toBeHidden();
  };

  // Resolved live, while Jordi is writing: the composer gives way, and comes back as it was.
  await composer.click();
  await page.keyboard.type('Nearly finished');
  await resolve();
  await expect(note).toBeVisible();
  await expect(composer).toBeHidden();
  // Focus moves to the note, so the rest of what Jordi types isn't taken as a shortcut.
  const noteText = note.locator('[tabindex="-1"]');
  await expect(noteText).toBeFocused();
  await page.keyboard.type(' 12/01');
  await expect(page.getByRole('dialog', { name: 'Search' })).toHaveCount(0);
  await expect(noteText).toBeFocused();
  await lockedNote(otherPanel).getByRole('button', { name: 'Reopen' }).click();
  await expect(note).toHaveCount(0);
  await expect(composer).toHaveText('Nearly finished');

  // The draft also survives a reload while the Thread is Resolved.
  await resolve();
  await expect(note).toBeVisible();
  await page.reload();
  await expect(note).toBeVisible();
  await lockedNote(panel).getByRole('button', { name: 'Reopen' }).click();
  await expect(composer).toHaveText('Nearly finished');

  // A send that loses the race: this page hasn't heard yet, so the server refuses it.
  await page.route('**/responses', async (route) => {
    if (route.request().method() === 'POST') await resolve();
    await route.continue();
  });
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(panel.getByRole('alert')).toContainText('Your Thread Response wasn’t sent');
  await expect(note).toBeVisible();
  await page.unroute('**/responses');
  await lockedNote(panel).getByRole('button', { name: 'Reopen' }).click();
  await expect(composer).toHaveText('Nearly finished');
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(
    panel.getByRole('region', { name: 'Thread Responses' }).getByText('Nearly finished'),
  ).toBeVisible();
});

test('a file that waited more than a day on a Resolved thread says to attach it again', async ({
  page,
}) => {
  await signIn(page, 'jordi.puig@example.com');
  const panel = await startThread(page, `Old file ${test.info().project.name} ${Date.now()}`);
  await panel.getByRole('textbox', { name: 'Thread Response' }).click();
  await page.keyboard.type('Here is the quote');
  const attach = async (name: string) => {
    await panel.locator('input[type=file]').setInputFiles({
      name,
      mimeType: 'text/csv',
      buffer: Buffer.from('part,price\ntap,20\n'),
    });
    await expect(picked.filter({ hasText: name })).toContainText('18 B');
  };
  const picked = panel.getByRole('list', { name: 'Attachments' }).getByRole('listitem');
  await attach('quote.csv');

  await panel.getByRole('button', { name: 'Resolve' }).click();
  const confirm = page.getByRole('dialog', { name: 'Resolve this Thread?' });
  await confirm.getByRole('button', { name: 'Resolve' }).click();
  await expect(confirm).toBeHidden();
  // The server deletes a file that waits more than a day to be sent.
  await page.clock.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
  await lockedNote(panel).getByRole('button', { name: 'Reopen' }).click();
  await expect(picked).toContainText('This file waited too long to be sent. Attach it again.');

  // It isn't sent with the rest, and a fresh one is.
  await attach('new-quote.csv');
  await panel.getByRole('button', { name: 'Send' }).click();
  const responses = panel.getByRole('region', { name: 'Thread Responses' });
  await expect(responses.getByText('Here is the quote')).toBeVisible();
  await expect(responses.getByText('new-quote.csv')).toBeVisible();
  await expect(responses.getByText('quote.csv', { exact: true })).toHaveCount(0);
});

test('resolving a Thread leaves the resolver no Ping, even while live updates are down', async ({
  page,
  browser,
}) => {
  test.skip(
    test.info().project.name === 'phone',
    'the sidebar, with its counts, is hidden on a phone',
  );
  const name = `Counts ${Date.now()}`;
  const title = 'Lamp is out';
  // A Channel of their own, so other tests' Pings don't change its count.
  await signIn(page, 'jordi.puig@example.com');
  const channelId = await page.evaluate(async (channelName) => {
    const response = await fetch('/api/channels', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: channelName, visibility: 'public' }),
    });
    return ((await response.json()) as { id: string }).id;
  }, name);

  const laura = await signedInAs(browser, 'laura.gomez@example.com');
  await laura.evaluate((id) => fetch(`/api/channels/${id}/join`, { method: 'POST' }), channelId);
  await startThread(laura, title, { channelId });

  // The stream never opens, so only the resolve itself can refresh the counts.
  await page.route('**/api/live', () => undefined);
  await page.goto(`/channels/${channelId}`);
  await page.getByRole('heading', { name: title }).click();
  const panel = page.getByRole('region', { name: title });
  const pinged = page.getByRole('link', { name: `${name}, 1 Thread with a Ping` });
  await expect(pinged).toBeVisible();

  await panel.getByRole('button', { name: 'Resolve' }).click();
  const confirm = page.getByRole('dialog', { name: 'Resolve this Thread?' });
  await confirm.getByRole('button', { name: 'Resolve' }).click();
  await expect(confirm).toBeHidden();
  await expect(panel.getByText(/^Resolved by Jordi Puig · /)).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Mark read' })).toHaveCount(0);
  await expect(pinged).toHaveCount(0);
});
