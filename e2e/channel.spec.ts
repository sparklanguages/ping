import { expect, type Locator, type Page, test } from '@playwright/test';
import { SEED, signedInAs, signIn, signInHere, useOwnClientIp } from './support';

useOwnClientIp();

// "Owners" is Private, and Pablo, a Member, isn't in it. admin-view.spec.ts covers Admins.
test('a Private channel is absent for a non-member Member', async ({ page }) => {
  await signIn(page, 'pablo.serra@example.com');
  const sidebar = page.getByRole('navigation', { name: 'Channels' });
  await expect(sidebar.getByRole('link', { name: /Front desk/ })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: /Owners/ })).toHaveCount(0);

  await page.goto(`/channels/${SEED.owners}`);
  await expect(page.getByRole('heading', { name: 'Channel not found' })).toBeVisible();
  await expect(page.getByText('Owners')).toHaveCount(0);
  await expect(page.getByText('Contracts and budgets')).toHaveCount(0);

  // Nor is the Admins' list of them offered, or opened by its address.
  await page.goto('/browse?list=private');
  await expect(page.getByRole('link', { name: 'See Archived channels' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Private channels/ })).toHaveCount(0);
  await expect(page.getByText('Owners')).toHaveCount(0);
});

test('a member opens a Private channel from the sidebar', async ({ page }) => {
  await signIn(page, 'jordi.puig@example.com');
  await page
    .getByRole('navigation', { name: 'Channels' })
    .getByRole('link', { name: 'Owners, Private' })
    .click();

  await expect(page).toHaveURL(`/channels/${SEED.owners}`);
  const bar = page.getByRole('region', { name: 'Channel' });
  await expect(bar.getByRole('heading', { name: 'Owners' })).toBeVisible();
  await expect(bar.getByText('Private')).toBeVisible();
  await expect(bar.getByText('2 members')).toBeVisible();
  await bar.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(
    page.getByRole('dialog', { name: 'Channel settings' }).getByLabel('Description'),
  ).toHaveValue('Contracts and budgets. Owners only.');
  await page.keyboard.press('Escape');
  await expect(page.getByText('No Threads yet')).toBeVisible();
});

