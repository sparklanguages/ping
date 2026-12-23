# A Thread is shared with a Staff member through its own table

**Status:** accepted. [ADR 0015](0015-access-to-private-channels-from-outside.md) extends it to Private channels, where a share also gives read access and `make_channel_private`, not `clean_up_lost_access`, deletes the rows. What follows describes Public channels.

Someone who isn't in a Public channel should be able to ask it something and follow the answers without joining ([#214](https://github.com/sparklanguages/ping/issues/214), [#120](https://github.com/sparklanguages/ping/issues/120)). Until now, taking part meant membership, and Saving a Thread was the only way a non-member got its Pings, which mixed "come back to this" with "tell me about this".

## Decision

- **A `thread_share` row per Thread and person.** It says who the Thread is shared with, who added them and when. It gives no read access: anyone can already read a Public channel. It gives the right to respond, react, resolve and reopen in that one Thread, and its Pings.
- **Whether a row counts is worked out, never stored.** It counts while the Channel is Public and the person isn't a member. Joining, leaving, archiving, unarchiving, Deactivation and reactivation write nothing to it, so there's no state to restore. The rule lives once in the permissions module (`isSharedWithActor`), and again in `fan_out_pings` and the `reaction` policy, as the database's own backstop.
- **Permissions take it as a fact about the Thread.** The helpers for responding, reacting and resolving take `isShared` as a required field, so a caller that forgets to load it doesn't compile. What someone may do now differs between Threads in one Channel, so lists work out `canReact` per row.
- **The insert policy covers yourself, and others when you take part.** `ping_app` may insert a row only in the acting Staff member's name, stamped now, for an active Staff member who isn't in the Public channel. That's themself, on any Thread there, or anyone else when they're a member or the Thread is shared with them. A company Admin who takes no part may add the people they Mention in an edit, so only in the transaction that edits a post there. #120 allowed only starting a Thread; [#133](https://github.com/sparklanguages/ping/issues/133) widened it.
- **Everyone who reads the Channel reads its shares,** because the Thread's header shows them. Deleting one is for its person, whoever added them, whoever started the Thread, the Channel's admins, and company Admins.
- **The policy asks "is it shared with me?" through a helper,** `current_staff_shared_thread_ids()`. A policy on `thread_share` that queried `thread_share` itself would recurse.
- **Being added Pings through its own function,** `ping_newly_shared`. It finds the rows the acting Staff member inserted in this transaction, so the caller can't choose whom to Ping. When someone is added through a Mention, `fan_out_pings` already Pings them, so it isn't called.
- **A Channel turning Private deletes the rows of its non-members,** in `clean_up_lost_access`, with their Pings and Saved Threads. Starting a Thread as a non-member takes the Channel's membership lock and reads the Channel again under it, so a row can't slip in while the Channel turns Private.
- **The server asks about outside Mentions.** A post that newly Mentions someone in neither the Channel nor the Thread is refused with who they are (`mention_outside`, 409), unless the request says to add them or not. So nobody gets access, or is left out, because a browser's list was stale.
- **Saving never causes a Ping.** `fan_out_pings` no longer reads `saved_thread`.

## Consequences

- Leaving a Public channel stops its Pings even for Threads you Saved. Pings already open stay.
- Any new action inside a Thread has to decide whether someone it's shared with may do it, as well as a member.
- Starting a Thread as a non-member queues behind other membership changes in that Channel for the length of its transaction. Members don't take the lock.
- A row whose person is a member does nothing, so a query over `thread_share` has to leave those out. The Shared Threads list and count do.

## Considered options

- **Joining the person automatically when they post**: rejected. They would get Pings for every Thread in the Channel, which is what people avoid by not joining.
- **A limited role on `channel_member`**: rejected. Every policy and helper that asks "are they a member?" would have to learn about members who aren't, and it can't say which Threads.
- **Reusing `saved_thread`**: rejected. Saved is private and personal, and clears itself as people work through it. Who can take part shouldn't change when someone tidies their list.
- **Deleting the row on joining and adding it back on leaving**: rejected. It would need to remember what it deleted, and leaving would run through another system function.
