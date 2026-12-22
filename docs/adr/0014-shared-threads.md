# A Thread is shared with a Staff member through its own table

**Status:** accepted

Someone who isn't in a Public channel should be able to ask it something and follow the answers without joining ([#214](https://github.com/sparklanguages/ping/issues/214), [#120](https://github.com/sparklanguages/ping/issues/120)). Until now, taking part meant membership, and Saving a Thread was the only way a non-member got its Pings, which mixed "come back to this" with "tell me about this".

## Decision

- **A `thread_share` row per Thread and person.** It says who the Thread is shared with, who added them and when. It gives no read access: anyone can already read a Public channel. It gives the right to respond, react, resolve and reopen in that one Thread, and its Pings.
- **Whether a row counts is worked out, never stored.** It counts while the Channel is Public and the person isn't a member. Joining, leaving, archiving, unarchiving, Deactivation and reactivation write nothing to it, so there's no state to restore. The rule lives once in the permissions module (`isSharedWithActor`), and again in `fan_out_pings` and the `reaction` policy, as the database's own backstop.
- **Permissions take it as a fact about the Thread.** The helpers for responding, reacting and resolving take `isShared` as a required field, so a caller that forgets to load it doesn't compile. What someone may do now differs between Threads in one Channel, so lists work out `canReact` per row.
- **The insert policy covers only starting a Thread.** `ping_app` may insert a row for the acting Staff member alone, on a Thread they are starting in the same transaction (`created_at = now()`), in a Public channel they aren't in. So someone who removes themself can't add themself back by a stray request. Adding other people ([#133](https://github.com/sparklanguages/ping/issues/133)) will widen it.
- **A Channel turning Private deletes the rows of its non-members,** in `clean_up_lost_access`, with their Pings and Saved Threads. Starting a Thread as a non-member takes the Channel's membership lock and reads the Channel again under it, so a row can't slip in while the Channel turns Private.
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
