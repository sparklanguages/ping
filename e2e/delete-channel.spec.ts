// Deleting a Channel (product.md › Deleting a Channel): only company Admins, after typing its
// name, and whoever has it open is sent away. Each test deletes a Channel of its own.
import { expect, test } from '@playwright/test';
import {
  createChannel,
  openSettings,
  signedInAs,
  signIn,
  startThread,
  useOwnClientIp,
} from './support';

useOwnClientIp();

// Marta is a company Admin, outside the Channel. Pablo is its Channel admin.
test('an Admin deletes a Channel by typing its name, and everyone with it open is sent away', async ({
  page,
  browser,
}) => {
  const name = `Old rota ${test.info().project.name} ${Date.now()}`;
  const pablo = await signedInAs(browser, 'pablo.serra@example.com');
  const channelId = await createChannel(pablo, name);
  await startThread(pablo, 'Who covers Monday?', { channelId });

  // Its Channel admin isn't a company Admin, so has no Delete.
  await pablo.goto(`/channels/${channelId}`);
  const settings = await openSettings(pablo);
  await expect(settings.getByRole('button', { name: 'Archive…' })).toBeVisible();
  await expect(settings.getByRole('button', { name: 'Delete…' })).toHaveCount(0);
  await pablo.keyboard.press('Escape');
  // Then Pablo has one of its Threads open.
  await pablo.getByRole('link', { name: /Who covers Monday\?/ }).click();
  await expect(pablo).toHaveURL(/\/threads\//);

  await signIn(page, 'marta.ruiz@example.com');
  await page.goto(`/channels/${channelId}`);
  await (await openSettings(page)).getByRole('button', { name: 'Delete…' }).click();
  const dialog = page.getByRole('dialog', { name: `Delete ${name}?` });
  await expect(dialog).toContainText('Every Thread, Thread Response and Attachment');
  await expect(dialog).toContainText('can’t be undone');

  const typed = dialog.getByRole('textbox', { name: `Type ${name} to confirm` });
  const submit = dialog.getByRole('button', { name: 'Delete Channel' });
  await submit.click();
  await expect(dialog.getByText('Type the Channel’s name to confirm.')).toBeVisible();
  await typed.fill('Something else');
  await submit.click();
  await expect(dialog.getByText('That isn’t this Channel’s name.')).toBeVisible();
  await expect(typed).toBeFocused();

  await typed.fill(name);
  await submit.click();
  for (const tab of [page, pablo]) {
    await expect(tab).toHaveURL(/\/browse$/);
    await expect(tab.getByText(`${name} was deleted`)).toHaveCount(1);
    // The toast is a dialog too, so this names the ones that must be gone.
    await expect(tab.getByRole('dialog', { name: /^(Delete |Channel settings)/ })).toHaveCount(0);
    await expect(tab.getByRole('link', { name })).toHaveCount(0);
  }

  // An old link finds nothing.
  await pablo.goto(`/channels/${channelId}`);
  await expect(pablo.getByText('Channel not found')).toBeVisible();
  await pablo.context().close();
});
