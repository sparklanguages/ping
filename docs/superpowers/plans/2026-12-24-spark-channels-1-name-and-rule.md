# Spark channels, PR 1: name and Admin-only rule. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace "Communal" and "Local" with "Spark channel", and let only Admins choose which Public channels are Spark channels.

**Architecture:** The app changes first (shared types, permission rule, routes, dialogs), then the database functions enforce the same rule underneath it. The column `is_communal` and the function `set_channel_communal` keep their names. Browse channels keeps today's layout with new words.

**Tech Stack:** TypeScript, Zod, Hono, Drizzle, Postgres RLS, React, TanStack Router/Query/Form, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-spark-channels-design.md`

## Global Constraints

- Work in a new worktree from `origin/master`, on `<issue#>-spark-channel-rule`. Copy the spec and both plans in with the first commit. Never build on `claude/browse-channels-design-round`.
- Needs `pnpm db:up`. Never edit a migration that is on `origin/master`; `0032_communal_channels.sql` is.
- The migration must work with the previous release's code.
- Staff never see "Communal" or "Local". A Public channel that isn't a Spark channel has no name of its own.
- Copy, exactly:
  - tick box: "Spark channel", hint "Shown first on Browse channels, for all staff."
  - read-only line: "Spark channel", then "Chosen by Spark’s Admins for all staff."
  - `SPARK_IS_PUBLIC_MESSAGE`: "Only a Public channel can be a Spark channel."
  - `ONLY_ADMINS_CHOOSE_SPARK_MESSAGE`: "Only Admins choose which Channels are Spark channels."
- Terms follow `GLOSSARY.md`. Commit messages are plain sentences, as in `git log`.
- Run a single integration file with `pnpm exec vitest run --project integration <path>`.

## Review Focus

- A Channel admin's tab left open across the release still sends `publicKind`. Their save must work, and the old field is ignored. (Task 1)
- A Channel admin who isn't an Admin renames their Spark channel. It stays a Spark channel. (Task 1)
- An Admin ticks the box while creating, then switches to Private. The Private channel is created without an error. (Task 1)
- A bookmark of `/browse?list=local` opens the default page, not an error. (Task 2)
- The previous release's server calls `create_channel(..., true)` for someone who isn't an Admin. The Channel is still created, as a plain Public one. (Task 3)

---

### Task 1: The setting, for Admins only

**Files:**
- Modify: `packages/shared/src/channel.ts`, `packages/shared/src/index.ts`
- Modify: `apps/server/src/permissions/channel.ts`, `apps/server/src/features/channel/{routes,queries}.ts`, `apps/server/src/db/schema.ts` (audit kinds), `apps/server/src/system-actions/{create-channel,index}.ts`
- Rename: `apps/server/src/system-actions/set-public-kind.ts` to `set-spark-channel.ts`
- Modify: `apps/web/src/features/channel/{ChannelSettingsDialog,CreateChannelDialog}.tsx`, `apps/web/src/components/{form,AppShell}.tsx`
- Delete: `apps/web/src/features/channel/PublicKindChoices.tsx`
- Test: `packages/shared/src/channel.test.ts`, `apps/server/src/permissions/channel.test.ts`, `apps/server/src/features/channel/{routes,settings-routes,archive-routes}.int.test.ts`, `apps/server/src/test/permission-matrix/matrix.ts`, `e2e/channel-settings.spec.ts`

**Interfaces (produces):**

