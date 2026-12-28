# Permissions

Permissions are enforced twice ([ADR 0002](../adr/0002-two-layer-permissions.md)):

1. **The server.** Every request is authorised by one thoroughly tested permissions module before it touches data.
2. **The database.** Postgres row-level security is a backstop, so even a buggy query can't return rows the Staff member may not see.

The front end only hides controls it knows will be refused. It is never trusted. A leaked Private channel is the worst failure Ping can have.

## Server layer: who can do what

Terms used below:

- **Can read a Channel** means the Channel is Public, or you're a member of it. This is the same for everyone, Admins included. An Admin viewing a Private channel they aren't in is a separate, read-only permission, so it gives none of what "can read" gives below.
- **Can see a Channel** means you can read it, or one of its Threads is shared with you and it isn't Archived. It covers the Channel's name, description and members, and no Threads.
- **Can read a Thread** means you can read its Channel, or the Thread is shared with you. In a Private channel only a share made for you opens it, and only while the Channel isn't Archived.
- **Member** means an active Channel member. **Channel admin** means an active Channel member with the Channel admin role. **Admin** means a company Admin.
- Deactivated and Invited Staff members can't sign in, so they can do nothing.
- In an **Archived channel**, only the actions marked ✱ are allowed. The rest are refused until it's unarchived.

### Staff members

| Action | Who |
| --- | --- |
| Invite, Resend, Cancel an invite | Admin |
| Change a Staff member's role | Admin (not the last active Admin demoting themself) |
| Change own email | Anyone, for themself, confirmed through a link sent to the new address |
| Change someone else's email | Admin, for an active Member only, confirmed through a link sent to the new address ([#147](https://github.com/sparklanguages/ping/issues/147)). Never another Admin, someone who stopped being an Admin in the last 7 days, a Deactivated Staff member or an Invited one |
| Deactivate, reactivate | Admin (not the last active Admin Deactivating themself) |
| Change own display name | Anyone, for themself |
| See Invited Staff members | Admin |
| See active and Deactivated Staff members | Anyone |