test('a Staff member creates a Private channel and lands in it', async ({ page }) => {
  const name = `Plans ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'pablo.serra@example.com');
  await page.getByRole('button', { name: 'Create channel' }).click();

  const dialog = page.getByRole('dialog', { name: 'Create a Channel' });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('Description').fill('Next term’s plans.');
  // By role: Base UI's radio is a span with role="radio", backed by a hidden native input.
  await dialog.getByRole('radio', { name: /^Private/ }).check();
  await dialog.getByRole('button', { name: 'Create channel' }).click();

  const bar = page.getByRole('region', { name: 'Channel' });
  await expect(bar.getByRole('heading', { name })).toBeVisible();
  await expect(bar.getByText('1 member')).toBeVisible();
  await expect(page).toHaveURL(/\/channels\/[0-9a-f-]{36}$/);

  await page.goto('/');
  await expect(
    page
      .getByRole('navigation', { name: 'Channels' })
      .getByRole('link', { name: `${name}, Private` }),
  ).toBeVisible();
});

test('the next person to sign in on the same browser never sees the last one’s Private channel', async ({
  page,
}) => {
  // Jordi is in Owners. He opens it, then signs out without a page load.
  await signIn(page, 'jordi.puig@example.com');
  await page
    .getByRole('navigation', { name: 'Channels' })
    .getByRole('link', { name: 'Owners, Private' })
    .click();
  await expect(page.getByRole('region', { name: 'Channel' })).toBeVisible();
  await page.getByRole('button', { name: 'Account: Jordi Puig' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();

  // Pablo, a Member who isn't in Owners, signs in. The sidebar request is held, so anything shown now came from a cache.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  // Both the sidebar and the Channel (the URL still points at Owners) are held.
  await page.route('**/api/channels**', async (route) => {
    await held;
    await route.continue();
  });
  await signInHere(page, 'pablo.serra@example.com');
  // Not a retrying assertion: Owners must not appear even for a moment.
  expect(await page.getByText('Owners').count()).toBe(0);
  release();
  await expect(page.getByRole('heading', { name: 'Channel not found' })).toBeVisible();
  expect(await page.getByText('Owners').count()).toBe(0);
});

test('a Staff member whose session has gone is sent back to sign-in', async ({ page }) => {
  // The live-update stream never opens (its request is left pending): other tests' events
  // would make the page refetch, and so return to sign-in, before the click this test makes.
  await page.route('**/api/live', () => undefined);
  await signIn(page, 'laura.gomez@example.com');
  // The sidebar showing means its requests went out with the session cookie, so the
  // first request without one is the click's.
  const teaching = page.getByRole('navigation', { name: 'Channels' }).getByRole('link', {
    name: /Teaching/,
  });
  await expect(teaching).toBeVisible();
  await page.context().clearCookies();
  await teaching.click();
  await expect(page.getByRole('heading', { name: 'Sign in to Ping' })).toBeVisible();
});

test('creating a Channel without a connection says so and lets the Staff member retry', async ({
  page,
}) => {
  await signIn(page, 'pablo.serra@example.com');
  await page.route('**/api/channels', (route) =>
    route.request().method() === 'POST' ? route.abort() : route.continue(),
  );
  await page.getByRole('button', { name: 'Create channel' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create a Channel' });
  await dialog.getByLabel('Name').fill('Offline');
  await dialog.getByRole('button', { name: 'Create channel' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Can’t reach Ping. Try again.');
  await expect(dialog.getByRole('button', { name: 'Create channel' })).toBeEnabled();
});

test('a form mistake is shown on its field', async ({ page }) => {
  await signIn(page, 'pablo.serra@example.com');
  await page.getByRole('button', { name: 'Create channel' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create a Channel' });
  await dialog.getByRole('button', { name: 'Create channel' }).click();
  const name = dialog.getByLabel('Name');
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toHaveAccessibleDescription('Give the Channel a name.');
  await expect(name).toBeFocused();

  // Fixing it clears the mistake as the Staff member types.
  await name.fill('Ops');
  await expect(name).not.toHaveAttribute('aria-invalid');
  await expect(dialog.getByText('Give the Channel a name.')).toHaveCount(0);
});

test('a mistake the server finds is shown on its field, and clears when fixed', async ({
  page,
}) => {
  await signIn(page, 'pablo.serra@example.com');
  let refused = false;
  // The first create is refused as the server would refuse a bad name; the retry goes through.
  await page.route('**/api/channels', async (route) => {
    if (route.request().method() !== 'POST' || refused) return route.continue();
    refused = true;
    await route.fulfill({
      status: 400,
      json: {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Check the highlighted fields.',
          issues: [{ path: 'name', message: 'Pick a different name.' }],
        },
      },
    });
  });
  await page.getByRole('button', { name: 'Create channel' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create a Channel' });
  const name = dialog.getByLabel('Name');
  await name.fill('Refused');
  await dialog.getByLabel('Description').focus();
  await dialog.getByRole('button', { name: 'Create channel' }).click();

  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toHaveAccessibleDescription('Pick a different name.');
  await expect(name).toBeFocused();
  await expect(dialog.getByRole('alert').filter({ hasText: 'Check the highlighted' })).toHaveCount(
    0,
  );

  const fixed = `Accepted ${test.info().project.name} ${Date.now()}`;
  await name.fill(fixed);
  await expect(name).not.toHaveAttribute('aria-invalid');
  await dialog.getByRole('button', { name: 'Create channel' }).click();
  await expect(
    page.getByRole('region', { name: 'Channel' }).getByRole('heading', { name: fixed }),
  ).toBeVisible();
});

// Browse channels (#278). "Front desk" is seeded as a Spark channel and "Teaching" isn't. Other
// tests add Channels to the same database, so none of these count them.
const FRONT_DESK_DESCRIPTION = 'Reception, visitors and the day’s arrivals.';

const isPhone = () => test.info().project.name === 'phone';
const sparkList = (page: Page) => page.getByRole('list', { name: 'Spark channels' });
const morePublic = (page: Page) => page.getByRole('region', { name: 'More Public channels' });
const frontDesk = (page: Page) => sparkList(page).getByRole('link', { name: 'Front desk' });
const teaching = (page: Page) =>
  morePublic(page).getByRole('link', { name: 'Teaching', exact: true });
const findBox = (page: Page) => page.getByRole('textbox', { name: 'Find a Channel' });
/** What a screen reader hears about the filter. It's in the bar at the top, with the box. */
const filterStatus = (page: Page) =>
  page.getByRole('region', { name: 'Browse channels' }).getByRole('status');

/** The sidebar: beside the page on a laptop, and one step back, on Home, on a phone. */
async function openSidebar(page: Page): Promise<Locator> {
  if (isPhone()) await page.getByRole('link', { name: 'Channels', exact: true }).click();
  return page.getByRole('navigation', { name: 'Channels' });
}

/** Creates a Public channel as whoever is signed in on `page`, and returns its ID. */
async function createPublicChannel(
  page: Page,
  name: string,
  { isSparkChannel }: { isSparkChannel?: true } = {},
): Promise<string> {
  const created = await page.request.post('/api/channels', {
    data: { name, visibility: 'public', isSparkChannel },
  });
  expect(created.status()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

test('Spark channels show first, and See all opens the rest', async ({ page }) => {
  await signIn(page, 'pablo.serra@example.com');
  await page.goto('/browse');
  await expect(frontDesk(page)).toBeVisible();
  await expect(page.getByText('Chosen by Spark’s Admins for all staff.')).toBeVisible();
  await expect(teaching(page)).toHaveCount(0);
  const seeAll = page.getByRole('link', { name: /^See all \d+, A to Z$/ });
  await expect(seeAll).toHaveAttribute('aria-expanded', 'false');

  await seeAll.click();
  await expect(page).toHaveURL('/browse?list=public');
  await expect(teaching(page)).toBeVisible();
  await expect(morePublic(page).getByRole('button', { name: 'Join Teaching' })).toBeVisible();
  await expect(
    morePublic(page).getByRole('list', { name: 'T', exact: true }).getByRole('link', {
      name: 'Teaching',
      exact: true,
    }),
  ).toBeVisible();
  await expect(frontDesk(page)).toBeVisible();
  const hide = page.getByRole('link', { name: 'Hide them' });
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
  // It leads to this page without the list, which isn't the page on show.
  await expect(hide).not.toHaveAttribute('aria-current');

  await page.goBack();
  await expect(page).toHaveURL('/browse');
  await expect(teaching(page)).toHaveCount(0);
  await expect(frontDesk(page)).toBeVisible();

  // Opened straight from a link there's no Back, so the list closes from the page too.
  await page.goto('/browse?list=public');
  await hide.click();
  await expect(page).toHaveURL('/browse');
  await expect(teaching(page)).toHaveCount(0);

  // A bookmark from before Spark channels opens the default page.
  await page.goto('/browse?list=local');
  await expect(frontDesk(page)).toBeVisible();
  await expect(teaching(page)).toHaveCount(0);
});

test('typing filters both groups', async ({ page }) => {
  await signIn(page, 'pablo.serra@example.com');
  await page
    .getByRole('navigation', { name: 'Channels' })
    .getByRole('link', { name: 'Browse channels' })
    .click();
  await expect(frontDesk(page)).toBeVisible();

  await findBox(page).pressSequentially('teach');
  await expect(findBox(page)).toHaveValue('teach');
  await expect(page).toHaveURL('/browse?find=teach');
  await expect(teaching(page)).toBeVisible();
  await expect(frontDesk(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^See all/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'See Archived channels' })).toHaveCount(0);

  // It looks in descriptions too, and a space typed mid-phrase stays.
  await findBox(page).fill('');
  await findBox(page).pressSequentially('course materials');
  await expect(findBox(page)).toHaveValue('course materials');
  await expect(teaching(page)).toBeVisible();

  await findBox(page).fill('');
  await findBox(page).pressSequentially('FRONT');
  await expect(findBox(page)).toHaveValue('FRONT');
  await expect(page).toHaveURL('/browse?find=FRONT');
  await expect(frontDesk(page)).toBeVisible();
  await expect(teaching(page)).toHaveCount(0);

  // Typing never added a step to Back.
  await page.goBack();
  await expect(page).toHaveURL('/');
});

// Safari refuses history writes after about 100 in 30 seconds, which stops the router's URL.
test('typing fast writes the URL once it pauses, not on every key', async ({ page }) => {
  await signIn(page, 'pablo.serra@example.com');
  // From the sidebar, so Back stays in the app and a late write could still act.
  await page
    .getByRole('navigation', { name: 'Channels' })
    .getByRole('link', { name: 'Browse channels' })
    .click();
  await expect(frontDesk(page)).toBeVisible();
  const urls: string[] = [];
  page.on('framenavigated', (frame) => urls.push(frame.url()));
  const text = 'z'.repeat(120);
  await findBox(page).pressSequentially(text);
  await expect(page).toHaveURL(`/browse?find=${text}`);
  expect(urls.length).toBeLessThan(20);

  // Leaving before the pause ends doesn't bring the page back.
  await findBox(page).fill('front');
  await page.goBack();
  await expect(page).toHaveURL('/');
  await page.waitForTimeout(600);
  await expect(page).toHaveURL('/');
});

test('a filter survives opening a Channel', async ({ page }) => {
  await signIn(page, 'pablo.serra@example.com');
  await page.goto('/browse');
  await findBox(page).pressSequentially('teach');
  await teaching(page).click();
  await expect(page).toHaveURL(`/channels/${SEED.teaching}`);

  await page.goBack();
  await expect(page).toHaveURL('/browse?find=teach');
  await expect(findBox(page)).toHaveValue('teach');
  await expect(teaching(page)).toBeVisible();
  await expect(frontDesk(page)).toHaveCount(0);
});

test('Escape, Clear and the sidebar link all clear the filter', async ({ page }) => {
  await signIn(page, 'pablo.serra@example.com');
  await page.goto('/browse');
  const filter = async () => {
    await findBox(page).pressSequentially('teach');
    await expect(page).toHaveURL('/browse?find=teach');
    await expect(frontDesk(page)).toHaveCount(0);
  };
  const expectCleared = async () => {
    await expect(findBox(page)).toHaveValue('');
    await expect(page).toHaveURL('/browse');
    await expect(frontDesk(page)).toBeVisible();
  };

  await filter();
  await page.keyboard.press('Escape');
  await expectCleared();
  await expect(findBox(page)).toBeFocused();

  await filter();
  await page.getByRole('search').getByRole('button', { name: 'Clear' }).click();
  await expectCleared();
  await expect(findBox(page)).toBeFocused();

  await filter();
  await (await openSidebar(page)).getByRole('link', { name: 'Browse channels' }).click();
  await expectCleared();
});

test('Back brings back a filter that the box itself wrote', async ({ page }) => {
  test.skip(isPhone(), 'The sidebar is beside the page on a laptop only.');
  await signIn(page, 'pablo.serra@example.com');
  await page.goto('/browse');
  await findBox(page).pressSequentially('teach');
  await expect(page).toHaveURL('/browse?find=teach');
  await (await openSidebar(page)).getByRole('link', { name: 'Browse channels' }).click();
  await expect(findBox(page)).toHaveValue('');

  await page.goBack();
  await expect(page).toHaveURL('/browse?find=teach');
  await expect(findBox(page)).toHaveValue('teach');
  await expect(teaching(page)).toBeVisible();
  await findBox(page).press('End');
  await findBox(page).pressSequentially('ing');
  await expect(findBox(page)).toHaveValue('teaching');
  await expect(page).toHaveURL('/browse?find=teaching');
});

test('nothing matches', async ({ page }) => {
  await signIn(page, 'pablo.serra@example.com');
  await page.goto('/browse');
  await findBox(page).pressSequentially('zzz');
  const text = 'No Channel matches “zzz”. Private channels aren’t listed here.';
  // The announcement says the same, so this is the paragraph on show.
  const message = page.getByRole('paragraph').filter({ hasText: text });
  await expect(message).toBeVisible();
  await expect(filterStatus(page)).toHaveText(text);
  await expect(sparkList(page)).toHaveCount(0);
  await expect(morePublic(page)).toHaveCount(0);

  // The message has a Clear of its own, as well as the box's ×.
  await message.locator('..').getByRole('button', { name: 'Clear' }).click();
  await expect(findBox(page)).toHaveValue('');
  await expect(findBox(page)).toBeFocused();
  await expect(page).toHaveURL('/browse');
  await expect(frontDesk(page)).toBeVisible();
  await expect(morePublic(page)).toBeVisible();
});

/**
 * Reaches Front desk as someone using a keyboard does. Filtered first, so Tab gets there in a few
 * steps however many Channels other tests add.
 */
async function tabToFrontDesk(page: Page): Promise<void> {
  await findBox(page).fill('Front desk');
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(frontDesk(page)).toBeFocused({ timeout: 50 });
  }).toPass();
}

/** The description is a line of real size under the name, with no tooltip on show. */
async function expectDescriptionUnderName(page: Page): Promise<void> {
  await expect(frontDesk(page)).toBeVisible();
  // Playwright counts screen-reader-only text as visible, so its size is what tells.
  const box = await sparkList(page).getByText(FRONT_DESK_DESCRIPTION).boundingBox();
  expect(box?.height).toBeGreaterThan(10);
  expect(box?.width).toBeGreaterThan(10);
  await tabToFrontDesk(page);
  await expect(frontDesk(page)).toHaveAccessibleDescription(FRONT_DESK_DESCRIPTION);
  // The tooltip opens here too, hidden. Asking for its style waits until it is there, so this
  // can't pass just because it hasn't opened yet.
  await expect(page.locator('[data-slot="tooltip-content"]')).toHaveCSS('display', 'none');
}

test('a description shows on keyboard focus, or under the name on a phone', async ({ page }) => {
  await signIn(page, 'pablo.serra@example.com');
  await page.goto('/browse');
  if (isPhone()) {
    await expectDescriptionUnderName(page);
    return;
  }
  const tooltip = page.locator('[data-slot="tooltip-content"]');
  await expect(frontDesk(page)).toBeVisible();
  await expect(tooltip).toHaveCount(0);
  const hiddenLine = await sparkList(page).getByText(FRONT_DESK_DESCRIPTION).boundingBox();
  expect(hiddenLine?.height).toBeLessThanOrEqual(1);

  await tabToFrontDesk(page);
  await expect(tooltip).toHaveText(FRONT_DESK_DESCRIPTION);
  await expect(tooltip).toBeVisible();
  await expect(frontDesk(page)).toHaveAccessibleDescription(FRONT_DESK_DESCRIPTION);

  await findBox(page).focus();
  await expect(tooltip).toHaveCount(0);
  await frontDesk(page).hover();
  await expect(tooltip).toHaveText(FRONT_DESK_DESCRIPTION);
});

test('a description shows under the name on a touch tablet', async ({ browser }) => {
  test.skip(isPhone(), 'The tablet is its own browser context, so once is enough.');
  const tablet = await signedInAs(browser, 'pablo.serra@example.com', {
    viewport: { width: 1180, height: 820 },
    isMobile: true,
    hasTouch: true,
  });
  await tablet.goto('/browse');
  await expectDescriptionUnderName(tablet);
  await tablet.context().close();
});

test('joining works from both groups', async ({ page, browser }) => {
  const run = `${test.info().project.name} ${Date.now()}`;
  const spark = `Assembly ${run}`;
  const plain = `Museum trip ${run}`;
  const marta = await signedInAs(browser, 'marta.ruiz@example.com');
  await createPublicChannel(marta, spark, { isSparkChannel: true });
  await createPublicChannel(marta, plain);
  await marta.context().close();

  await signIn(page, 'pablo.serra@example.com');
  await page.goto('/browse?list=public');
  for (const [group, name] of [
    [sparkList(page), spark],
    [morePublic(page), plain],
  ] as const) {
    await group.getByRole('button', { name: `Join ${name}` }).click();
    await expect(
      group.getByRole('listitem').filter({ hasText: name }).getByText('Joined'),
    ).toBeVisible();
  }
  const sidebar = await openSidebar(page);
  await expect(sidebar.getByRole('link', { name: spark })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: plain })).toBeVisible();
});

test('a failed Join on the board says why', async ({ page, browser }) => {
  const name = `Fire drill ${test.info().project.name} ${Date.now()}`;
  const marta = await signedInAs(browser, 'marta.ruiz@example.com');
  await createPublicChannel(marta, name, { isSparkChannel: true });
  await marta.context().close();

  await signIn(page, 'pablo.serra@example.com');
  await page.route('**/api/channels/*/join', (route) =>
    route.fulfill({
      status: 403,
      json: { error: { code: 'FORBIDDEN', message: 'You can’t join this Channel.' } },
    }),
  );
  await page.goto('/browse');
  const row = sparkList(page).getByRole('listitem').filter({ hasText: name });
  const join = row.getByRole('button', { name: `Join ${name}` });
  await join.click();
  const why = row.getByRole('alert');
  await expect(why).toHaveText('You can’t join this Channel.');
  await expect(why).toBeVisible();
  await expect(join).toBeEnabled();
  const [joinBox, whyBox] = await Promise.all([join.boundingBox(), why.boundingBox()]);
  expect(whyBox?.y).toBeGreaterThanOrEqual((joinBox?.y ?? 0) + (joinBox?.height ?? 0));
});

/** 80 characters with no spaces or hyphens, so nothing gives the line a place to break. */
const LONG_SPARK_NAME = 'Coordinacion'.repeat(7).slice(0, 80);
const LONG_NAME = 'Intercambio'.repeat(8).slice(0, 80);
/** In the order the board shows them, with a lower-case and an accented name among them. */
const SPARK_NAMES = [
  'Academy teaching',
  'Admissions',
  'Announcements',
  'Classroom supplies',
  LONG_SPARK_NAME,
  'Curriculum',
  'Événements',
  'Exam dates',
  'Finance questions',
  'First aid',
  'Holiday cover',
  'iPad help',
  'Lost property',
  'Maintenance requests',
  'Marketing and social media',
  'Meals and allergies',
  'New starters',
  'Parents’ evenings',
  'Payroll',
  'Policies',
  'Reception handover',
  'Rooms and bookings',
  'Safeguarding updates',
  'Staff socials',
  'Summer camp',
  'Timetable changes',
  'Training and development',
  'Transport',
  'Trips and permissions',
  'Visitors',
];
const OTHER_NAMES = [
  '1st ESO',
  '2nd ESO tutors',
  '¡Hola! Spanish club',
  'Art room',
  'Bake sale',
  'Basketball',
  'Book club',
  'Cambridge B2 First',
  'Cambridge C1 Advanced',
  'Car sharing',
  'Carnival costumes',
  'Chess after school',
  'Choir',
  'Christmas concert',
  'Coffee rota',
  'Cycling to work',
  'Debate team',
  'Drama group',
  'End of year show',
  'Erasmus exchange',
  'French conversation',
  'Gardening',
  'German beginners',
  'Halloween party',
  'Infants team',
  'Library corner',
  'Maths challenge',
  'Museum visit, Year 4',
  'Music lessons',
  'Nursery team',
  'Online classes',
  'Photography',
  'Primary 3A',
  'Primary 5B',
  'Reading buddies',
  'Recycling',
  'Robotics',
  'Running group',
  'Science fair',
  'Ski week',
  'Sports day',
  'Staff choir',
  'Story time',
  'Theatre trip',
  'Translation requests',
  'Volunteering',
  'Walking tour',
  'World Book Day',
];
const LONG_DESCRIPTION = 'Everything about the exchange with our partner school. '
  .repeat(10)
  .slice(0, 500);
const LONG_DESCRIPTION_NAMES = ['Payroll', 'Museum club'];

/**
 * 30 Spark channels and 50 others, as Browse channels is answered: in the database's byte
 * order, which puts capitals before lower case and accents last.
 */
const MANY_CHANNELS = [
  ...SPARK_NAMES.map((name) => ({ name, isSparkChannel: true })),
  ...[...OTHER_NAMES, 'Museum club', LONG_NAME].map((name) => ({ name, isSparkChannel: false })),
]
  .sort((a, b) => (a.name < b.name ? -1 : 1))
  .map((row, index) => ({
    ...row,
    description: LONG_DESCRIPTION_NAMES.includes(row.name)
      ? LONG_DESCRIPTION
      : `About ${row.name}.`,
    id: `00000000-0000-4000-9000-${String(index).padStart(12, '0')}`,
    visibility: 'public' as const,
    memberCount: 3,
    isMember: false,
  }));

/** What this reads of an element: the e2e project is typed without the DOM. */
type Scrollable = {
  parentElement: Scrollable | null;
  scrollWidth: number;
  clientWidth: number;
  ownerDocument: {
    documentElement: Scrollable;
    defaultView: { getComputedStyle(element: Scrollable): { overflowY: string } };
  };
};

/** How far past their own width the document, and whatever scrolls around `inside`, reach. */
async function overflowAround(inside: Locator): Promise<{ document: number; scroller: number }> {
  return inside.evaluate((node) => {
    const element = node as unknown as Scrollable;
    const { documentElement, defaultView } = element.ownerDocument;
    let scroller = element.parentElement;
    while (scroller && !/auto|scroll/.test(defaultView.getComputedStyle(scroller).overflowY)) {
      scroller = scroller.parentElement;
    }
    if (!scroller) throw new Error('Nothing scrolls around the list.');
    const past = ({ scrollWidth, clientWidth }: Scrollable) => scrollWidth - clientWidth;
    return { document: past(documentElement), scroller: past(scroller) };
  });
}

/** Answers Browse channels with MANY_CHANNELS. The page asks for them by naming no list. */
async function answerManyChannels(page: Page): Promise<void> {
  await page.route(
    (url) => url.pathname === '/api/channels/browse' && !url.searchParams.has('list'),
    (route) => route.fulfill({ json: MANY_CHANNELS }),
  );
}

/** Join is on the name's line, after it, and inside the screen's width. */
async function expectJoinBesideName(page: Page, group: Locator, name: string): Promise<void> {
  const [joinBox, nameBox] = await Promise.all([
    group.getByRole('button', { name: `Join ${name}`, exact: true }).boundingBox(),
    group.getByRole('link', { name, exact: true }).boundingBox(),
  ]);
  if (!joinBox || !nameBox) throw new Error(`The row for ${name} isn’t laid out.`);
  expect(joinBox.x + joinBox.width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  expect(nameBox.x + nameBox.width).toBeLessThanOrEqual(joinBox.x);
  expect(nameBox.y).toBeLessThan(joinBox.y + joinBox.height);
  expect(joinBox.y).toBeLessThan(nameBox.y + nameBox.height);
}

test('80 Channels, long names and descriptions included, fit the page', async ({ page }) => {
  expect(MANY_CHANNELS).toHaveLength(80);
  expect(LONG_NAME).toHaveLength(80);
  expect(LONG_SPARK_NAME).toHaveLength(80);
  expect(LONG_DESCRIPTION).toHaveLength(500);
  if (!isPhone()) await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'pablo.serra@example.com');
  await answerManyChannels(page);
  await page.goto('/browse');
  const names = sparkList(page).getByRole('link');
  await expect(names).toHaveCount(30);
  await expect(names).toHaveText(SPARK_NAMES);
  if (!isPhone()) {
    for (const name of await names.all()) await expect(name).toBeInViewport({ ratio: 1 });
  }
  // Two columns on a laptop: a third leaves too little room for the names.
  const lefts = await names.evaluateAll((links) =>
    links.map((link) => Math.round(link.getBoundingClientRect().left)),
  );
  expect(new Set(lefts).size).toBe(isPhone() ? 1 : 2);

  await page.getByRole('link', { name: 'See all 50, A to Z' }).click();
  await expect(morePublic(page).getByRole('button', { name: `Join ${LONG_NAME}` })).toBeVisible();
  expect(await overflowAround(sparkList(page))).toEqual({ document: 0, scroller: 0 });
  // Neither a long name nor a long description pushes Join off screen, or off the name's line.
  for (const name of [LONG_SPARK_NAME, 'Payroll']) {
    await expectJoinBesideName(page, sparkList(page), name);
  }
  for (const name of [LONG_NAME, 'Museum club']) {
    await expectJoinBesideName(page, morePublic(page), name);
  }
});

test('what the filter finds is announced', async ({ page }) => {
  await signIn(page, 'pablo.serra@example.com');
  await answerManyChannels(page);
  await page.goto('/browse');
  await expect(sparkList(page)).toBeVisible();
  // There before anything is typed: screen readers often skip a status that arrives with its text.
  await expect(filterStatus(page)).toHaveText('');

  await findBox(page).fill('payroll');
  await expect(filterStatus(page)).toHaveText('1 Channel matches.');
  // One on the board and one under it.
  await findBox(page).fill('trip');
  await expect(filterStatus(page)).toHaveText('2 Channels match.');

  const nothing = 'z'.repeat(200);
  await findBox(page).fill(nothing);
  await expect(filterStatus(page)).toHaveText(
    `No Channel matches “${nothing}”. Private channels aren’t listed here.`,
  );
  expect(await overflowAround(filterStatus(page))).toEqual({ document: 0, scroller: 0 });

  await findBox(page).fill('');
  await expect(filterStatus(page)).toHaveText('');
});

// Archived channels (#222), which leave the sidebar and the page's other two groups.
test('See Archived channels lists an Archived channel, with no Join, and opens it read-only', async ({
  page,
  browser,
}) => {
  const name = `Old rota ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'laura.gomez@example.com');
  const id = await createPublicChannel(page, name);
  // A JSON body, because the server refuses form-style requests without an Origin.
  const archive = await page.request.put(`/api/channels/${id}/archived`, { data: {} });
  expect(archive.status()).toBe(200);

  // Pablo isn't in it.
  const pablo = await signedInAs(browser, 'pablo.serra@example.com');
  await pablo.goto('/browse');
  await expect(frontDesk(pablo)).toBeVisible();
  await expect(pablo.getByRole('link', { name })).toHaveCount(0);
  await pablo.getByRole('link', { name: 'See Archived channels' }).click();
  await expect(pablo).toHaveURL('/browse?list=archived');
  const archived = pablo.getByRole('list', { name: 'Archived channels' });
  const row = archived.getByRole('listitem').filter({ hasText: name });
  await expect(row).toBeVisible();
  await expect(archived.getByRole('button')).toHaveCount(0);
  const hide = pablo.getByRole('link', { name: 'Hide Archived channels' });
  await expect(hide).toHaveAttribute('aria-expanded', 'true');

  await row.getByRole('link', { name }).click();
  await expect(pablo).toHaveURL(`/channels/${id}`);
  await expect(pablo.getByText(/^Archived: you can read it/)).toBeVisible();
  await expect(pablo.getByRole('button', { name: 'Join' })).toHaveCount(0);

  await pablo.goBack();
  await expect(row).toBeVisible();
  await pablo.goBack();
  await expect(archived).toHaveCount(0);
  await expect(frontDesk(pablo)).toBeVisible();
});