```ts
// packages/shared: PublicKind and ONLY_PUBLIC_HAS_KIND_MESSAGE go.
export const SPARK_IS_PUBLIC_MESSAGE: string;
// createChannelBody and updateChannelBody: publicKind becomes isSparkChannel?: boolean.
// Both refuse visibility 'private' together with isSparkChannel true, on path ['isSparkChannel'].
// ChannelView: publicKind becomes isSparkChannel: boolean (false for a Private channel);
//   can.setPublicKind becomes can.setSparkChannel.
// BrowseChannel also picks isSparkChannel, so PR 2's page works against this release's server.

// apps/server
export const ONLY_ADMINS_CHOOSE_SPARK_MESSAGE: string; // permissions/channel.ts
export function canCreateChannel(actor: Actor, input: { isSparkChannel?: boolean }): Decision;
export function requireCanCreateChannel(actor: Actor, input: { isSparkChannel?: boolean }): void;
export function setSparkChannel(tx: Tx, channelId: string, isSparkChannel: boolean): Promise<boolean>;
export function recordSparkChannelChange(ctx: ActorTx, channelId: string, isSparkChannel: boolean): Promise<void>;
// Audit kinds gain 'channel_made_spark' and 'channel_unmade_spark'. The two old kinds stay,
// commented as written only before this change.

// apps/web: CheckboxField gains hint?: ReactNode, tied to the box with aria-describedby.
```

**The rule**, in `canChangeChannelSettings`, in this order after the read and Archived checks:

1. Private to Public: refused, as today.
2. Private channel and `isSparkChannel` present: `SPARK_IS_PUBLIC_MESSAGE`.
3. `isSparkChannel` present and the actor isn't an Admin: `ONLY_ADMINS_CHOOSE_SPARK_MESSAGE`. The whole request is refused, other settings included.
4. Channel admin: allowed.
5. Anything other than `isSparkChannel` present: "Only Channel admins change this Channel’s settings."
6. An Admin changing only this: allowed. Anything else, an empty change included, is refused with the step 5 message, so the function never allows by falling through.

`canCreateChannel` refuses only `isSparkChannel: true` from someone who isn't an Admin, with the same message.

- [ ] **Step 1: Rewrite the unit tests**

In `channel.test.ts` (permissions), replace the "for Communal or Local" block:

```ts
it.each([
  ['a company Admin who isn’t in the Channel', admin, outsider],
  ['a company Admin who is a plain member', admin, { ...outsider, isMember: true }],
  ['a company Admin who is its Channel admin', admin, channelAdmin],
])('allows %s, both ways', (_name, actor, channel) => {
  for (const isSparkChannel of [true, false])
    expect(canChangeChannelSettings(actor, channel, { isSparkChannel })).toEqual(allow());
});

it.each([
  ['a non-member', outsider],
  ['a plain member', { ...outsider, isMember: true }],
  ['its Channel admin', channelAdmin],
])('refuses %s who isn’t an Admin', (_name, channel) => {
  for (const change of [{ isSparkChannel: true }, { isSparkChannel: false }, { isSparkChannel: true, name: 'Ops' }])
    expect(canChangeChannelSettings(member, channel, change)).toEqual(
      deny({ kind: 'refused', message: ONLY_ADMINS_CHOOSE_SPARK_MESSAGE }),
    );
});
```

Keep the existing cases for other settings, Private, hidden and Archived with the new field; the Archived cases use only an Admin. The Private refusal must use an Admin who is a member. In `channelActions`, `setSparkChannel` is `false` for a Channel admin who isn't an Admin and `true` for an Admin on an open Public channel. For `canCreateChannel`: a Member with `{}` or `false` is allowed, with `true` refused; an Admin with `true` is allowed.

In the shared tests: `true` and `false` parse; Private with `true` fails with `SPARK_IS_PUBLIC_MESSAGE`; Private with `false` parses; and:

```ts
it('ignores the field older tabs still send', () => {
  expect(createChannelBody.parse({ name: 'Ops', visibility: 'public', publicKind: 'local' })).toEqual({
    name: 'Ops', description: '', visibility: 'public',
  });
});
```

- [ ] **Step 2: Rewrite the route tests and the matrix**

