import { expect, type Page, test } from '@playwright/test';
import {
  SEED,
  sendThreadResponse,
  signedInAs,
  signIn,
  startThread,
  useOwnClientIp,
} from './support';

useOwnClientIp();

/** Types a Mention in the focused editor and picks the person. */
async function mention(page: Page, name: string): Promise<void> {
  await page.keyboard.type(`@${name}`);
  await page.getByRole('option', { name }).click();
}

// From "Start a Thread in a Public channel without joining it, and the Shared Threads
// screen" (#120). Pablo isn't in Teaching; Laura is.
test('a Staff member starts a Thread in a Channel they haven’t joined, follows it in Shared Threads, and removes themself', async ({
  page,
  browser,
}) => {
  const title = `Whiteboard ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'pablo.serra@example.com');
  const panel = await startThread(page, title, { channelId: SEED.teaching });
  await expect(panel).toBeVisible();
  // They respond without joining.
  await sendThreadResponse(page, panel, 'The one in room 3.');

  // Laura, a member, answers and resolves it.
  const laura = await signedInAs(browser, 'laura.gomez@example.com');
  await laura.goto(page.url());
  const lauraPanel = laura.getByRole('region', { name: title });
  await sendThreadResponse(laura, lauraPanel, 'I have ordered a new one.');

  // The sidebar counts the Open ones; the screen lists it with its Channel and Ping.
  await page.goto('/');
  const entry = page.getByRole('link', { name: /^Shared Threads/ });
  await expect(entry).toHaveText(/Shared Threads\d+ Open$/);
  await entry.click();
  await expect(page.getByRole('heading', { name: 'Shared Threads', level: 1 })).toBeVisible();
  const main = page.getByRole('main');
  const row = main
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: title }) });
  await expect(row.getByText('1 new')).toBeVisible();
  await expect(row.getByText('Teaching')).toBeVisible();
  await expect(row.getByText('2 Thread Responses')).toBeVisible();

  // Resolved, it leaves the list live, and shows under Resolved. The choice is remembered.
  await lauraPanel.getByRole('button', { name: 'Resolve' }).click();
  const confirm = laura.getByRole('dialog', { name: 'Resolve this Thread?' });
  await confirm.getByRole('button', { name: 'Resolve' }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole('button', { name: 'Status: Open' }).click();
  await page.getByRole('menuitemradio', { name: 'Resolved' }).click();
  await page.keyboard.press('Escape');
  await expect(row.getByText('2 new')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Status: Resolved' })).toBeVisible();

  // It opens in its Channel. Anyone it's shared with may reopen it.
  await row.getByRole('link', { name: title }).click();
  await expect(page).toHaveURL(new RegExp(`/channels/${SEED.teaching}/threads/`));
  await panel
    .getByRole('status')
    .filter({ hasText: 'Reopen it to respond.' })
    .getByRole('button', { name: 'Reopen' })
    .click();
  const composer = panel.getByRole('textbox', { name: 'Thread Response' });
  await expect(composer).toBeVisible();

  // Remove me acts at once: they still read it, and no longer respond.
  await panel.getByRole('button', { name: 'Shared with 1: You' }).click();
  const shared = page.getByRole('dialog', { name: 'Shared with' });
  await expect(shared.getByText('Started this Thread')).toBeVisible();
  await shared.getByRole('button', { name: 'Remove me' }).click();
  await expect(shared).toHaveCount(0);
  await expect(panel.getByRole('button', { name: /^Shared with/ })).toHaveCount(0);
  await expect(composer).toHaveCount(0);
  await expect(panel.getByText('The one in room 3.')).toBeVisible();
  await page.goto('/shared');
  await expect(page.getByRole('button', { name: 'Status: Resolved' })).toBeVisible();
  await expect(row).toHaveCount(0);
});

// From "Share a Thread, add yourself, and unshare" (#133). In Teaching: Laura and Jordi.
test('a Mention of someone outside the Channel asks whether to add them, and Cancel posts nothing', async ({
  page,
  browser,
}) => {
  const title = `Projector ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'laura.gomez@example.com');
  await page.goto(`/channels/${SEED.teaching}`);
  await page.getByRole('button', { name: 'New Thread' }).click();
  const newThread = page.getByRole('dialog', { name: 'New Thread' });
  await newThread.getByLabel('Title').fill(title);
  const description = newThread.getByRole('textbox', { name: 'Description' });
  await description.click();
  await mention(page, 'Pablo Serra');

  // Cancel goes back to the form with everything in it.
  await newThread.getByRole('button', { name: 'Start Thread' }).click();
  const askOne = page.getByRole('dialog', { name: 'Add Pablo Serra to this Thread?' });
  await expect(askOne.getByRole('button', { name: 'Add and start' })).toBeFocused();
  await askOne.getByRole('button', { name: 'Cancel' }).click();
  await expect(askOne).toHaveCount(0);
  await expect(description).toBeFocused();
  await expect(description).toHaveText(/@Pablo Serra/);

  // Started without adding them, their Mention says they're outside.
  await newThread.getByRole('button', { name: 'Start Thread' }).click();
  await askOne.getByRole('button', { name: 'Start without adding' }).click();
  await expect(newThread).toHaveCount(0);
  const panel = page.getByRole('region', { name: title });
  const pill = panel.getByRole('button', { name: 'Pablo Serra: Not in this Channel or Thread' });
  await expect(pill).toHaveCount(1);
  await expect(panel.getByRole('button', { name: 'Share Thread' })).toBeVisible();

  // Several people are ticked one by one: Marta is added, Pablo isn't.
  const composer = panel.getByRole('textbox', { name: 'Thread Response' });
  await composer.click();
  await mention(page, 'Marta Ruiz');
  await mention(page, 'Pablo Serra');
  await panel.getByRole('button', { name: 'Send' }).click();
  const askSeveral = page.getByRole('dialog', { name: 'Add them to this Thread?' });
  await askSeveral.getByText('Pablo Serra').click();
  await askSeveral.getByRole('button', { name: 'Add 1 and send' }).click();
  await expect(panel.getByRole('button', { name: 'Shared with 1: Marta Ruiz' })).toBeVisible();
  await expect(composer).toHaveText('');
  await expect(pill).toHaveCount(2);

  // Added from the Mention, every one of Pablo's turns ordinary, and the header lists them.
  await pill.first().click();
  await page.getByRole('button', { name: 'Add to this Thread' }).click();
  await expect(pill).toHaveCount(0);
  await expect(
    panel.getByRole('button', { name: 'Shared with 2: Marta Ruiz, Pablo Serra' }),
  ).toBeFocused();

  // Marta, added, responds without being a member.
  const marta = await signedInAs(browser, 'marta.ruiz@example.com');
  await marta.goto(page.url());
  await sendThreadResponse(marta, marta.getByRole('region', { name: title }), 'On my way.');
});

