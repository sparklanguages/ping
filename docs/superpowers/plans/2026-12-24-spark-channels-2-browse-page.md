# Spark channels, PR 2: the Browse channels page. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild Browse channels as a navy board of Spark channels, an A–Z list of the other Public channels, and a box that filters both.

**Architecture:** The page loads every open Public channel once and splits, filters and groups them in the browser with small pure functions. The open list and the filter text live in the URL. Archived channels load only when opened.

**Tech Stack:** React, TanStack Router/Query, Tailwind v4 container queries, Base UI tooltip, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-spark-channels-design.md`

## Global Constraints

- Starts only after PR 1 is merged. New worktree from `origin/master`, on `<issue#>-browse-channels-page`.
- The mock-up is `apps/web/src/design-round/BrowseVariants.tsx` in the worktree `epic-213-review-6d898a`, uncommitted. Copy its look, not its structure or fake data.
- No server change. PR 1 already sends `isSparkChannel` on each row, and asking for no list answers every open Public channel.
- Follow `DESIGN.md`: Spark Orange and the bolt stay with the logo; Tailwind classes only; AA contrast in both themes.
- Copy, exactly:
  - board: "Spark channels", "Chosen by Spark’s Admins for all staff."
  - rest: "More Public channels", "For a class, trip, team or task. Anyone can create one."
  - buttons: "See all {n}, A to Z", "Hide them", "See Archived channels", "Hide Archived channels"
  - box: "Find a Channel"; its × is labelled "Clear"
  - no match: "No Channel matches “{text}”. Private channels aren’t listed here." and a "Clear" button
  - no Spark channels: "No Spark channels yet. An Admin chooses them in a Channel’s settings."

## Corrections after PR 1 merged (24 Dec 2026)

Checked against `30c4406` before starting. The tasks below already include these.

- `features/channel/spark-channel.ts` already holds the board's intro as `SPARK_CHANNEL_CHOSEN_BY`. Reuse it.
- `JoinChannelButton` takes `tone: 'chrome' | 'panel'`, not a boolean, because `DESIGN.md` rules out boolean props that switch a component's mode. `BrowseChannelName` takes a `className`, since names are semibold on the board and smaller in the A–Z list.
- Archived rows keep today's look (icon or lock, name, the description on the line under it, "Joined") but lose the member count, because issue #278 says counts leave the page. Their description always shows, so they have no tooltip.
- `browseChannelsQuery`'s comment says the web app always names a list. That stops being true here, so the comment changes. `router.test.ts` covers `/browse` and gets the filter.
- On a phone the sidebar is the home screen, not beside the page, so the tests reach it through "‹ Channels".
- The main area, not the document, is what scrolls, so the width checks measure it too.
- Playwright counts `sr-only` text as visible, so the tests for a visible description measure its size.
- The server sorts names by byte, which puts lower-case and accented names last. The page sorts them with `localeCompare`, as the sidebar does, so the groups keep that order and not the server's.

## Review Focus

- Clicking "Browse channels" in the sidebar while a filter is on clears the box as well as the URL. (Task 2)
- A touch laptop or tablet is wide but has no hover. Descriptions show under the name there too. (Task 2)
- A Channel named "1st ESO" or "¡Hola!" is grouped under "#", not under its own symbol. (Task 1)
- A failed Join on the navy board shows its message in a colour that can be read there. (Task 2)
- An 80-character name or a 500-character description doesn't push Join off the row or widen the page. (Task 3)

---

### Task 1: Filtering and grouping

**Files:**
- Create: `apps/web/src/lib/fold-text.ts`, `apps/web/src/features/channel/browse-directory.ts`
- Modify: `apps/web/src/components/rich-text/mention-query.ts` (use the shared `foldText`)
- Test: `apps/web/src/features/channel/browse-directory.test.ts`

**Interfaces (produces):**

```ts
/** Lower case, without accents. Moved from mention-query.ts. */
export function foldText(text: string): string;

/** Channels whose name or description contains the text. Empty text keeps them all. */
export function filterChannels(channels: readonly BrowseChannel[], text: string): BrowseChannel[];

/** Groups by the name's first letter, A to Z, with "#" first for anything that isn't A to Z. */
export function groupByLetter(channels: readonly BrowseChannel[]): { letter: string; channels: BrowseChannel[] }[];
```

- [ ] **Step 1: Write the failing tests**