- `settings-routes.int.test.ts`: an Admin outside the Channel, and an Admin who is its Channel admin, switch it on and off. The audit rows are `channel_made_spark` then `channel_unmade_spark`, with 0 Threads and 0 Pings. Setting the value it already has records nothing.
- Same file, new: a Channel admin who isn't an Admin gets 403 with `ONLY_ADMINS_CHOOSE_SPARK_MESSAGE` for `{ name: 'Renamed', isSparkChannel: false }`, and the name is unchanged.
- Same file, new: that Channel admin sends `{ name: 'Class', publicKind: 'local' }` for a Spark channel and gets 200, `name: 'Class'`, `isSparkChannel: true`, and no audit row.
- Same file: a Spark channel turned Private answers `isSparkChannel: false`.
- `routes.int.test.ts`: an Admin creates a Spark channel (201, `isSparkChannel: true`); a Member asking for one gets 403; a Member leaving it out gets a plain Public channel. Each browse row carries `isSparkChannel`.
- `matrix.ts`: "make a … channel a Spark channel" allows only Admins on a Public one. The "and rename it" row is 403 for everyone, because no matrix actor is both Admin and Channel admin; `settings-routes.int.test.ts` covers that person changing both at once (200). Add "create a Spark channel": Admins 201, other active Staff members 403.

- [ ] **Step 3: Run them and see them fail**

Run: `pnpm test` and `pnpm exec vitest run --project integration apps/server/src/features/channel apps/server/src/test/permission-matrix`
Expected: FAIL on the new field and messages.

- [ ] **Step 4: Implement the shared and server side**

The PATCH route calls `setSparkChannel` when `isSparkChannel !== undefined`; a plain truthiness check would ignore `false`. `createChannel` passes `input.isSparkChannel ?? false`.

- [ ] **Step 5: Implement the dialogs**

- Settings: the tick box replaces the radio cards wherever `can.setSparkChannel` shows them. It is still sent only once touched. Compare it with `undefined`, never by truthiness: an Admin outside the Channel who unticks the box must save, not just close the dialog. A Channel admin who isn't an Admin sees the read-only line, below the editable settings, only when `isSparkChannel`. The read-only view shows the same line. The Admin-only description reads "As an Admin you can choose whether it’s a Spark channel. Only its Channel admins can change the rest."
- Create: show the tick box to an Admin while Public is chosen. A feature can't import another feature, so `AppShell`, which already calls `useCurrentStaffMember()`, passes `canChooseSpark={me.data?.role === 'admin'}` to the dialog. Choosing Private sets it back to `false`. For anyone else the field isn't sent, so leave it out at submit.

- [ ] **Step 6: Update `e2e/channel-settings.spec.ts`**

- "an Admin makes a Channel they aren’t in a Spark channel": Pablo creates it and sees no "Spark channel" tick box. Marta ticks it in settings and saves, then unticks it, saves, and sees it unticked on reopening; she ticks it again. Pablo's settings then show "Chosen by Spark’s Admins for all staff." and no tick box; he renames the Channel and it stays a Spark channel.
- "an Admin creates a Spark channel": Marta ticks the box, chooses Private (box gone), then Public (box unticked).
- "settings left open while the Channel turns Private" now runs as Marta, because Pablo no longer has the setting. Same for the test where an Admin loses the Channel admin role, with the tick box.
- Leave checks that open `/browse` for Task 2, which owns those words.

- [ ] **Step 7: Run everything this touches**

Run: `pnpm typecheck`, `pnpm test`, the Step 3 integration command, and `pnpm test:e2e e2e/channel-settings.spec.ts`
Expected: PASS.

- [ ] **Step 8: Commit** "Let only Admins choose Spark channels"

---

### Task 2: Browse channels in the new words

**Files:**
- Modify: `packages/shared/src/channel.ts`, `apps/server/src/features/channel/queries.ts`, `apps/web/src/features/channel/{BrowseChannelsPage.tsx,api.ts}`, `apps/web/src/router.tsx` (comment)
- Test: `packages/shared/src/channel.test.ts`, `apps/server/src/features/channel/routes.int.test.ts`, `apps/server/src/features/shared-thread/routes.int.test.ts`, `apps/server/src/test/permission-matrix/matrix.ts`, `e2e/{channel,channel-settings}.spec.ts`

