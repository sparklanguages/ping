import { expect, type Locator, type Page, test } from '@playwright/test';
import { SEED, signedInAs, signIn, useOwnClientIp } from './support';

useOwnClientIp();

/**
 * Opens the Channel settings dialog from the bar's Settings button. It's icon-only on a
 * phone. Exact, because the Channel name's button is "<name>, Channel settings".
 */
async function openSettings(page: Page): Promise<Locator> {
  await page
    .getByRole('region', { name: 'Channel' })
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  return page.getByRole('dialog', { name: 'Channel settings' });
}

/** The Channel name in the bar: still the page's heading, and a button inside it. */
function nameButton(page: Page, name: string): Locator {
  return page
    .getByRole('region', { name: 'Channel' })
    .getByRole('heading', { level: 1, name })
    .getByRole('button', { name: `${name}, Channel settings` });
}

/** The tick box Admins get, in Create channel and the Channel settings. */
function sparkBox(dialog: Locator): Locator {
  return dialog.getByRole('checkbox', { name: 'Spark channel' });
}

/** A read-only dialog: the settings as text, nothing to edit, and Close. */
async function expectReadOnly(dialog: Locator, description: string): Promise<void> {
  await expect(dialog.getByText(description)).toBeVisible();
  await expect(dialog.getByRole('textbox')).toHaveCount(0);
  await expect(dialog.getByRole('radio')).toHaveCount(0);
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Make Private…' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeVisible();
}