```ts
const channel = (name: string, description = ''): BrowseChannel => ({
  id: name, name, description, visibility: 'public', memberCount: 1, isMember: false, isSparkChannel: false,
});
const names = (channels: BrowseChannel[]) => channels.map((c) => c.name);

it('finds a name or description, ignoring accents and capitals', () => {
  const all = [channel('Càtering'), channel('Exams', 'Cambridge dates'), channel('Social')];
  expect(names(filterChannels(all, ' CATER '))).toEqual(['Càtering']);
  expect(names(filterChannels(all, 'cambridge'))).toEqual(['Exams']);
  expect(filterChannels(all, '  ')).toHaveLength(3);
  expect(filterChannels(all, 'zzz')).toEqual([]);
});

it('does not match across the end of a name and the start of its description', () => {
  expect(filterChannels([channel('Exams', 'Cambridge')], 'exams cam')).toEqual([]);
});

it('groups A to Z, accents with their letter and everything else under #', () => {
  const groups = groupByLetter(['Àlgebra', 'Art', 'bus', '1st ESO', '¡Hola!'].map((n) => channel(n)));
  expect(groups.map((g) => [g.letter, names(g.channels)])).toEqual([
    ['#', ['1st ESO', '¡Hola!']], ['A', ['Àlgebra', 'Art']], ['B', ['bus']],
  ]);
});
```

- [ ] **Step 2: Run and see them fail.** Run: `pnpm exec vitest run --project unit apps/web/src/features/channel/browse-directory.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Within a group, keep the order the server gave.
- [ ] **Step 4: Run it again, plus `pnpm test`,** which covers `mention-query`. Expected: PASS.
- [ ] **Step 5: Commit** "Filter and group Channels for Browse channels"

---

### Task 2: The page

**Files:**
- Modify: `packages/shared/src/channel.ts` and its test (`browseRouteSearch`, and the comment on `browseChannelsQuery`), `apps/web/src/features/channel/{api.ts,BrowseChannelsPage.tsx}`, `apps/web/src/router.tsx` (comment), `apps/web/src/router.test.ts`
- Create in `apps/web/src/features/channel/`: `SparkBoard.tsx`, `MorePublicChannels.tsx`, `ArchivedChannels.tsx`, `ChannelFilter.tsx`, `BrowseChannelName.tsx`, `JoinChannelButton.tsx`
- Test: `e2e/channel.spec.ts`, `e2e/channel-settings.spec.ts`

**Interfaces:**

```ts
// browseRouteSearch: { list?: 'public' | 'archived'; find?: string }. A find that isn't text, or is
//   blank, becomes undefined. It isn't trimmed: a space typed mid-phrase has to survive.
export function useBrowseChannels(): UseQueryResult<BrowseChannel[]>;   // every open Public channel
export function useArchivedChannels(): UseQueryResult<BrowseChannel[]>; // mounted only when opened

