# Two ways into a Private channel from outside, each with its own policies

**Status:** accepted, and both are built: Shared Threads (#221) and the Admin view (#131). Amended on 27 December 2026 for the Admin view: see [the amendment](#amendment-2026-12-27-the-admin-view).

Until now "Private means private" had no exception ([ADR 0004](0004-rls-roles-and-staff-member-table.md)). Two changes add one each:

- **Shared Threads in Private channels** ([#221](https://github.com/sparklanguages/ping/issues/221)): someone who takes part in a Thread brings in a Staff member from outside the Channel.
- **Admins reading Private channels** ([#131](https://github.com/sparklanguages/ping/issues/131)): a company Admin looks in, on purpose and on the record.

A leaked Private channel is the worst failure Ping can have ([ADR 0002](0002-two-layer-permissions.md)). So both are settled here before either is built. #221 is built first, then #131, one at a time and never alongside another slice that changes RLS.

## What each one gives

| | Someone a Thread is shared with | An Admin who isn't a member |
| --- | --- | --- |
| The Channel's name, description and members | Yes | Yes, in Browse's "See Private channels" list and once they open it |
| Threads | Only those shared with them | All, once they open the Channel |
| Writing | In those Threads, as in a Public channel | Nothing. They press "Make me Channel admin" first |
| Pings | For those Threads | None |
| Search | Those Threads, never the Channel itself | Nothing |
| Members can tell | Yes, the Thread's header shows them | No |

Someone who is both an Admin and has the Thread shared with them uses the share in that Thread.

## Decision

### Row-level security

- **The visibility rule stays as it is.** Every existing policy that applies it keeps its expression. Each exception is a separate permissive policy next to it, `TO ping_app` only. Postgres combines permissive policies with OR, so each exception can be read, tested and dropped alone.
- **One helper per exception, used by one policy per table.** The helpers are `SECURITY DEFINER` with a pinned `search_path`, check that the Staff member is active, and are called once per statement ([ADR 0005](0005-channel-membership-write-policy.md)). A policy on `channel` that read `thread_share` directly would recurse, because the policy on `thread_share` reads `channel`.
- **`ping_reader` stays out because no new policy names it.** It keeps the visibility rule and nothing else, so `pnpm thread:read` reaches neither exception, even when its Staff member is an Admin or has a Private channel's Thread shared with them. `channel_select` and `attachment_visible` serve `ping_reader` too, so they must never be widened. It can't execute the new helpers. The catalog guard already fails on both.

**Shared Threads.** Two helpers return the acting Staff member's live shares in Private channels: the Thread IDs, and the Channel IDs. A share is live when they aren't a member of the Channel and it isn't Archived.

| Table | What the share adds |
| --- | --- |
| `channel`, `channel_member` | Read, by Channel ID |
| `thread` | Read and update, by Thread ID. Delete only as its author. Never insert |
| `thread_response`, `reaction`, `mention`, `attachment` | Read, and the same writes as in a Public channel's Shared Thread. A row that names only a Thread Response finds its Thread through `thread_response` |
| `ping`, `saved_thread`, `saved_thread_response` | Their own rows for that Thread |
| `thread_share` | Read every row of that Thread. Remove their own, those they added, and any on a Thread they started |

- **Adding someone:** `thread_share`'s insert policy gains a Private channel branch, for a member or someone with a live share in that Thread. It has no branch for adding yourself, and none for a company Admin who isn't a member.
- **Mentioning without adding** saves the Mention and Pings nobody. `mention_insert_active_staff` replaces `mention_insert_readable_staff` and accepts any active Staff member in every Channel. A Mention never gives access. `fan_out_pings` and `ping_newly_shared` decide who hears: members, and people with a live share.

**Admins.** The exception is read-only, and it is off until the request opens one Channel.

- **`open_private_channel`** is a new system function. For an active Admin who isn't a member, it records the opening in `audit_event` and sets `app.opened_channel_id` for that transaction only.
- **The helper returns that Channel's ID** only if the acting Staff member is an active Admin and has a record of opening that Channel in the last 24 hours. So a stray `set_config` opens nothing for a Member, and nothing unrecorded for an Admin. A restrictive policy on `audit_event` means only `open_private_channel` can write that record.
- **The policies are `FOR SELECT` only,** on `channel`, `channel_member`, `thread`, `thread_response`, `reaction`, `mention`, `thread_share` and attached `attachment` rows. `ping`, `saved_thread` and `saved_thread_response` get none.
- **`pending_file_deletion_insert` must stay narrower than reading.** It accepts only a file the Staff member removed, or one on a Thread they may delete, and for a company Admin's Threads it names the Channels they can read as a member or because they're Public. A read-only exception on `attachment` must not widen it.
- **The "See Private channels" list is its own system function,** returning each Private channel's name and members to an active Admin. It opens nothing, so the policies never need an "all Private channels" case.
- **`admin_set_channel_admin`** is extended to Private channels, for the acting Admin only, and works while the Channel is Archived. There it writes the audit records itself, so nobody steps in without one ([amendment](#amendment-2026-12-27-the-admin-view)).

### Permissions module

- **`canReadChannel` isn't widened.** Archiving, editing, deleting, unsharing and removing Attachments as a company Admin all start from it, so widening it would hand Admins those too. Reading one shared Thread, and viewing a Channel as an Admin, become decisions of their own.
- **Seeing a Channel no longer means reading its Threads.** Someone with a shared Thread can open the Channel page. It lists only the Threads shared with them, and any other Thread there answers 404.
- **Editing and deleting other people's posts as a company Admin** in a Private channel takes membership.

### Lists

Being able to read a row no longer means it belongs in a list. Each of these says what it wants, in its own query:

| List | Private channels it includes |
| --- | --- |
| Sidebar | Ones you're a member of (already explicit) |
| Browse channels | None in the Spark channels and More Public channels lists (already explicit). In the Archived list, Archived ones you're a member of (#222). "See Private channels" is separate |
| Search, Channels | Ones you're a member of |
| Search, Threads | Ones you're a member of, and Threads shared with you |
| Shared Threads | Threads shared with you. Its query says "Public" today |
| Pings, Saved | Your own rows, for Threads you're a member for or that are shared with you |
| @ picker | Every active Staff member, saying who is outside |

**Live updates** check the event's Thread as well as its Channel. Otherwise someone with one shared Thread would receive the IDs of the others. An Admin viewing a Channel gets no live updates from it, because nothing opens the Channel for the stream. They reload to see what's new.

### Losing access

- **Unsharing ends reading at once,** and drops the person's Ping and Saved row for that Thread.
- **Leaving, or being removed from, the Channel brings an earlier share back,** as in a Public channel. Their Pings and Saved Threads go, except for Threads still shared with them.
- **`clean_up_lost_access` changes for that.** Today it deletes every non-member's shares, Pings and Saved Threads in a Private channel. Unchanged, one member leaving would end everyone else's shares. It will stop deleting shares, and will keep the Ping and Saved rows of Threads shared with their owner.
- **`make_channel_private` deletes the Channel's shares instead,** members' unused ones included. Someone who added themself while the Channel was Public must not get back in after it turned Private. #221's migration also deletes the shares that Private channels hold today, for the same reason.
- **Archiving hides the share.** In a Private channel the share is the only way in, so the person can't read the Thread until the Channel is unarchived.
- **Deactivating** someone hides their shares, and reactivating brings them back.

### Audit log

- **An Admin opening a Private channel** is recorded once per Admin and Channel in 24 hours. A page refetches constantly, so a row per request would bury the useful ones. Opening means reading anything in the Channel: its page, a direct link to a Thread, or an Attachment. Reading through a share isn't recorded, and neither is loading the "See Private channels" list.
- **No record, no reading.** The record is written in the same transaction, before the read.
- **Sharing in a Private channel is recorded,** both adding and removing: from the header, through a Mention, and "Remove me". Each record has who did it, the person, the Channel and the Thread. `audit_event` gains a nullable `thread_id` without a foreign key, so the record outlives the Thread. Sharing in Public channels still isn't recorded.
- Members don't see either kind of record.

## Before either is released

- **Staff members are told when they're onboarded.** This used to say they're told first (#215). It no longer blocks a release.
- **A security review per slice,** against W1, W2 and W4 of the [threat model](../threat-model.md). It tries to read a second Thread through a share, to write through the Admin view, and to reach either exception as `ping_reader`.
- **RLS suite, raw SQL, for each table above:**
  - a share reads its own Thread and nothing from another Thread in the same Channel;
  - a share stops working when it's removed, or while the Channel is Archived or the person is Deactivated;
  - someone outside can't add themself, and one member leaving doesn't touch other people's shares;
  - turning the Channel Private leaves no share behind;
  - an Admin reads nothing before opening the Channel, only that Channel after, and nothing in the next transaction;
  - every write is refused through the Admin view, `pending_file_deletion` included;
  - a Member who calls `open_private_channel` or sets `app.opened_channel_id` gets nothing.
- **Catalog guard:** the new functions join the allowlist. It also fails if an Admin-view policy is anything but `SELECT`.
- **Permission matrix:** two new actors in Private channels, someone the Thread is shared with and an Admin viewing. Each gets a row per route, including 404 on every other Thread for the first.
- **Each slice updates the docs it makes untrue:** `product.md`, `permissions.md`, `screens.md`, `data-model.md` (the clean-up table and `audit_event`), `GLOSSARY.md` (Admin, Private channel), and the threat model (P4, W1, N5, I8, I15, I16).

## Consequences

- **Removing someone from a Private channel may not end all their access.** If a Thread was shared with them before they joined, they can still read it. The Thread's header shows them, and a Channel admin can remove them there.
- **Someone brought into one Thread sees who is in the Channel,** and can bring in others.
- **A Shared Thread's number hints at how many Threads the Channel has had.** Numbers count up per Channel, so `#57` means at least 57. Patrick accepted this on 23 December 2026, because people use numbers to refer to Threads.
- **A new table with a `channel_id` has three questions to answer,** not one: the visibility rule, shares and the Admin view. Leaving out the last two fails closed.
- An Admin's first read of a Private channel each day writes a row, so those GET requests aren't read-only.

## Considered options

- **One shared `can_read` function for every table:** rejected. `ping_reader` would inherit both exceptions, and the two differ by table: one is per Thread and writes, the other is per Channel and only reads.
- **Letting an Admin's role alone open every Private channel in RLS:** rejected. Every query that treats "visible" as "belongs here" would leak Private channels into search, lists and live updates, and a forgotten filter would go unnoticed. The record would also depend on each route remembering to write it.
- **A setting that opens a Channel by itself:** rejected, as ADR 0004 rejected `app.system`, because any code path could set it. Here the setting only narrows what an active Admin may already do, and does nothing without the record.
- **Making the person a member with a limited role:** rejected, as in [ADR 0014](0014-shared-threads.md). Every "are they a member?" check would have to learn the exception.
- **Hiding the Channel's name and members from someone a Thread is shared with:** rejected by Patrick on 22 December 2026. Only the other Threads are private to them.
- **Ending an earlier share when someone leaves the Channel:** rejected by Patrick on 22 December 2026, to match Public channels.

## Amendment (2026-12-27): the Admin view

Building #131 settled what this ADR left open.

- **"Make me Channel admin" in a Private channel is for the acting Admin only.** `admin_set_channel_admin` makes them a member and Channel admin there, and does nothing else in a Private channel: it appoints nobody else, and removes nobody's role. In a Public channel it does what it did before.
- **It works while the Private channel is Archived.** Otherwise a Private channel whose members have all left Spark could never be recovered. The Admin can then unarchive it as its Channel admin. An Archived Public channel still refuses.
- **An Admin with one of the Channel's Threads shared with them** has both ways in, and the narrower one wins where it applies. That Thread opens through the share: they take part in it, and nothing is recorded. The Channel page, and any other Thread, is the Admin view: read-only and recorded. The page behind their Shared Thread asks only for what the share gives, so opening that Thread never opens the Channel.
- **The server tries without the Admin view first.** A read runs as the Staff member's own, and only if that finds nothing does it call `open_private_channel` and try again. A Thread that doesn't exist rolls the record back, because nothing was read. The Channel page of an Admin with a share asks for the Admin view by name (`?view=admin`).
- **An Attachment's link names no Channel,** so `open_private_channel_of_attachment` finds it. It answers false alike for a file that doesn't exist, one that was removed, and anyone who isn't an Admin.
- **`pending_file_deletion_insert` did need narrowing.** Its case for "a Thread you started" named no Channel. An Admin who had started a Thread, left that Private channel and then opened it could have queued its files. The policy now names the Channels in both cases.

## Amendment (2026-12-28): Admins hear that a Channel was deleted (#223)

An Admin viewing a Private channel still gets no live updates from it, with one exception: when it's deleted, every company Admin is told, so an open Admin view is left cleanly. The event goes to each person who could open the Channel, by name, because nobody can look it up once it's gone. It carries the Channel's ID and nothing else. People with a Shared Thread there are told too, unless the Channel was Archived, as they couldn't open it then.
