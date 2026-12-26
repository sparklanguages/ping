-- ping_app runs without JIT compilation (#292). Postgres starts it when it expects a query to
-- be expensive, and it expects that of a Thread search from about 1,500 Threads. Compiling
-- the search then takes far longer than running it: over a second at 5,000 Threads, for a
-- search that runs in 40 ms. Ping has no long analytical queries for JIT to speed up.
--
-- It is set on the role because the pooler carries no session settings between transactions.
-- A role's settings apply when a connection opens, so connections already open keep JIT until
-- they close.
ALTER ROLE ping_app SET jit = off;