SparkBoard({ channels, filtering }: { channels: BrowseChannel[]; filtering: boolean })
MorePublicChannels({ channels, open, filtering }: { channels: BrowseChannel[]; open: boolean; filtering: boolean })
ArchivedChannels({ open }: { open: boolean })
ChannelFilter({ text, onChange }: { text: string; onChange(text: string): void })
BrowseChannelName({ channel, className }: { channel: BrowseChannel; className?: string })
JoinChannelButton({ channel, tone }: { channel: BrowseChannel; tone: 'chrome' | 'panel' }) // or "Joined"
```

Behaviour the names don't settle:

- **URL:** opening or closing a list is a link that adds a history entry, keeps `find`, and doesn't scroll (`resetScroll={false}`). Typing writes `find` with `replace: true`.
- **Box:** it holds its own text so the cursor never jumps, and takes the URL's value whenever that changes for any reason other than its own typing. Fast typing never loses a letter, even when the URL catches up late. Escape and × clear it and keep focus in it; the no-match Clear button moves focus to it.
- **Filtering:** the board shows only its matches and goes when it has none; the "no Spark channels yet" message is only for an unfiltered empty board. More Public channels opens by itself with its button hidden, and goes when it has no matches. Archived channels is hidden. The no-match message appears only when both are empty.
- **More Public channels** is left out when there are none. The open list sits in the page under its heading, grouped by `groupByLetter`.
- **Archived channels:** the same rows as today without the member count: lock on Private ones, the description on the line under the name, "Joined" where it applies, never Join. It has its own loading, error and empty states.
- **Columns:** `@2xl:columns-2 @5xl:columns-3` on both lists, with `break-inside-avoid` on each row or letter.
- **Names:** link to the Channel. With a description, a tooltip opens on hover or keyboard focus after 200 ms, below the name, in popover colours, since the default dark one disappears on the board. Under 768px, or with `pointer-coarse`, the description is one truncated line under the name instead. Elsewhere it stays in the page for screen readers (`sr-only`), because Base UI's tooltip isn't announced. No description: no tooltip and no empty line.
- **Join:** the label is `Join {name}`, as today. A failed Join shows its message on its own line under the row; on the board it uses the chrome text colour.
- **Lists' names** for screen readers: "Spark channels", "More Public channels", "Archived channels". Each letter's list is labelled by its heading, inside a region named "More Public channels".
- **Loading:** a skeleton of the board. **Error:** the message, as today.

- [ ] **Step 1: Write the failing tests**

Shared: `browseRouteSearch` keeps `{ list: 'public', find: 'tour' }` and `find: 'tour '`, and drops `find: '  '` and `find: 3`. Router: `/browse?list=public&find=tour` reads both.

In `e2e/channel.spec.ts`, replace the Browse tests. "Front desk" is a seeded Spark channel and "Teaching" is not. Each runs on laptop and phone:

1. "Spark channels show first, and See all opens the rest": the board has Front desk; Teaching isn't on the page; the button opens `/browse?list=public` with Teaching and "Join Teaching"; the board is still there; Back closes the list and the URL is `/browse`.
2. "typing filters both groups": "teach" gives `?find=teach`, Teaching shown and Front desk gone; "FRONT" shows Front desk; one Back from `/browse?find=…` leaves the page, not one letter. Type with `pressSequentially`, and check the box holds every letter.
3. "a filter survives opening a Channel": filter, open a Channel, go Back; the box and the results are as they were.
4. "Escape, Clear and the sidebar link all clear the filter": each leaves an empty box, `/browse` and Front desk visible. Escape and × keep focus in the box. The sidebar link is clicked beside the page on a laptop, and from the home screen on a phone. Look for × inside the search box's own area, since the no-match message has a "Clear" too.
5. "nothing matches": "zzz" shows the exact message, and its Clear button brings the lists back.
6. "a description shows on keyboard focus" (laptop) and "under the name" (phone), using Front desk's seeded description. On a laptop, check the tooltip itself (`[data-slot="tooltip-content"]`). "Under the name" means a line of real size, more than 10px tall and wide, and no visible tooltip. A third case: a 1180px-wide context with `isMobile` and `hasTouch` (a touch tablet) shows the line too.
7. "joining works from both groups": create one Spark channel (as Marta) and one plain Public channel through the API, with names unique to the run; as Pablo, join each; each shows "Joined" and appears in the sidebar's list (on a phone, on the home screen).
8. "a failed Join on the board says why": answer the join request with a 403 through `page.route`; the message is visible.
9. The Archived test, with "See Archived channels" as a link at the bottom of the page and the same checks as today.

- [ ] **Step 2: Run and see them fail.** Run: `pnpm test` and `pnpm test:e2e e2e/channel.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the files above. Delete what the old page leaves unused; `pnpm knip` finds it.
- [ ] **Step 4: Run.** `pnpm typecheck`, `pnpm test`, `pnpm knip`, `pnpm test:e2e e2e/channel.spec.ts e2e/channel-settings.spec.ts`. Expected: PASS.
- [ ] **Step 5: Commit** "Put Spark channels on a board on Browse channels"

---

### Task 3: Many Channels, the docs and the PR

**Files:** `e2e/channel.spec.ts`, `docs/spec/screens.md`, `DESIGN.md`, `docs/testing.md` (smoke suite line)

- [ ] **Step 1: Write the test with 80 Channels**

Answer `GET /api/channels/browse` through `page.route` with 30 Spark and 50 other Channels, including one 80-character name with no spaces and one 500-character description. On a laptop at 1440×900 all 30 Spark names are in the viewport. On both sizes, with the rest open, `document.documentElement.scrollWidth` is no more than its `clientWidth`, the same holds for the page's nearest scrolling ancestor, and the long-named Channel's Join is inside the viewport's width.

- [ ] **Step 2: Run it.** `pnpm test:e2e e2e/channel.spec.ts -g "80 Channels"`. Expected: PASS. If it fails, fix the page, not the test.

- [ ] **Step 3: Update the docs**

- `screens.md` › Browse channels: the board, the A–Z list, the filter, descriptions, Archived channels and the URL.
- `DESIGN.md`: the Spark board (chrome colours inside the work surface, only on Browse channels) and the light tooltip (popover colours, for text over the chrome).

- [ ] **Step 4: Look at it** in `ping-dev`, laptop and phone, light and dark: at rest, filtered, no match, both lists open, a tooltip, and the loading state. Compare it with the mock-up. Check that text on the board, its muted text and its Join borders meet AA in both themes.

- [ ] **Step 5: Run the full suites.** `pnpm check` and `pnpm test:e2e`. Expected: PASS.

- [ ] **Step 6: Commit** "Describe the new Browse channels page", then open the PR as `CLAUDE.md` says, with laptop and phone screenshots.

[#131](https://github.com/sparklanguages/ping/issues/131) will add an Admin-only "See Private channels" beside "See Archived channels". Nothing is built for it here.