Some of these ask for your own password too: see [Your password, again](product.md#your-password-again).

### Channels

| Action | Who |
| --- | --- |
| Create a Channel | Anyone (becomes its Channel admin). Only an Admin can create it as a Spark channel |
| Find and read a Channel ✱ | Anyone who can read it |
| See a Private channel's name, description and members | Also anyone one of its Threads is shared with, while it isn't Archived. They find it only through that Thread |
| List every Private channel with its members | Admin |
| View a Private channel, its Threads and Attachments, read-only and recorded ✱ | Admin who isn't in it, Archived or not |
| Edit name, description, "Who can resolve threads?" | Channel admin |
| Make a Public channel a Spark channel, or stop it being one | Admin, member or not. An Admin who isn't Channel admin can change nothing else with it |
| Turn a Public channel Private | Channel admin |
| Make a Private channel Public | Nobody |
| Archive, unarchive ✱ (unarchive) | Channel admin; Admin on a Public channel or a Private channel they're a member of |
| Join | Anyone, Public channels only |
| Add members | Any member (Public); Channel admin (Private) |
| Remove members | Channel admin |
| Appoint or remove a Channel admin | Channel admin; Admin on a Public channel, for anyone including themself; Admin on a Private channel, Archived or not, to appoint themself only |
| Leave ✱ | Any member, except the last active Channel admin |
| Delete a Channel ✱ | Admin on a Public channel or a Private channel they're a member of. Not its Channel admins |

### Threads, Thread Responses and Attachments

| Action | Who |
| --- | --- |
| Start a Thread | Anyone who can read the Channel. In a Public channel they aren't in, it's then shared with them |
| Send a Thread Response | Member, or anyone the Thread is shared with, on an open Thread; nobody on a Resolved thread, Admins included |
| React | Member, or anyone the Thread is shared with, on a Resolved thread too |
| Mention someone | Whoever is posting; any active Staff member can be Mentioned. Someone who is in neither the Channel nor the Thread needs a choice, to add them or not, or nothing is saved. In a Private channel, not adding them means no Ping. Adding one in an edit also needs membership, the Thread shared with them, or company Admin. An edit on a Resolved thread can't add one |
| Edit a Thread or Thread Response | Its author; Admin in a Channel they can read |
| Delete a Thread or Thread Response ✱ (Admin only) | Its author; Admin in a Channel they can read |
| Resolve, reopen | Any member, or only the author and Channel admins, per the Channel's setting; anyone the Thread is shared with, whatever the setting |
| Add yourself to a Thread | Anyone who can read it, in a Public channel they aren't in, on a Resolved thread too |
| Add someone else to a Thread | Member, or anyone the Thread is shared with, in a Public or Private channel, on a Resolved thread too; only active Staff members who aren't in the Channel. In a Public channel, a company Admin outside the Thread adds only the people they Mention in an edit |
| Unshare a Thread with someone else | Whoever added them, whoever started the Thread, Channel admins, and company Admins in Channels they can read, on a Resolved thread too |
| Remove yourself from a Shared Thread | Anyone it's shared with, on a Resolved thread too |
| Upload an Attachment | Anyone who can see the Channel, within the fixed limits, to post with a Thread or Thread Response they may write. Adding one in an edit also needs membership, the Thread shared with them, or company Admin. An edit on a Resolved thread can't add one |
| Download an Attachment ✱ | Anyone who can read the Thread |
| Remove an Attachment ✱ | Its uploader; Channel admin of that Channel; Admin in a Channel they can read |
| Respond as a System thread's author | Nobody |

### Personal

| Action | Who |
| --- | --- |
| Acknowledge (mark read, Save the Thread or one of its Thread Responses) ✱ | Anyone who can read the Thread |
| Acknowledge by reacting or responding | Member, or anyone the Thread is shared with (see above) |
| Remove a Thread or Thread Response from Saved ✱ | Its owner |
| List the Threads shared with you | Anyone; their own only |
| Sections ✱ | Their owner only |
| Search | Anyone; results limited to what they can read |

### Refusals

- A Private channel the Staff member can't see, and everything in it, answers **404**, so its existence doesn't leak. An Admin isn't told 404 for reading it, but is for anything else there except making themself Channel admin. Someone who sees it through a Shared Thread gets 404 for every other Thread in it.
- Other refusals answer 403 with a message the UI can show (for example, why the last Channel admin can't leave).

Sources: [Who can do what in a Channel?](https://github.com/sparklanguages/ping/issues/6), [What happens to a Deactivated Staff member's Channels and Threads?](https://github.com/sparklanguages/ping/issues/5), [Are attachments in the MVP?](https://github.com/sparklanguages/ping/issues/4), [How do the first Admins get in, and how do invite and reset emails arrive?](https://github.com/sparklanguages/ping/issues/15#issuecomment-6863586131), and the decisions made while writing this spec.

## Database layer: row-level security

How the backstop works is recorded in [ADR 0004](../adr/0004-rls-roles-and-staff-member-table.md).

### Roles

- **`neondb_owner`** runs migrations, from GitHub Actions only. On Neon it belongs to `neon_superuser` and bypasses RLS, so the app never connects as it.
- **`ping_app`** is the app's request role. It connects through Neon's pooler, is created in SQL, and owns no tables.
- **`ping_system`** has its own small pool and does only the work that has no signed-in Staff member behind it:
  - invite acceptance and `bootstrap-admin`;
  - the sweepers: file deletion, pending uploads, and `audit_event` retention.

  Policies allow `ping_system` explicitly (`TO ping_system USING (true)`), so it needs no BYPASSRLS attribute.
- **`ping_reader`** is a read-only role for the `pnpm thread:read` CLI, run on Patrick's laptop and never by the app server. It has SELECT on `channel`, `thread`, `thread_response`, `staff_member` and `attachment`, SELECT on `id` and `name` of `user`, and EXECUTE on the two policy helpers. It is LOGIN, NOBYPASSRLS, NOINHERIT, and `default_transaction_read_only` is on. Its URL lives only in Patrick's `.env.local`. It reads inside a READ ONLY transaction that sets `app.staff_id` to `READER_STAFF_ID`, so it sees what that Staff member sees ([ADR 0004](../adr/0004-rls-roles-and-staff-member-table.md)).

### System functions

Some ordinary requests must touch rows the acting Staff member can't. Those steps are `SECURITY DEFINER` functions, owned by the table owner and called by `ping_app` inside the request's own transaction. The step and the action that caused it commit or roll back together, which two database connections could never do.

- **`fan_out_pings`** creates or bumps other people's Pings for a new Thread, Thread Response, Mention or reaction. For a Thread Response, that includes everyone the Thread is shared with. In a Private channel, someone Mentioned who can't read the Thread gets none. For a reaction, that's only the author of what it's on and, for a Thread Response, whoever started the Thread.
- **`ping_newly_shared`** creates or bumps the Pings of the people the acting Staff member added to a Thread in the same transaction, other than through a Mention.
- **`clean_up_lost_access`** drops other people's Ping, Saved and Section rows when they leave or are removed from a Channel, when a Channel turns Private, or when a Private channel's Thread is unshared. It never deletes shares, and keeps the rows for Threads still shared with their owner (see [data-model.md](data-model.md#the-clean-up-routine)).
- **`drop_deleted_thread_response_saves`** takes a Thread Response off everyone's Saved list, for whoever deleted it, in the transaction that did. `ping_app` can't see who else Saved it.
- **`deactivate_staff_member`** takes the membership lock of each Channel the person is in, runs the Deactivation clean-up, promotes a replacement sole Channel admin, archives Channels left with no active members and starts their System threads, including in Private channels the Admin can't see. For a Private channel it archives, it also returns who its Threads were shared with, so the app can tell them.
- **`create_channel`** inserts a Channel and its first Channel admin together. It takes whether a Public channel is a Spark channel, and sets that only for an Admin: for anyone else it still creates the Channel, not as a Spark channel. The older form without it is still there, and never creates a Spark channel.
- **`make_channel_private`** turns a Public channel Private for one of its Channel admins, stops it being a Spark channel, deletes every share in it, starts its System thread and Pings the Channel's other active members for it. Nothing makes a Channel Public.
- **`set_channel_communal`** makes a Public channel that isn't Archived a Spark channel, or stops it being one, for a company Admin. For anyone else it changes nothing. It starts no System thread and Pings nobody. It keeps its old name until a later release.
- **`archive_channel`** archives a Channel for one of its Channel admins, or for a company Admin on a Public channel or a Private channel they're a member of, starts its System thread and Pings the Channel's other active members for it. **`unarchive_channel`** clears `archived_at/by` for the same people, starts its System thread and Pings the Channel's other active members for it.
- **`delete_channel`** deletes a Channel, Archived or not, with everything in it, for a company Admin on a Public channel or a Private channel they're a member of. It queues every stored file for the file-deletion sweeper and records the deletion with the Channel's name. For anyone else it changes nothing. The server checks the typed name first.
- **`admin_set_channel_admin`** lets a company Admin appoint anyone, themself included, as Channel admin of a Public channel (adding them if they aren't a member), or remove the role, never leaving the Channel without an active Channel admin. In a Private channel, Archived or not, it only makes the acting Admin its Channel admin, and writes the audit records itself. The server records a change in a Public channel.
- **`open_private_channel`** opens one Private channel for reading until the transaction ends, for an active Admin who isn't in it, and records it in the audit log unless they've opened it in the last 24 hours. **`open_private_channel_of_attachment`** does the same for a link that names only an Attachment. Both answer false for everyone else and for what doesn't exist.
- **`list_private_channels`** returns every Private channel's name and members to an active Admin, and nothing to anyone else. It opens none of them and records nothing.

Rules for every system function:

- It reads the acting Staff member from `app.staff_id`, never from an argument.
- It pins its `search_path`.
- It does one fixed job. The server has already authorised the request, so the function isn't a second permissions module.
- Only the system-actions module calls it. The same module is the only user of the `ping_system` pool.

The exact function names can change in the build. The list of jobs can't grow without a **Permission changes** note in the PR (see [testing.md](testing.md#rules-for-agents)). Recorded in the second amendment to [ADR 0004](../adr/0004-rls-roles-and-staff-member-table.md).

One `SECURITY DEFINER` function is a trigger, not a system function: **`thread_assign_number`** fires on every insert into `thread`, whoever inserts it, bumps the Channel's `last_thread_number` and gives the Thread that number, overwriting any number the insert supplied ([ADR 0013](../adr/0013-thread-numbers-from-a-channel-counter.md)). It reads no actor and nobody calls it. `ping_app` has no UPDATE on `thread.number` or `channel.last_thread_number`.

### Identity per request

- Every request runs in one transaction that begins with `set_config('app.staff_id', <id>, true)`. The setting is local to the transaction, which is safe with PgBouncer's transaction mode. A plain `SET` is not.
- Policies return nothing when `app.staff_id` is unset, so a forgotten wrapper fails closed.
- No transaction ever stays open on a long-lived live-update stream.

### Policies

Every one of Ping's tables has RLS enabled and forced, with an explicit policy. The only tables without RLS are Better Auth's (`user`, `session`, `account`, `verification`, `rate_limit`, `two_factor`).

`ping_reader` has SELECT only, on five of these tables, and none on `channel_member` (its read policy has no Deactivated check). It shares the `ping_app` read policies on `channel`, `staff_member` and `attachment`, and has its own `thread_reader_select` and `thread_response_reader_select`, which copy the visibility rule of `thread_visible` and `thread_response_visible`. It has no write policy anywhere.

| Table | `ping_app` policy |
| --- | --- |
| `channel` | **The visibility rule**, read only: a Channel is visible when it is Public or the current Staff member is a member of it. No Admin exception. `ping_app` has no INSERT or DELETE grant: `create_channel` is the only way to create one, and `delete_channel` the only way to delete one. Update: a Channel's active Channel admins, on `name`, `description` and `resolve_policy` only. `visibility` changes only through `make_channel_private`, so nothing makes a Channel Public. `is_communal`, which marks a Spark channel, changes only through `set_channel_communal` (and `make_channel_private`, which clears it), and no policy reads it. |
| `thread`, `thread_response`, `reaction`, `mention`, `attachment` (once attached) | **The visibility rule:** a row is visible when its Channel is Public or the current Staff member is a member of it. No Admin exception. Applied `FOR ALL`. Adding a reaction also needs membership, or the Thread shared with you. |
| `channel_member` | Read: the visibility rule. Insert: a plain row (not Channel admin) in a Public channel, for yourself (joining) or, as an active member, for anyone (adding people); or any row in a Channel you are Channel admin of. Every insert's `joined_at` must be the transaction's time (its default). Update: Channel admins of that Channel only, and `ping_app` may update only `is_channel_admin`, so nobody backdates a `joined_at` to win auto-promotion. Delete: your own row (leaving), or any row in a Channel you are Channel admin of. No Admin exception: a company Admin appoints or removes Channel admins of a Public channel through `admin_set_channel_admin`. The finer rules, such as the last Channel admin not leaving or losing the role (the server takes a per-Channel lock first, so two Channel admins acting at once can't both go), stay in the permissions module ([ADR 0005](../adr/0005-channel-membership-write-policy.md)). |
| `attachment` while pending | Its uploader only. `ping_system` reads and deletes pending ones only (the pending-upload sweeper). |
| `attachment` removal | Update `removed_at` and `removed_by` only: its uploader, the Channel's admins or a company Admin, in a Channel they can read, on an attached Attachment not yet removed. A restrictive policy records a removal only in the acting Staff member's name, and a trigger stops an attached Attachment moving to another post and a pending one being removed. |
| `ping` | Read and delete: the owner's own rows in Channels they can read. Insert and update: none (only the fan-out function). |
| `saved_thread`, `saved_thread_response` | Read, insert and delete: the owner's own rows in Channels they can read. Update: none. Clean-up of other people's rows runs through the clean-up function and, when a Thread Response is deleted, `drop_deleted_thread_response_saves`. |
| `thread_share` | Read: every row in Channels they can read. Insert: in their own name, for an active Staff member who isn't in the Public channel. That's themself, or anyone when they're a member or the Thread is shared with them; a company Admin also in the transaction that edits a post there. Delete, in Channels they can read: their own, those they added, those on Threads they started, and all as Channel admin or company Admin. Update: none. Clean-up runs through the clean-up function ([ADR 0014](../adr/0014-shared-threads.md)). |
| `section`, `section_channel` | Every command: the owner's own rows only. |
| `staff_member` | Read: every signed-in Staff member. Insert and update: an Admin only. The policy checks the current Staff member's `role` through a helper function, because a `staff_member` policy that queried `staff_member` directly would recurse, like `channel_member`. Delete: an Admin, for an Invited person only. On their own row an Admin may only demote themself to Member, and only while another active Admin is left, so nobody promotes or Deactivates themself and Spark always keeps an Admin. `ping_app` may update only `role`, `deactivated_at` and `deactivated_by`. A trigger sets `admin_until` when an Admin becomes a Member. |
| `staff_invite` | Every command: Admins only. Accepting an invite runs as `ping_system`. |
| `pending_file_deletion` | Insert only, of a file whose Attachment or Thread Response the Staff member removed or deleted in the same transaction, or one on a Thread they may delete: one they started or, as a company Admin, one in a Channel they're a member of or a Public channel. A Thread's files are queued before it's deleted, so the policy can't check that it then is; the server does both in one transaction. Only `ping_system` reads, updates and deletes (the file-deletion sweeper), and it also inserts (the pending-upload sweeper). |
| `audit_event` | Insert only, in the acting Staff member's name or nobody's. Nothing reads it through the app. A restrictive policy keeps an Admin's opening of a Private channel to `open_private_channel`, because that record is what lets them read it. Another keeps `channel_deleted` to `delete_channel`, so nobody can record a deletion that didn't happen. |

Search runs through the same policies.

The visibility rule guards reads, which is what the backstop is for. Most write rules (who may edit, delete or resolve) live only in the server's permissions module. Five writes are guarded in the database too: creating a Channel goes through `create_channel` (`channel` is read-only for `ping_app`), and membership writes have their own `channel_member` policies, so nobody can make themself Channel admin or remove others with raw SQL, because a mistake there would hand out access. And a Thread inserted through `ping_app` must be an ordinary one by the acting Staff member (a restrictive `thread_insert_as_self` policy), so nobody posts in someone else's name or as Ping. System threads are started by system functions only. And removing an Attachment is limited to its uploader, the Channel's admins and company Admins, in the acting Staff member's name (`attachment_remove` and the restrictive `attachment_removal_as_self`), because removal deletes the file for real. And only an active Admin can choose a Spark channel: `create_channel` and `set_channel_communal` set it for nobody else, so the list stays one that Admins chose.

Policies never ask "is the current Staff member a member of this row's Channel?" once per row. They call set-returning helpers (`current_staff_channel_ids()`, `current_staff_admin_channel_ids()`) as `channel_id = ANY (ARRAY(SELECT …))`, which Postgres runs once per statement. Threads, Thread Responses and search copy this. A test reads the query plan to prove it.

### The exception for Shared Threads in Private channels

Someone a Private channel's Thread is shared with reads and takes part in that Thread, and reads the Channel's name, description and members ([ADR 0015](../adr/0015-access-to-private-channels-from-outside.md)). The policies in the table above don't change for it. It is a set of separate permissive policies, `TO ping_app` only, so `ping_reader` gets none of it.

They call two helpers, `current_staff_private_shared_thread_ids()` and `current_staff_private_shared_channel_ids()`: the acting Staff member's live shares in Private channels. A share is live while they're active, they aren't a member and the Channel isn't Archived.

| Table | What a live share adds for `ping_app` |
| --- | --- |
| `channel`, `channel_member` | Read (`channel_shared_select`, `channel_member_shared_select`) |
| `thread` | Read and update that Thread; delete it as its author. Never insert |
| `thread_response` | Read that Thread's; insert and update their own |
| `reaction` | Read; insert their own; delete, within the restrictive policy that says whose |
| `mention` | Read; insert and delete on their own posts |
| `attachment` | Read; attach their own pending file to their own post; remove a file they uploaded |
| `ping`, `saved_thread`, `saved_thread_response` | Their own rows for that Thread and its Thread Responses, with the same grants as above |
| `thread_share` | Read every row of that Thread; delete their own, those they added, and any on a Thread they started |

`thread_share_insert_private` lets a member, or someone with a live share in the Thread, add another active Staff member who is outside the Channel, in their own name. It has no branch for adding yourself, and none for a company Admin. The restrictive `mention_insert_active_staff` accepts a Mention of any active Staff member, which gives no access.

### The exception for Admins reading Private channels

An active Admin reads one Private channel they aren't in at a time, read-only ([ADR 0015](../adr/0015-access-to-private-channels-from-outside.md), [#131](https://github.com/sparklanguages/ping/issues/131)). It's off until the request calls `open_private_channel`, which records the opening and sets `app.opened_channel_id` for that transaction.

One helper, `current_staff_opened_channel_ids()`, returns that Channel's ID, and only if the acting Staff member is an active Admin with a record of opening it in the last 24 hours. So setting `app.opened_channel_id` by itself opens nothing, and `ping_app` can't write that record itself.

| Policy | What it allows |
| --- | --- |
| `channel_admin_view`, `channel_member_admin_view`, `thread_admin_view`, `thread_response_admin_view`, `reaction_admin_view`, `mention_admin_view`, `thread_share_admin_view`, `attachment_admin_view` | Reading the open Channel's rows |

All are `FOR SELECT TO ping_app`, and the catalog guard fails if one isn't. `ping`, `saved_thread` and `saved_thread_response` have none, and `ping_reader` gets none of it. `pending_file_deletion` names the Channels itself, so an open Channel's files can't be queued for deletion.

The server never widens "can read a Channel" for this. It runs a read as the Staff member's own first, and opens the Channel only if that finds nothing.

### Belt and braces

- `FORCE ROW LEVEL SECURITY` is added in raw SQL, because Drizzle doesn't emit it.
- CI fails if `ping_app`, `ping_system` or `ping_reader` can bypass RLS, owns a table, or if any table outside the Better Auth allowlist lacks forced RLS or a policy (see [testing.md](testing.md#rls-as-its-own-layer)).
- CI also fails if any `SECURITY DEFINER` function is missing from an explicit allowlist or has no pinned `search_path`.
- CI also fails if `ping_reader` gains a privilege or policy beyond the five tables above, a PUBLIC policy covers them, a copied reader policy drifts from its `ping_app` original, it can execute another `SECURITY DEFINER` function, or it can create in `public`.
- Neon doesn't document that `set_config(..., true)` works through its pooler. The foundation slice [Staging and prod deploy pipeline](https://github.com/sparklanguages/ping/issues/30) proves it (see [testing.md](testing.md#what-the-foundation-slices-owe)).

Sources: [What is Ping's data model?](https://github.com/sparklanguages/ping/issues/11#issuecomment-6861774289), and the [addendum on tables outside the visibility rule](https://github.com/sparklanguages/ping/issues/16#issuecomment-6863848373).