// "Owners" is Private. Jordi is its Channel admin and Laura a member.
test('a member who is not a Channel admin reads the settings, and can Leave', async ({ page }) => {
  await signIn(page, 'laura.gomez@example.com');
  await page.goto(`/channels/${SEED.owners}`);
  const bar = page.getByRole('region', { name: 'Channel' });
  await expect(bar.getByRole('heading', { name: 'Owners' })).toBeVisible();
  // The description, Archive and Leave are in the dialog, not the bar.
  await expect(bar.getByText('Contracts and budgets. Owners only.')).toHaveCount(0);
  await expect(bar.getByRole('button', { name: /Leave|Archive/ })).toHaveCount(0);

  const dialog = await openSettings(page);
  await expectReadOnly(dialog, 'Contracts and budgets. Owners only.');
  await expect(dialog.getByText('Only its Channel admins can change these.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Leave…' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Archive…' })).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);

  // The Channel name opens the same read-only dialog. It stays the page's heading.
  await nameButton(page, 'Owners').click();
  await expectReadOnly(dialog, 'Contracts and budgets. Owners only.');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
});

// "Teaching" is Public, and Pablo isn't in it.
test('a Staff member reading a Public channel they haven’t joined reads its settings', async ({
  page,
}) => {
  await signIn(page, 'pablo.serra@example.com');
  await page.goto(`/channels/${SEED.teaching}`);
  const bar = page.getByRole('region', { name: 'Channel' });
  await expect(bar.getByRole('button', { name: 'Join' })).toBeVisible();

  const dialog = await openSettings(page);
  await expectReadOnly(dialog, 'Timetables, cover and course materials.');
  await expect(dialog.getByRole('region', { name: 'Channel actions' })).toHaveCount(0);
});

// "Front desk" is seeded as a Spark channel, with Pablo a plain member. Other tests share it, so
// this one only reads it.
test('a plain member of a Spark channel reads that only Admins choose them', async ({ page }) => {
  await signIn(page, 'pablo.serra@example.com');
  await page.goto(`/channels/${SEED.frontDesk}`);

  const dialog = await openSettings(page);
  await expectReadOnly(dialog, 'Reception, visitors and the day’s arrivals.');
  await expect(dialog.getByText('Chosen by Spark’s Admins for all staff.')).toBeVisible();
  await expect(sparkBox(dialog)).toHaveCount(0);
  await expect(
    dialog.getByText(
      'Only its Channel admins can change these, and only Admins choose Spark channels.',
    ),
  ).toBeVisible();
});

test('a Channel admin edits the settings, and archives (leaving the sidebar), unarchives and tries to leave from them', async ({
  page,
}) => {
  const name = `Rota ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'pablo.serra@example.com');
  await page.getByRole('button', { name: 'Create channel' }).click();
  const create = page.getByRole('dialog', { name: 'Create a Channel' });
  await create.getByLabel('Name').fill(name);
  await create.getByRole('button', { name: 'Create channel' }).click();

  const bar = page.getByRole('region', { name: 'Channel' });
  await expect(bar.getByRole('heading', { name })).toBeVisible();
  // On a phone the sidebar is Home, not beside the Channel, so only a laptop checks it.
  const withSidebar = test.info().project.name === 'laptop';
  const sidebarLink = page
    .getByRole('navigation', { name: 'Channels' })
    .getByRole('link', { name, exact: true });
  if (withSidebar) await expect(sidebarLink).toBeVisible();
  // The Thread list controls share the tabs' row, on the Threads tab only.
  await expect(bar.getByRole('button', { name: /^Status:/ })).toBeVisible();
  await bar.getByRole('link', { name: 'Members' }).click();
  await expect(bar.getByRole('button', { name: /^Status:/ })).toHaveCount(0);

  // Edit and save the description: it shows in the dialog, not the bar.
  let dialog = await openSettings(page);
  await dialog.getByLabel('Description').fill('Who covers which shift.');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(bar.getByText('Who covers which shift.')).toHaveCount(0);
  // The Channel name opens the same dialog from the keyboard, with Enter or Space.
  const nameInBar = nameButton(page, name);
  await nameInBar.focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByLabel('Description')).toHaveValue('Who covers which shift.');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await nameInBar.focus();
  await page.keyboard.press('Space');
  await expect(dialog.getByLabel('Description')).toHaveValue('Who covers which shift.');

  // The only member can't leave: the server says why.
  await dialog.getByRole('button', { name: 'Leave…' }).click();
  const leave = page.getByRole('dialog', { name: `Leave ${name}?` });
  await leave.getByRole('button', { name: 'Leave' }).click();
  await expect(leave.getByRole('alert')).toHaveText(/^You’re the only member of this Channel\./);
  await leave.getByRole('button', { name: 'Cancel' }).click();

  // Cancel returns to the settings; Archive closes them once it's done.
  dialog = page.getByRole('dialog', { name: 'Channel settings' });
  await dialog.getByRole('button', { name: 'Archive…' }).click();
  await page
    .getByRole('dialog', { name: `Archive ${name}?` })
    .getByRole('button', { name: 'Archive' })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(bar.getByText(/^Archived: you can read it/)).toBeVisible();
  // An Archived channel leaves the sidebar, without a reload.
  if (withSidebar) await expect(sidebarLink).toHaveCount(0);

  // An Archived channel's settings are read-only, even for its Channel admin.
  dialog = await openSettings(page);
  await expectReadOnly(dialog, 'Who covers which shift.');
  await dialog.getByRole('button', { name: 'Unarchive' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(bar.getByText(/^Archived: you can read it/)).toHaveCount(0);
  if (withSidebar) await expect(sidebarLink).toBeVisible();
});

// Marta is a company Admin and never joins the Channel, so it's the only setting she changes.
test('an Admin makes a Channel they aren’t in a Spark channel', async ({ page, browser }) => {
  const name = `Class ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'pablo.serra@example.com');
  await page.getByRole('button', { name: 'Create channel' }).click();
  const create = page.getByRole('dialog', { name: 'Create a Channel' });
  await create.getByLabel('Name').fill(name);
  await expect(create.getByRole('radio', { name: /^Public/ })).toBeChecked();
  await expect(sparkBox(create)).toHaveCount(0);
  await create.getByRole('button', { name: 'Create channel' }).click();
  await expect(
    page.getByRole('region', { name: 'Channel' }).getByRole('heading', { name }),
  ).toBeVisible();

  const marta = await signedInAs(browser, 'marta.ruiz@example.com');
  await marta.goto(page.url());
  let dialog = await openSettings(marta);
  await expect(dialog.getByRole('textbox')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Make Private…' })).toHaveCount(0);
  await expect(dialog.getByRole('radio')).toHaveCount(0);
  await expect(sparkBox(dialog)).toHaveAccessibleDescription(
    'Shown first on Browse channels, for all staff.',
  );
  // On, then off again, which saves too, then back on.
  for (const ticked of [true, false, true]) {
    await sparkBox(dialog).setChecked(ticked);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    dialog = await openSettings(marta);
    await expect(sparkBox(dialog)).toBeChecked({ checked: ticked });
  }
  await marta.goto('/browse');
  await expect(
    marta.getByRole('list', { name: 'Spark channels' }).getByRole('link', { name }),
  ).toBeVisible();

  // Its Channel admin reads it, changes the other settings, and it stays a Spark channel.
  await page.reload();
  dialog = await openSettings(page);
  await expect(dialog.getByText('Chosen by Spark’s Admins for all staff.')).toBeVisible();
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  const renamed = `${name} renamed`;
  await dialog.getByLabel('Name').fill(renamed);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  dialog = await openSettings(page);
  await expect(dialog.getByText('Chosen by Spark’s Admins for all staff.')).toBeVisible();
  await marta.context().close();
});

test('an Admin creates a Spark channel', async ({ page }) => {
  const name = `Notices ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'marta.ruiz@example.com');
  await page.getByRole('button', { name: 'Create channel' }).click();
  const create = page.getByRole('dialog', { name: 'Create a Channel' });
  await create.getByLabel('Name').fill(name);
  // Choosing Private drops the tick box; going back to Public starts it unticked.
  await sparkBox(create).check();
  await create.getByRole('radio', { name: /^Private/ }).check();
  await expect(sparkBox(create)).toHaveCount(0);
  await create.getByRole('radio', { name: /^Public/ }).check();
  await expect(sparkBox(create)).not.toBeChecked();
  await sparkBox(create).check();
  await create.getByRole('button', { name: 'Create channel' }).click();
  await expect(
    page.getByRole('region', { name: 'Channel' }).getByRole('heading', { name }),
  ).toBeVisible();
  await expect(sparkBox(await openSettings(page))).toBeChecked();
  await page.keyboard.press('Escape');

  // Ticked and then switched to Private, it's created as a plain Private channel.
  // On a phone the sidebar, with Create channel, is Home.
  await page.goto('/');
  await page.getByRole('button', { name: 'Create channel' }).click();
  await create.getByLabel('Name').fill(`${name} private`);
  await sparkBox(create).check();
  await create.getByRole('radio', { name: /^Private/ }).check();
  await create.getByRole('button', { name: 'Create channel' }).click();
  await expect(create).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'Channel' }).getByRole('heading', { name: `${name} private` }),
  ).toBeVisible();
});

test('settings left open while the Channel turns Private still save, without the Spark setting', async ({
  page,
  context,
}) => {
  const name = `Exams ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'marta.ruiz@example.com');
  await page.getByRole('button', { name: 'Create channel' }).click();
  const create = page.getByRole('dialog', { name: 'Create a Channel' });
  await create.getByLabel('Name').fill(name);
  await create.getByRole('button', { name: 'Create channel' }).click();
  const dialog = await openSettings(page);
  await dialog.getByLabel('Description').fill('Dates and rooms.');
  await sparkBox(dialog).check();

  // The same Channel, turned Private from another tab.
  const other = await context.newPage();
  await other.goto(page.url());
  await (await openSettings(other)).getByRole('button', { name: 'Make Private…' }).click();
  await other.getByRole('button', { name: 'Make Private', exact: true }).click();
  await expect(other.getByRole('dialog')).toHaveCount(0);

  await expect(sparkBox(dialog)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  await expect((await openSettings(page)).getByLabel('Description')).toHaveValue(
    'Dates and rooms.',
  );
});

// Marta is a company Admin, so losing the Channel admin role leaves her the Spark setting.
test('a company Admin who loses the Channel admin role while editing is told the edits weren’t saved', async ({
  page,
}) => {
  const name = `Rota ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'marta.ruiz@example.com');
  await page.getByRole('button', { name: 'Create channel' }).click();
  const create = page.getByRole('dialog', { name: 'Create a Channel' });
  await create.getByLabel('Name').fill(name);
  await create.getByRole('button', { name: 'Create channel' }).click();
  const dialog = await openSettings(page);
  await dialog.getByLabel('Description').fill('Who covers when.');

  // Pablo becomes its Channel admin, then Marta stops being one, both outside this dialog.
  const channelApi = `/api${new URL(page.url()).pathname}`;
  const candidates: { staffId: string; name: string }[] = await (
    await page.request.get(`${channelApi}/member-candidates`)
  ).json();
  const pablo = candidates.find((person) => person.name === 'Pablo Serra')?.staffId;
  const { actorStaffId: marta }: { actorStaffId: string } = await (
    await page.request.get(`${channelApi}/members`)
  ).json();
  const members = `${channelApi}/members`;
  for (const res of [
    await page.request.post(members, { data: { staffId: pablo } }),
    await page.request.patch(`${members}/${pablo}`, { data: { isChannelAdmin: true } }),
    await page.request.patch(`${members}/${marta}`, { data: { isChannelAdmin: false } }),
  ]) {
    expect(res.ok()).toBe(true);
  }

  await expect(dialog.getByRole('textbox')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText(/your changes to the other settings weren’t saved/)).toBeVisible();

  // The Spark setting is still hers to change.
  await sparkBox(dialog).check();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
});
