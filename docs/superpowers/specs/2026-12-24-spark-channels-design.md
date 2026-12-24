# Spark channels and the Browse channels page

Status: approved by Patrick on 24 Dec 2026. Follows epic [#216](https://github.com/sparklanguages/ping/issues/216).

## Why

Doug wants the Channels he and Inge consider the main ones to be easy to find, join and use, and not to get lost among the many narrow Channels any Staff member can create (one per class, one per school trip). Today's design falls short in three ways:

- "Communal" and "Local" are vague. They don't say that someone chose these Channels for the whole company.
- Any Channel admin can make their own Channel Communal, so the list isn't really a choice made by Admins.
- On Browse channels, both kinds look the same, and there is no way to filter a long list.

## Goals

- One named kind of Public channel, the **Spark channel**, that Admins choose.
- A Browse channels page where Spark channels stand out at once and 30 fit on one laptop screen.
- Finding any Public channel by typing part of its name or description.

**Not goals:** who can find, read or join a Public channel doesn't change. Asking to join (#128) and Admins finding Private channels (#131) stay separate.

**Would make this a failure:** the page opening on a wall of narrow Channels, or a Channel getting onto the Spark list without an Admin choosing it.

## Approaches

| | Trade-off |
|---|---|
| **A. Two PRs: name and rule, then the page (chosen by Patrick)** | The permission change gets its own small review. Today's page shows the new name for a short while |
| B. One PR | One release, but a database permission change sits inside a large redesign |
| C. Page first | The design ships sooner, but "Chosen by Spark's Admins" wouldn't be true yet |

## Decided by Patrick (23 and 24 Dec 2026)

- The name is **Spark channel**. Every other Public channel is just a Public channel, with no name of its own. "Communal" and "Local" go.
- **Only Admins** decide which Channels are Spark channels. This replaces the rule Doug agreed on 17 Dec, that a Channel admin could too.
- The page is the **Noticeboard** layout below, and descriptions show **on hovering over the Channel name**.
- Two PRs, in the order above.

## PR 1: the name and the Admin-only rule

### Rules

| Who | Can do |
|---|---|
| Admin | Make any Public channel a Spark channel, or stop it being one, whether or not they are in it. They can also choose it when creating a Public channel |
| Channel admin who isn't an Admin | See that their Channel is a Spark channel. They can't change it |
| Anyone else | The same: see it, not change it |

- The setting can't change in an Archived channel. A Private channel is never a Spark channel, and one that turns Private stops being one. Both are as today.
- Changes go in the audit log only. No System thread, no Pings. As today.
- **Existing choices carry over:** Communal channels become Spark channels. Local ones become plain Public channels.
- A Channel admin can still rename, archive or make Private a Spark channel, because those rules aren't changing.

### On screen

- **Channel settings, for an Admin:** a tick box, "Spark channel", with the hint "Shown first on Browse channels, for all staff." An Admin who isn't Channel admin can change only this, as today.
- **Channel settings, for everyone else:** a read-only line, "Spark channel: chosen by Spark's Admins for all staff", only when it is one.
- **Create channel:** the same tick box, for Admins only and only while Public is chosen. Nobody else gets an extra choice.
- **Browse channels:** same layout as today with new words: "Spark channels", "More Public channels" and "Archived channels".

### Server and database

- A new migration replaces the bodies of two functions and adds no column:
  - `set_channel_communal` acts only for an active Admin. For anyone else it returns false and changes nothing.
  - The four-argument `create_channel` sets the flag only when the actor is an Admin. For anyone else it still creates the Channel, as a plain Public one.
- Both keep working with the previous release's code, which runs against the new schema during a deploy: nothing fails, and a Channel admin's choice is ignored.
- In the new code, the permission rule in `permissions/channel.ts` refuses with a message anyone but an Admin who sends the setting.
- In TypeScript, `publicKind` becomes `isSparkChannel: boolean`, and `can.setPublicKind` becomes `can.setSparkChannel`.
- `GET /api/channels/browse` takes `spark`, `public` or `archived`. It still accepts `communal` and `local`, for tabs left open across the release. No list still answers every Public channel that isn't Archived.
- The web page's old address `/browse?list=local` opens the default page.
- The audit log gets `channel_made_spark` and `channel_unmade_spark`. Existing rows keep the old kinds.
- **The column `is_communal` and the function `set_channel_communal` keep their names for now.** Renaming them needs a later release, tracked as its own issue.

**Permission changes** to list in the PR: Channel admins lose the setting, in the route, the permission matrix and the database functions. No RLS policy and no catalog-guard allowlist entry changes.

## PR 2: the Browse channels page

The working mock-up is on the local branch `claude/browse-channels-design-round`, with 80 sample Channels. It is a reference, not code to merge.

```
Browse channels                                  [ Find a Channel      ]
┌──────────────────────── navy board ────────────────────────────────┐
│ Spark channels                                                     │
│ Chosen by Spark's Admins for all staff.                            │
│ Academy teaching  ✓ Joined │ Families         [Join] │ Policies    │
│ Admissions          [Join] │ Front desk     ✓ Joined │ Rooms …     │
└────────────────────────────────────────────────────────────────────┘
More Public channels                                [ See all 50, A to Z ]
For a class, trip, team or task. Anyone can create one.

See Archived channels
```

- **Board:** every Spark channel by name, in two columns on a laptop and one on a phone. (It was three at first; Patrick chose two after seeing real names cut short on staging.) Each has its name and Join, or "Joined".
- **Descriptions:** a tooltip on hovering over the name or reaching it with the keyboard, in both lists. A phone or a touch tablet has no hover, so there the description is one line under the name. No description, no tooltip.
- **More Public channels:** closed at first. The button opens them on the same page, grouped by first letter, with Join.
- **Archived channels:** a link that opens the same list as today, with no Join and a lock on Private ones. Who sees what doesn't change.
- **The open list is in the URL** (`?list=public` or `?list=archived`), so Back closes it. One is open at a time.

**Filtering**

- Typing narrows both groups at once by name and description, ignoring accents and capitals. Spark channels come first, then matches under "More Public channels", which open by themselves.
- Archived channels aren't included. The main search bar finds those.
- Escape or the × clears it. The text is kept in the URL without adding a Back step per letter, so coming back from a Channel returns to the same results.
- With no match: "No Channel matches "zzz". Private channels aren't listed here." and a Clear button.

**Other states**

- No Spark channels yet: the board says "No Spark channels yet. An Admin chooses them in a Channel's settings."
- No other Public channels: that section is left out.
- Loading shows a skeleton of the board. An error shows its message, as today.

**Data:** the page asks for every Public channel once, with whether each is a Spark channel, and filters in the browser. Archived channels load only when opened, so their link shows no count (the mock-up does). The API still answers the older list names.

**Design system:** the navy board uses the existing chrome colours, in light and dark. It is new inside the work surface, so `DESIGN.md` records it, along with the light tooltip. Spark Orange and the bolt aren't used: they belong to the logo.

## Docs and tests

- **PR 1:** `GLOSSARY.md` (add Spark channel; remove Communal and Local; update Admin, Public channel and Private channel), `product.md`, `permissions.md`, `screens.md`, `data-model.md`, `docs/testing.md` (seed data) and ADR 0015's Browse row. RLS suite, permission matrix, and settings and create tests: an Admin in and outside the Channel, a Channel admin refused, and both functions called directly by a Channel admin.
- **PR 2:** `screens.md` › Browse channels and `DESIGN.md`. Playwright on laptop and phone: filter, clear, no match, open the A–Z list and go Back, join from both groups, description by keyboard focus. A check with 80 Channels, in light and dark.

## Before and after release

- **Before PR 1 is promoted:** tell Doug that only Admins choose Spark channels, because it changes what he agreed.
- **After:** an Admin checks the Spark channels, since production already has Communal and any Channel admin could have set it.

## My calls, for Patrick to check

1. Member counts leave the page, as in the mock-up. They still show in the Channel.
2. On a phone, descriptions sit under the name.
3. Filtering leaves out Archived channels.
4. A Channel admin can still archive a Spark channel or make it Private, which takes it off the board.
5. The database names wait for a later release.

## Left to the builder

Component structure, the skeleton's exact shape, the tooltip delay, and the wording of refusal messages.
