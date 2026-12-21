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

test('a member sends, edits and deletes their own Thread Response', async ({ page }) => {
  const title = `Plumber ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'jordi.puig@example.com');
  const panel = await startThread(page, title);

  // An empty Thread Response is caught, shown on the editor and focused.
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(panel.getByText('Write something before sending.')).toBeVisible();
  await expect(panel.getByRole('textbox', { name: 'Thread Response' })).toBeFocused();

  await page.keyboard.type('Booked for 3pm.');
  await panel.getByRole('button', { name: 'Send' }).click();
  const responses = panel.getByRole('region', { name: 'Thread Responses' });
  await expect(responses.getByText('Booked for 3pm.')).toBeVisible();
  // The composer starts again empty.
  await expect(panel.getByRole('textbox', { name: 'Thread Response' })).toHaveText('');

  // The row counts it.
  const row = page
    .getByRole('region', { name: 'Threads' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: title }) });
  await expect(row.getByText('1 Thread Response')).toBeVisible();

  // Edit: marked "edited".
  await responses.getByRole('button', { name: 'Thread Response actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await responses.getByRole('textbox', { name: 'Edit Thread Response' }).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Booked for 4pm.');
  await responses.getByRole('button', { name: 'Save' }).click();
  await expect(responses.getByText('Booked for 4pm.')).toBeVisible();
  await expect(responses.getByText('edited', { exact: true })).toBeVisible();

  // Delete: a placeholder stays.
  await responses.getByRole('button', { name: 'Thread Response actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete…' }).click();
  await page
    .getByRole('dialog', { name: 'Delete this Thread Response?' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(responses.getByText('Thread Response deleted')).toBeVisible();
  await expect(responses.getByText('Booked for 4pm.')).toHaveCount(0);
});

test('a company Admin’s edit reads "edited by", and deleting a Thread counts other people’s Thread Responses', async ({
  page,
  browser,
}) => {
  const title = `Heater ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'jordi.puig@example.com');
  await startThread(page, title);
  const threadUrl = page.url();

  // Laura, another member, responds.
  const laura = await signedInAs(browser, 'laura.gomez@example.com');
  await laura.goto(threadUrl);
  await sendThreadResponse(laura, laura.getByRole('region', { name: title }), 'I can let them in.');
  // She can't edit or delete Jordi's Thread: its menu holds only Copy link.
  await laura
    .getByRole('region', { name: title })
    .getByRole('button', { name: 'Thread actions' })
    .click();
  await expect(
    laura.getByRole('menu', { name: 'Thread actions' }).getByRole('menuitem'),
  ).toHaveText(['Copy link']);
  await laura.keyboard.press('Escape');

  // Marta, a company Admin, edits Laura's Thread Response.
  const marta = await signedInAs(browser, 'marta.ruiz@example.com');
  await marta.goto(threadUrl);
  const responses = marta
    .getByRole('region', { name: title })
    .getByRole('region', { name: 'Thread Responses' });
  await responses.getByRole('button', { name: 'Thread Response actions' }).click();
  await marta.getByRole('menuitem', { name: 'Edit' }).click();
  await responses.getByRole('textbox', { name: 'Edit Thread Response' }).click();
  await marta.keyboard.press('End');
  await marta.keyboard.type(' After 3pm.');
  await responses.getByRole('button', { name: 'Save' }).click();
  await expect(responses.getByText('edited by Marta Ruiz')).toBeVisible();

  // Jordi deletes his Thread: the confirmation says one of other people's goes with it.
  await page.reload();
  const panel = page.getByRole('region', { name: title });
  await panel.getByRole('button', { name: 'Thread actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete…' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete this Thread?' });
  await expect(
    confirm.getByText('This also deletes 1 Thread Response by other people.'),
  ).toBeVisible();
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(page).toHaveURL(new RegExp(`/channels/${SEED.frontDesk}$`));
  await expect(page.getByRole('heading', { name: title })).toHaveCount(0);

  // It's gone for Laura too.
  await laura.reload();
  await expect(laura.getByText('Thread not found')).toBeVisible();
  await Promise.all([laura.context().close(), marta.context().close()]);
});

test('the author edits a Thread’s title and description', async ({ page }) => {
  const title = `Projector ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'laura.gomez@example.com');
  const panel = await startThread(page, title);
  await panel.getByRole('button', { name: 'Thread actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit Thread' });
  await dialog.getByLabel('Title').fill(`${title} (fixed)`);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  const edited = page.getByRole('region', { name: `${title} (fixed)` });
  await expect(edited.getByRole('heading', { name: `${title} (fixed)` })).toBeVisible();
  await expect(edited.getByText('edited', { exact: true })).toBeVisible();
});

test('on a phone the composer rests as one line, so the Thread can be read, and opens on tap', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'Phone only: a laptop always shows it in full.');
  // An iPhone's screen inside Safari's bars.
  await page.setViewportSize({ width: 393, height: 693 });
  await signIn(page, 'jordi.puig@example.com');
  const panel = await startThread(page, `Leaking tap ${Date.now()}`, {
    description: 'The tap in room 2 drips all day. '.repeat(25),
  });
  const composer = panel.getByRole('textbox', { name: 'Thread Response' });
  const toolbar = panel.getByRole('toolbar', { name: 'Formatting' });
  const attach = panel.getByRole('button', { name: 'Attach files' });
  const send = panel.getByRole('button', { name: 'Send' });
  const expectResting = async () => {
    await expect(toolbar).toBeHidden();
    await expect(attach).toBeHidden();
    await expect(send).toBeInViewport({ ratio: 1 });
    // The Thread keeps most of the screen.
    expect((await composer.boundingBox())?.y).toBeGreaterThan(600);
  };
  await expectResting();

  // A tap opens it in full, and sending folds it again.
  await composer.tap();
  await expect(composer).toBeFocused();
  await expect(toolbar).toBeVisible();
  await expect(attach).toBeVisible();
  await page.keyboard.type('Plumber called');
  await send.tap();
  const sent = panel.getByRole('region', { name: 'Thread Responses' }).getByText('Plumber called');
  await expect(sent).toBeVisible();
  await expectResting();

  // A tap on the Thread folds it, and keeps the text and the Attachments in sight.
  await composer.tap();
  await page.keyboard.type('Back on Monday');
  await page.keyboard.press('Enter');
  await page.keyboard.type('with the part');
  await panel.locator('input[type=file]').setInputFiles({
    name: 'quote.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('part,price\ntap,20\n'),
  });
  const picked = panel.getByRole('list', { name: 'Attachments' }).getByText('quote.csv');
  await expect(picked).toBeVisible();
  await sent.tap();
  await expect(toolbar).toBeHidden();
  await expect(composer).not.toBeFocused();
  await expect(composer).toContainText('Back on Monday');
  await expect(picked).toBeVisible();

  // A kept draft opens folded too, however long it is.
  // Its save is debounced, so wait for it before leaving.
  await expect
    .poll(() => page.evaluate(() => JSON.stringify(Object.values(localStorage))))
    .toContain('with the part');
  await page.reload();
  await expect(composer).toContainText('Back on Monday');
  await expectResting();
  await composer.tap();
  await expect(toolbar).toBeVisible();
});

test.describe('the phone composer, folded and unfolded', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'Touch only.');
    await page.setViewportSize({ width: 393, height: 693 });
    await signIn(page, 'jordi.puig@example.com');
  });
  const parts = (panel: Locator) => ({
    composer: panel.getByRole('textbox', { name: 'Thread Response' }),
    toolbar: panel.getByRole('toolbar', { name: 'Formatting' }),
    send: panel.getByRole('button', { name: 'Send' }),
    title: panel.getByRole('heading', { level: 2 }),
  });

  test('Send works on the first tap, even where the full composer would not fit', async ({
    page,
  }) => {
    const panel = await startThread(page, `Short screen ${Date.now()}`);
    const { composer, toolbar, send, title } = parts(panel);
    await composer.tap();
    await page.keyboard.type('Sent in one tap');
    await title.tap();
    await expect(toolbar).toBeHidden();
    // Shorter than twice the full composer, so unfolding would move Send out of sight.
    await page.setViewportSize({ width: 393, height: 480 });
    const box = await send.boundingBox();
    if (!box) throw new Error('Send has no box');
    // Press and release apart, as a finger does: focus arrives between them.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(send).toBeFocused();
    await expect(toolbar).toBeHidden();
    await page.mouse.up();
    await expect(
      panel.getByRole('region', { name: 'Thread Responses' }).getByText('Sent in one tap'),
    ).toBeVisible();
  });

  test('its placeholder shows only while it is empty, and folding hides the Mention picker', async ({
    page,
  }) => {
    const panel = await startThread(page, `Two lines ${Date.now()}`);
    const { composer, toolbar, title } = parts(panel);
    const placeholder = () =>
      page.evaluate<string>(
        "getComputedStyle(document.querySelector('#send-thread-response-body'), '::before').content",
      );
    expect(await placeholder()).toBe('"Thread Response"');
    await composer.tap();
    await page.keyboard.type('Hello');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('world');
    await title.tap();
    await expect(toolbar).toBeHidden();
    expect(await placeholder()).toBe('none');

    await composer.tap();
    await page.keyboard.type(' @Lau');
    const picker = page.getByRole('listbox');
    await expect(picker).toBeVisible();
    await title.tap();
    await expect(toolbar).toBeHidden();
    await expect(picker).toBeHidden();
  });

  test('unfolding at the end of a Thread keeps the last Thread Response in sight', async ({
    page,
  }) => {
    const panel = await startThread(page, `Long one ${Date.now()}`, {
      description: 'The tap in room 2 drips all day. '.repeat(40),
    });
    const { composer, toolbar } = parts(panel);
    await sendThreadResponse(page, panel, 'The last word');
    // Open it afresh, so nothing from sending is still moving the view.
    await page.reload();
    const last = panel.getByRole('region', { name: 'Thread Responses' }).getByText('The last word');
    await last.scrollIntoViewIfNeeded();
    await page.mouse.move(200, 300);
    await page.mouse.wheel(0, 5000);
    await expect(toolbar).toBeHidden();
    await expect(last).toBeInViewport({ ratio: 1 });
    await composer.tap();
    await expect(toolbar).toBeVisible();
    await expect(last).toBeInViewport({ ratio: 1 });
  });

  test('on a tablet, swiping the Thread leaves focus in the composer', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    const panel = await startThread(page, `Tablet ${Date.now()}`);
    const { composer, title } = parts(panel);
    await composer.tap();
    await expect(composer).toBeFocused();
    const box = await title.boundingBox();
    if (!box) throw new Error('The title has no box');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.synthesizeScrollGesture', {
      x: box.x + 20,
      y: box.y + 10,
      yDistance: -60,
      gestureSourceType: 'touch',
    });
    await expect(composer).toBeFocused();
  });
});