**Interfaces (produces):**

```ts
export type BrowseList = 'spark' | 'public' | 'archived';
// browseChannelsQuery: list?: BrowseList. Also accepts 'communal' (read as 'spark') and 'local'
//   (read as 'public'), for tabs left open across the release. Use a union with a transform, not
//   z.preprocess, so the typed client keeps its input type.
// browseRouteSearch: list?: 'public' | 'archived'; anything else becomes undefined.
```

- [ ] **Step 1: Write the failing tests**

```ts
it.each([['communal', 'spark'], ['local', 'public'], ['spark', 'spark'], ['public', 'public']])(
  'reads the list %s as %s', (sent, list) => {
    expect(browseChannelsQuery.parse({ list: sent })).toEqual({ list });
  });
it.each(['local', 'communal', 'nonsense'])('opens the default page for ?list=%s', (list) => {
  expect(browseRouteSearch.parse({ list })).toEqual({ list: undefined });
});
```

An unknown API list fails with "Choose Spark, Public or Archived channels." In `routes.int.test.ts`, `?list=spark` and `?list=communal` answer the same rows, and so do `?list=public` and `?list=local`. No list still answers every open Public channel. The shared-thread test asks for all four names. `BROWSE_LIST_NAME` in the matrix becomes Spark, Public and Archived.

- [ ] **Step 2: Run them and see them fail.** Run: `pnpm test` and the channel and shared-thread integration files. Expected: FAIL.

- [ ] **Step 3: Implement.** Page copy:

| list | name | intro | empty | button |
|---|---|---|---|---|
| none (`spark`) | Spark channels | Chosen by Spark’s Admins for all staff. Join one to see it in your sidebar. | No Spark channels yet. An Admin chooses them in a Channel’s settings. | See Spark channels |
| `public` | More Public channels | For a class, trip, team or task. Join one to see it in your sidebar. | No other Public channels yet. Create one from the sidebar. | See more Public channels |
| `archived` | Archived channels | as today | as today | See Archived channels |

- [ ] **Step 4: Update the Playwright tests.** Same journeys, new names and `/browse?list=public`. Add: `/browse?list=local` shows the Spark channels list.

- [ ] **Step 5: Run.** `pnpm typecheck`, `pnpm test`, the integration files above, `pnpm test:e2e e2e/channel.spec.ts e2e/channel-settings.spec.ts`. Expected: PASS.

- [ ] **Step 6: Commit** "Call them Spark channels on Browse channels"

---

### Task 3: The same rule in the database

**Files:**
- Create: `apps/server/src/db/migrations/0034_spark_channels.sql` (next free number; check `origin/master` first)
- Modify: `apps/server/src/test/catalog.ts` (comment only), `apps/server/src/db/{seed,test-support}.ts`, and every test that calls `insertChannel({ communal })`
- Test: `apps/server/src/test/rls/{set-channel-communal,channel,make-channel-private}.int.test.ts`

**Interfaces:** no signature changes. `insertChannel({ communal })` and the seed's `communal` become `spark`. SQL names stay.

- [ ] **Step 1: Write the failing RLS tests**

`set_channel_communal`: an Admin, in or outside the Channel, switches it on and off. New case:

```ts
it('does nothing for a Channel admin who isn’t an Admin, either way', async () => {
  const actor = await createStaffMember();
  const members = [{ staffId: actor.id, channelAdmin: true }];
  const plain = await insertChannel({ members });
  const spark = await insertChannel({ spark: true, members });
  await asPingApp(actor.id, async (query) => {
    expect(await setCommunal(query, plain.id, true)).toBe(false);
    expect(await setCommunal(query, spark.id, false)).toBe(false);
    expect(await isCommunal(query, plain.id)).toBe(false);
    expect(await isCommunal(query, spark.id)).toBe(true);
  });
});
```

