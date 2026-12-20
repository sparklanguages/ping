import { expect, test } from '@playwright/test';
import { SEED, signIn, useOwnClientIp } from './support';

useOwnClientIp();

// From "Resolved Thread improvements" (#113) and "Require a reason when resolving a
// Thread" (#119).
test('a member resolves a Thread with a reason, responds without reopening it, and reopens it', async ({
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
  const note = panel.getByText('This Thread is Resolved. Your Thread Response won’t reopen it.');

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

  // A Thread Response leaves it Resolved.
  await panel.getByRole('textbox', { name: 'Thread Response' }).click();
  await page.keyboard.type('Fixed the cable.');
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(responses.getByText('Fixed the cable.')).toBeVisible();
  await expect(strip).toBeVisible();

  // Reopen: no dialog. The strip and the note go, Resolve returns, the reopen is posted,
  // and the row is listed again.
  await panel.getByRole('button', { name: 'Reopen' }).click();
  await expect(responses.getByText('Reopened by Jordi Puig')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Resolve' })).toBeVisible();
  await expect(strip).toHaveCount(0);
  await expect(note).toHaveCount(0);
  await expect(row.getByRole('heading', { name: title })).toBeVisible();
});
