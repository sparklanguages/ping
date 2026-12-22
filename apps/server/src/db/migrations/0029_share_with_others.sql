-- Sharing a Thread with other people (#133, ADR 0014). Replaces 0028's own-share-only
-- policies. ping_app still never updates a share, and ping_reader still gets nothing.

-- Policy helper: the Threads shared with the acting Staff member. The INSERT policy below
-- can't read thread_share itself: a policy that queries its own table recurses.
-- Set-returning, so a policy runs it once per statement (ADR 0005).
CREATE FUNCTION public.current_staff_shared_thread_ids() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
    SELECT ts.thread_id
      FROM public.thread_share ts
      JOIN public.staff_member s ON s.id = ts.staff_id
     WHERE ts.staff_id = public.current_staff_id()
       AND s.deactivated_at IS NULL
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.current_staff_shared_thread_ids() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.current_staff_shared_thread_ids() TO ping_app;--> statement-breakpoint

-- Read: every share in the Channels you can read, through the visibility rule. The Thread's
-- header shows who it's shared with to everyone who reads it.
DROP POLICY thread_share_select_own ON "thread_share";--> statement-breakpoint
CREATE POLICY thread_share_select ON "thread_share" FOR SELECT TO ping_app
  USING (
    (SELECT public.current_staff_is_active())
    AND (
      channel_id = ANY (ARRAY(SELECT public.current_staff_channel_ids()))
      OR channel_id IN (SELECT c.id FROM public.channel c WHERE c.visibility = 'public')
    )
  );--> statement-breakpoint

-- Unshare, in Channels you can read: yourself, someone you added, anyone in a Thread you
-- started, anyone as that Channel's Channel admin, and anyone as a company Admin.
DROP POLICY thread_share_delete_own ON "thread_share";--> statement-breakpoint
CREATE POLICY thread_share_delete ON "thread_share" FOR DELETE TO ping_app
  USING (
    (SELECT public.current_staff_is_active())
    AND (
      channel_id = ANY (ARRAY(SELECT public.current_staff_channel_ids()))
      OR channel_id IN (SELECT c.id FROM public.channel c WHERE c.visibility = 'public')
    )
    AND (
      staff_id = (SELECT public.current_staff_id())
      OR shared_by = (SELECT public.current_staff_id())
      OR (SELECT public.current_staff_is_admin())
      OR channel_id = ANY (ARRAY(SELECT public.current_staff_admin_channel_ids()))
      OR thread_id IN (
        SELECT t.id FROM public.thread t WHERE t.author_id = (SELECT public.current_staff_id())
      )
    )
  );--> statement-breakpoint

-- Share, in your own name and only now, a Public channel's Thread with an active Staff
-- member who isn't in the Channel. That's yourself, or someone else when you can respond
-- there: you're a member, or the Thread is shared with you. An Admin who can't may still
-- add the people they Mention in an edit, so in the transaction that edits a post there.
-- The outer columns are qualified: a bare one inside a subquery would be the subquery's own.
DROP POLICY thread_share_insert_when_starting ON "thread_share";--> statement-breakpoint
CREATE POLICY thread_share_insert ON "thread_share" FOR INSERT TO ping_app
  WITH CHECK (
    shared_by = (SELECT public.current_staff_id())
    AND shared_at = now()
    AND (SELECT public.current_staff_is_active())
    AND channel_id IN (SELECT c.id FROM public.channel c WHERE c.visibility = 'public')
    AND EXISTS (
      SELECT 1 FROM public.staff_member s
       WHERE s.id = thread_share.staff_id
         AND s.joined_at IS NOT NULL
         AND s.deactivated_at IS NULL
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.channel_member m
       WHERE m.channel_id = thread_share.channel_id AND m.staff_id = thread_share.staff_id
    )
    AND (
      staff_id = (SELECT public.current_staff_id())
      OR channel_id = ANY (ARRAY(SELECT public.current_staff_channel_ids()))
      OR thread_id = ANY (ARRAY(SELECT public.current_staff_shared_thread_ids()))
      OR (
        (SELECT public.current_staff_is_admin())
        AND (
          thread_id IN (
            SELECT t.id FROM public.thread t
             WHERE t.edited_by = (SELECT public.current_staff_id()) AND t.edited_at = now()
          )
          OR thread_id IN (
            SELECT r.thread_id FROM public.thread_response r
             WHERE r.edited_by = (SELECT public.current_staff_id()) AND r.edited_at = now()
          )
        )
      )
    )
  );--> statement-breakpoint

-- System function (permissions.md › System functions): Pings the people the acting Staff
-- member (app.staff_id) added to the Thread in this very transaction. Never themself, and
-- nobody added at any other time or by anyone else, so its argument can't steer it. Adding
-- people while posting needs no call: fan_out_pings Pings them for their Mention.
CREATE FUNCTION public.ping_newly_shared(target_thread_id uuid) RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  DECLARE
    actor uuid := public.current_staff_id();
    bumped integer;
  BEGIN
    IF actor IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.staff_member WHERE id = actor AND deactivated_at IS NULL
    ) THEN
      RETURN 0;
    END IF;

    -- The same queue as fan_out_pings, and for the same reason.
    PERFORM pg_advisory_xact_lock(hashtext('ping.fan_out'), hashtext(target_thread_id::text));

    INSERT INTO public.ping (staff_id, thread_id, channel_id)
      SELECT ts.staff_id, ts.thread_id, ts.channel_id
        FROM public.thread_share ts
        JOIN public.channel c ON c.id = ts.channel_id
        JOIN public.staff_member s ON s.id = ts.staff_id
       WHERE ts.thread_id = target_thread_id
         AND ts.shared_by = actor
         AND ts.shared_at = now()
         AND ts.staff_id <> actor
         AND c.visibility = 'public'
         AND s.joined_at IS NOT NULL
         AND s.deactivated_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM public.channel_member m
            WHERE m.channel_id = ts.channel_id AND m.staff_id = ts.staff_id
         )
    ON CONFLICT (staff_id, thread_id) DO UPDATE
      SET count = public.ping.count + 1, last_at = now();
    GET DIAGNOSTICS bumped = ROW_COUNT;
    RETURN bumped;
  END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.ping_newly_shared(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.ping_newly_shared(uuid) TO ping_app;