`create_channel` with four arguments:
- Admin, `true`: `is_communal` is true.
- Member, `true`: the Channel is created with `is_communal` false, and the Member is its Channel admin.
- Member, Private and `true`: a Private channel is created, `is_communal` false.
- Admin, Private and `true`: still refused by `channel_communal_is_public`.

The three-argument form is unchanged.

- [ ] **Step 2: Run them and see them fail.** Run: `pnpm exec vitest run --project integration apps/server/src/test/rls`. Expected: FAIL on the Member cases.

- [ ] **Step 3: Write the migration**

Create it with `pnpm --filter @ping/server db:generate --custom --name spark_channels`. Copy both full definitions from `0032` as `CREATE OR REPLACE FUNCTION`: parameter names, `SECURITY DEFINER` and `SET search_path` included, because replacing resets any attribute left out. Replacing keeps the grants. Change only:

```sql
-- set_channel_communal: the guard
IF NOT public.current_staff_is_admin() THEN
  RETURN false;
END IF;

-- create_channel, four arguments: the inserted value
VALUES (channel_name, channel_description, channel_visibility,
        communal AND public.current_staff_is_admin(), actor)
```

The header comment says what changed and why, that the SQL keeps the name `communal` until a later release, and that the previous release's code keeps working.

- [ ] **Step 4: Run.** `pnpm test:int`, which migrates databases of its own. Don't run `pnpm db:migrate`: the `ping` database is shared by every worktree, and an unmerged migration there can make another branch's be skipped. Expected: PASS, catalog guard included, with no change to its allowlists.

- [ ] **Step 5: Commit** "Refuse Spark channel changes from non-Admins in the database too"

---

### Task 4: Glossary, specs and the PR

**Files:** `GLOSSARY.md`, `docs/spec/{product,permissions,screens,data-model}.md`, `docs/adr/0015-access-to-private-channels-from-outside.md`, `docs/testing.md`

- [ ] **Step 1: Update the docs**

- `GLOSSARY.md`: remove Communal channel and Local channel. Add **Spark channel**: "A Public channel that Admins have chosen for all staff. Browse channels shows Spark channels first. Any Staff member can find, view and join it, like any Public channel. _Avoid_: Communal channel, official channel, main channel, global channel". Update Admin, Public channel and Private channel to match.
- `product.md`: Channels, "What company Admins can do", Archive and the audit log.
- `permissions.md`: the Channel action row (Admin only, member or not), and both system functions.
- `screens.md`: Browse channels (today's layout, new words), Channel settings and Create channel.
- `data-model.md`: `is_communal` marks a Spark channel, and the name is kept until a later release; the new audit kinds.
- ADR 0015's Browse row and the seed description in `docs/testing.md`.

- [ ] **Step 2: Check nothing was missed**

Run: `git grep -n -i "communal\|publicKind\|local channel" -- . ':!apps/server/src/db/migrations' ':!docs/superpowers'`
Expected: only `is_communal`, `isCommunal`, `set_channel_communal`, the constraint, the SQL parameter, the two old audit kinds, the old API list names, the test that sends `publicKind`, and the notes explaining them.

- [ ] **Step 3: Run the full suites.** `pnpm check` and `pnpm test:e2e`. Expected: PASS.

- [ ] **Step 4: Check in the browser** with `ping-dev`, on a database of its own, laptop and phone, light and dark: settings as an Admin, as a Channel admin and as another Staff member; Create channel as an Admin and as a Member; the three Browse lists.

- [ ] **Step 5: Commit** "Describe Spark channels in the glossary and specs", then open the PR as `CLAUDE.md` says.

Under **Permission changes**, list: Channel admins who aren't Admins can no longer change this setting, in the route, the matrix, `set_channel_communal` and `create_channel`. No RLS policy or catalog-guard allowlist changed.

Under release notes, list: tell Doug before promoting, because this replaces what he agreed on 17 Dec; afterwards an Admin checks the Spark channels, since a Channel admin may have marked some Communal.

The later rename of `is_communal` and `set_channel_communal` needs its own issue.
