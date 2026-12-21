# Thread numbers come from a counter on the Channel

**Status:** accepted

Each Channel numbers its Threads 1, 2, 3… in the order they were started, System threads included, and a number is never reused after a Thread is deleted ([#217](https://github.com/sparklanguages/ping/issues/217)). The number has to be assigned in the database, in the insert's own transaction: the app must not choose it, and two Threads started at once in the same Channel must still get different numbers.

## Decision

- **A counter column on the Channel.** `channel.last_thread_number` holds the highest number handed out in that Channel, starting at 0.
- **A `BEFORE INSERT` trigger on `thread`.** `thread_assign_number` runs `UPDATE channel SET last_thread_number = last_thread_number + 1 … RETURNING` and puts the result in `NEW.number`, overwriting any number the insert supplied. It fires for every insert: ordinary Threads through `ping_app`, System threads from the system functions, and the seed.
- **The row lock does the queueing.** The update locks the Channel's row until the inserting transaction ends, so a second Thread started in the same Channel waits and takes the next number. Threads in different Channels don't wait for each other. `unique (channel_id, number)` stays as a backstop.
- **`SECURITY DEFINER`, on the catalog guard's allowlist.** `ping_app` can't update `channel`, so the trigger function runs as the owner, pins its `search_path` and is revoked from PUBLIC. `ping_app` has no UPDATE on `thread.number` or `channel.last_thread_number`, so neither can be changed afterwards.
- **Backfill in creation order.** The migration numbers existing Threads per Channel by `created_at`, then `id`, and sets each Channel's counter to its highest number.

## Consequences

- Starting a Thread holds the Channel's row lock until the request's transaction commits. Two Threads started in the same Channel at the same moment run one after the other; that's rare, and each transaction is short. A Channel settings edit waiting on the same row waits the same short time.
- A Thread whose transaction rolls back still moved nothing: the counter's update rolls back with it, so a failed start leaves no gap. Only a delete leaves one.
- The drizzle schema declares `thread.number` with a null default so the app can leave it out of an insert. The trigger fills it in before `NOT NULL` is checked.

## Considered options

- **`max(number) + 1` under a lock**: rejected. Deleting the newest Thread would hand its number out again, so "#3" could come to mean a different Thread.
- **A separate counter table**: rejected. It needs its own row-level security, policy and RLS cases for the same single integer per Channel.
- **One sequence per Channel**: rejected. Creating a Channel would need DDL, which `ping_app` can't run, and sequences skip numbers on rollback.
- **Numbering in the app**: rejected in the issue. Two concurrent starts would race.