test('a Staff member is added from the header, unshared, and adds themself back', async ({
  page,
  browser,
}) => {
  const title = `Heating ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'laura.gomez@example.com');
  const panel = await startThread(page, title, { channelId: SEED.teaching });
  await expect(panel).toBeVisible();
  const pablo = await signedInAs(browser, 'pablo.serra@example.com');
  await pablo.goto(page.url());
  const pabloPanel = pablo.getByRole('region', { name: title });
  const addMe = pabloPanel.getByRole('button', { name: 'Add me to this Thread' });
  await expect(addMe).toBeVisible();

  // Members aren't offered: they're in it already.
  await panel.getByRole('button', { name: 'Share Thread' }).click();
  const share = page.getByRole('dialog', { name: 'Share this Thread' });
  const find = share.getByRole('textbox', { name: 'Add someone by name' });
  await find.fill('jordi');
  await expect(share.getByText(/^Nobody by that name to add/)).toBeVisible();
  await find.fill('pablo');
  await share.getByRole('button', { name: 'Pablo Serra' }).click();
  const shared = page.getByRole('dialog', { name: 'Shared with' });
  await expect(shared.getByText(/^Added by you/)).toBeVisible();

  // Pablo's page hears of it: the composer comes, with one Ping.
  const composer = pabloPanel.getByRole('textbox', { name: 'Thread Response' });
  await expect(composer).toHaveCount(1);
  await expect(pabloPanel.getByRole('button', { name: 'Mark read' })).toBeVisible();

  await shared.getByRole('button', { name: 'Remove Pablo Serra' }).click();
  await expect(share).toBeVisible();
  await expect(composer).toHaveCount(0);

  // Unshared, they can still add themself, and go straight to writing.
  await addMe.click();
  await expect(composer).toBeFocused();
  await sendThreadResponse(pablo, pabloPanel, 'It works in room 2.');
});

test('an edit that Mentions someone outside asks too, and an author who was removed can’t add a Mention', async ({
  page,
}) => {
  const title = `Blinds ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'pablo.serra@example.com');
  const panel = await startThread(page, title, { channelId: SEED.teaching });
  await sendThreadResponse(page, panel, 'In room 4.');
  const ask = page.getByRole('dialog', { name: 'Add Marta Ruiz to this Thread?' });

  // Editing the Thread: Cancel keeps the edit open, and Add and save shares it.
  await panel.getByRole('button', { name: 'Thread actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit Thread' });
  const description = edit.getByRole('textbox', { name: 'Description' });
  await description.click();
  await mention(page, 'Marta Ruiz');
  await edit.getByRole('button', { name: 'Save' }).click();
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(description).toBeFocused();
  await expect(description).toHaveText(/@Marta Ruiz/);
  await edit.getByRole('button', { name: 'Save' }).click();
  await ask.getByRole('button', { name: 'Add and save' }).click();
  await expect(edit).toHaveCount(0);
  const shared = page.getByRole('dialog', { name: 'Shared with' });
  await panel.getByRole('button', { name: 'Shared with 2: You, Marta Ruiz' }).click();
  await shared.getByRole('button', { name: 'Remove Marta Ruiz' }).click();
  await expect(shared.getByText('Marta Ruiz')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Editing a Thread Response asks the same.
  const responses = panel.getByRole('region', { name: 'Thread Responses' });
  await responses.getByRole('button', { name: 'Thread Response actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const editor = responses.getByRole('textbox');
  await editor.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' ');
  await mention(page, 'Marta Ruiz');
  await responses.getByRole('button', { name: 'Save' }).click();
  await ask.getByRole('button', { name: 'Save without adding' }).click();
  await expect(editor).toHaveCount(0);
  await expect(
    responses.getByRole('button', { name: 'Marta Ruiz: Not in this Channel or Thread' }),
  ).toBeVisible();

  // Out of the Thread, its author still edits it, with only the people already Mentioned.
  await panel.getByRole('button', { name: 'Shared with 1: You' }).click();
  await shared.getByRole('button', { name: 'Remove me' }).click();
  await expect(panel.getByRole('button', { name: 'Add me to this Thread' })).toBeVisible();
  await panel.getByRole('button', { name: 'Thread actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await description.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('@');
  await expect(page.getByRole('option')).toHaveText([/^Marta Ruiz/]);
});

test('being added to the Channel keeps an open New Thread dialog, with its text and files', async ({
  page,
  browser,
}) => {
  // Laura creates a Channel of her own, so nobody joins a seeded one.
  const laura = await signedInAs(browser, 'laura.gomez@example.com');
  await laura.getByRole('button', { name: 'Create channel' }).click();
  const create = laura.getByRole('dialog', { name: 'Create a Channel' });
  await create.getByLabel('Name').fill(`Lost ${test.info().project.name} ${Date.now()}`);
  await create.getByRole('button', { name: 'Create channel' }).click();
  await expect(laura).toHaveURL(/\/channels\/[0-9a-f-]{36}$/);

  await signIn(page, 'pablo.serra@example.com');
  await page.goto(laura.url());
  await page.getByRole('button', { name: 'New Thread' }).click();
  const dialog = page.getByRole('dialog', { name: 'New Thread' });
  await dialog.getByLabel('Title').fill('Lost keys');
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'keys.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('key,room\nA,3\n'),
  });
  await expect(dialog.getByText('keys.csv')).toBeVisible();

  await laura.getByRole('link', { name: 'Members' }).click();
  await laura.getByRole('button', { name: 'Add members' }).click();
  await laura.getByRole('button', { name: 'Add Pablo Serra' }).click();

  // Join goes once Pablo's page hears of it. The page behind a dialog is hidden from roles.
  await expect(page.getByText('Join', { exact: true })).toHaveCount(0);
  await expect(dialog.getByLabel('Title')).toHaveValue('Lost keys');
  await expect(dialog.getByText('keys.csv')).toBeVisible();
});

// From "Shared Threads in Private channels" (#221). Laura creates a Private channel of her
// own, so Owners stays hidden from Pablo for channel.spec.ts.
test('someone outside a Private channel reads only the Thread shared with them, until they’re removed', async ({
  page,
  browser,
}) => {
  const run = `${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'laura.gomez@example.com');
  await page.getByRole('button', { name: 'Create channel' }).click();
  const create = page.getByRole('dialog', { name: 'Create a Channel' });
  await create.getByLabel('Name').fill(`Contracts ${run}`);
  await create.getByRole('radio', { name: /^Private/ }).check();
  await create.getByRole('button', { name: 'Create channel' }).click();
  await expect(page).toHaveURL(/\/channels\/[0-9a-f-]{36}$/);
  const channelUrl = page.url();
  const channelId = channelUrl.split('/').at(-1) ?? '';
  const hiddenTitle = `Salaries ${run}`;
  await expect(await startThread(page, hiddenTitle, { channelId })).toBeVisible();
  const hiddenUrl = page.url();

  // Mentioning Pablo says what not adding them means here.
  const title = `Lease ${run}`;
  await page.goto(channelUrl);
  await page.getByRole('button', { name: 'New Thread' }).click();
  const newThread = page.getByRole('dialog', { name: 'New Thread' });
  await newThread.getByLabel('Title').fill(title);
  await newThread.getByRole('textbox', { name: 'Description' }).click();
  await mention(page, 'Pablo Serra');
  await newThread.getByRole('button', { name: 'Start Thread' }).click();
  const ask = page.getByRole('dialog', { name: 'Add Pablo Serra to this Thread?' });
  await expect(ask.getByText(/Otherwise they won’t be notified\.$/)).toBeVisible();
  await ask.getByRole('button', { name: 'Add and start' }).click();
  const panel = page.getByRole('region', { name: title });
  await expect(panel.getByRole('button', { name: 'Shared with 1: Pablo Serra' })).toBeVisible();
  const threadUrl = page.url();

  // Pablo sees the Channel and that one Thread, and can't start another.
  const pablo = await signedInAs(browser, 'pablo.serra@example.com');
  await pablo.goto(channelUrl);
  await expect(pablo.getByRole('heading', { name: title })).toBeVisible();
  await expect(pablo.getByRole('heading', { name: hiddenTitle })).toHaveCount(0);
  await expect(pablo.getByRole('button', { name: 'New Thread' })).toHaveCount(0);
  await expect(pablo.getByRole('button', { name: 'Join' })).toHaveCount(0);
  await pablo.goto(hiddenUrl);
  await expect(pablo.getByText('Thread not found')).toBeVisible();
  await pablo.goto(threadUrl);
  const pabloPanel = pablo.getByRole('region', { name: title });
  await sendThreadResponse(pablo, pabloPanel, 'Signed.');

  // Unshared, the Channel goes from the page they have open.
  await panel.getByRole('button', { name: 'Shared with 1: Pablo Serra' }).click();
  await page
    .getByRole('dialog', { name: 'Shared with' })
    .getByRole('button', { name: 'Remove Pablo Serra' })
    .click();
  await expect(pablo.getByText('Channel not found')).toBeVisible();

  // Shared again, removing themself takes them to Shared Threads.
  const share = page.getByRole('dialog', { name: 'Share this Thread' });
  await share.getByRole('textbox', { name: 'Add someone by name' }).fill('pablo');
  await share.getByRole('button', { name: 'Pablo Serra' }).click();
  await pablo.goto(threadUrl);
  await pabloPanel.getByRole('button', { name: 'Shared with 1: You' }).click();
  await pablo
    .getByRole('dialog', { name: 'Shared with' })
    .getByRole('button', { name: 'Remove me' })
    .click();
  await expect(pablo).toHaveURL(/\/shared$/);
  await pablo.goto(threadUrl);
  await expect(pablo.getByText('Channel not found')).toBeVisible();
});

test('unsharing one of two Threads in a Private channel hides it in the open panel, and keeps the other', async ({
  page,
  browser,
}) => {
  const run = `${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'laura.gomez@example.com');
  await page.getByRole('button', { name: 'Create channel' }).click();
  const create = page.getByRole('dialog', { name: 'Create a Channel' });
  await create.getByLabel('Name').fill(`Leases ${run}`);
  await create.getByRole('radio', { name: /^Private/ }).check();
  await create.getByRole('button', { name: 'Create channel' }).click();
  await expect(page).toHaveURL(/\/channels\/[0-9a-f-]{36}$/);
  const channelId = page.url().split('/').at(-1) ?? '';
  const share = page.getByRole('dialog', { name: 'Share this Thread' });
  const titles = { kept: `Kept ${run}`, ended: `Ended ${run}` };
  for (const title of [titles.kept, titles.ended]) {
    const panel = await startThread(page, title, { channelId });
    await panel.getByRole('button', { name: 'Share Thread' }).click();
    await share.getByRole('textbox', { name: 'Add someone by name' }).fill('pablo');
    await share.getByRole('button', { name: 'Pablo Serra' }).click();
    await expect(page.getByRole('dialog', { name: 'Shared with' })).toBeVisible();
  }

  const pablo = await signedInAs(browser, 'pablo.serra@example.com');
  await pablo.goto(page.url());
  await expect(pablo.getByRole('region', { name: titles.ended })).toBeVisible();
  await page.getByRole('button', { name: 'Remove Pablo Serra' }).click();

  // Nothing of it is left: not its title, nor its controls.
  await expect(pablo.getByText('Thread not found')).toBeVisible();
  await expect(pablo.getByText(titles.ended)).toHaveCount(0);
  await expect(pablo.getByRole('button', { name: /^Shared with|^Resolve$/ })).toHaveCount(0);
  await pablo.goto(`/channels/${channelId}`);
  await expect(pablo.getByRole('heading', { name: titles.kept })).toBeVisible();
  await expect(pablo.getByRole('heading', { name: titles.ended })).toHaveCount(0);
});

test('the @ picker fills in when the list of Staff members loads after the @ was typed', async ({
  page,
}) => {
  await signIn(page, 'laura.gomez@example.com');
  let letThrough = () => {};
  const held = new Promise<void>((resolve) => {
    letThrough = resolve;
  });
  await page.route('**/mention-candidates', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`/channels/${SEED.teaching}`);
  await page.getByRole('button', { name: 'New Thread' }).click();
  await page.getByRole('textbox', { name: 'Description' }).click();
  await page.keyboard.type('@Pablo');
  await expect(page.getByText('No active Staff member by that name.')).toBeVisible();
  letThrough();
  await expect(page.getByRole('option', { name: 'Pablo Serra' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Description' })).toHaveText(/@Pablo Serra/);
});
