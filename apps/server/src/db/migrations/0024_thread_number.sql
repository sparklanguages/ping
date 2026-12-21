-- Thread numbers (#217, ADR 0013): each Channel numbers its own Threads 1, 2, 3… in the
-- order they were started, System threads included. The number is stored and never reused,
-- so "#3" never comes to mean a different Thread after one is deleted.
--
-- Hand-ordered: drizzle-kit adds thread.number as NOT NULL straight away, which fails on a
-- database that already has Threads. So the column is added as nullable, backfilled, then
-- made NOT NULL. Its null default only lets drizzle leave it out of an insert; the trigger
-- below fills it in before NOT NULL is checked.
ALTER TABLE "channel" ADD COLUMN "last_thread_number" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "thread" ADD COLUMN "number" integer DEFAULT null;--> statement-breakpoint

-- Existing Threads are numbered per Channel in the order they were started, ties broken by ID.
UPDATE "thread" t SET "number" = n.number
  FROM (
    SELECT id, row_number() OVER (PARTITION BY channel_id ORDER BY created_at, id) AS number
      FROM "thread"
  ) n
 WHERE t.id = n.id;--> statement-breakpoint
UPDATE "channel" c SET "last_thread_number" = m.last_number
  FROM (SELECT channel_id, max("number") AS last_number FROM "thread" GROUP BY channel_id) m
 WHERE c.id = m.channel_id;--> statement-breakpoint

ALTER TABLE "thread" ALTER COLUMN "number" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "thread" ADD CONSTRAINT "thread_channel_id_number_unique" UNIQUE("channel_id","number");--> statement-breakpoint

-- The number is assigned in the database, in the insert's own transaction. The trigger
-- bumps the Channel's counter and takes the new value, always overwriting any number the
-- insert supplied, so ping_app can't choose one. The counter's row lock queues two Threads
-- started at once in the same Channel, so each gets its own number, and the counter only
-- moves forward, so a deleted Thread leaves a gap. max(number) + 1 would hand the newest
-- Thread's number out again after it was deleted.
--
-- SECURITY DEFINER because ping_app can't update channel. It does one fixed job, takes no
-- arguments, and fires for every insert: ordinary Threads, System threads started by the
-- system functions, and the seed. ping_app has no UPDATE on thread.number or
-- channel.last_thread_number, so neither can be changed afterwards.
CREATE FUNCTION public.thread_assign_number() RETURNS trigger
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
BEGIN
  UPDATE public.channel SET last_thread_number = last_thread_number + 1
   WHERE id = NEW.channel_id
  RETURNING last_thread_number INTO NEW.number;
  RETURN NEW;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.thread_assign_number() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER thread_assign_number BEFORE INSERT ON "thread"
  FOR EACH ROW EXECUTE FUNCTION public.thread_assign_number();
