-- Mute is gone (#218), so the Ping fan-out no longer reads it (product.md › Who gets a
-- Ping). A redefinition of 0014's function with only the mute filter taken out; grants and
-- the pinned search_path carry over.
--
-- A new Thread Response now Pings every other active Channel member, like a new Thread. The
-- Saved branch stays: it covers people who Saved a Thread in a Public channel they aren't a
-- member of. Mentions and edits work as before.
--
-- The mute table and the clean-up functions that delete from it stay, because the previous
-- release still reads and writes it while this one deploys. #234 drops them.
CREATE OR REPLACE FUNCTION public.fan_out_pings(target_thread_id uuid, target_response_id uuid DEFAULT NULL)
  RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  DECLARE
    actor uuid := public.current_staff_id();
    target_channel uuid;
    is_new boolean;
    target_public boolean;
    bumped integer;
  BEGIN
    IF actor IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.staff_member WHERE id = actor AND deactivated_at IS NULL
    ) THEN
      RETURN 0;
    END IF;

    IF target_response_id IS NULL THEN
      SELECT t.channel_id, t.created_at = now() INTO target_channel, is_new
        FROM public.thread t
       WHERE t.id = target_thread_id
         AND (
           (t.author_id = actor AND t.created_at = now())
           OR (t.edited_by = actor AND t.edited_at = now())
         );
    ELSE
      SELECT r.channel_id, r.created_at = now() INTO target_channel, is_new
        FROM public.thread_response r
       WHERE r.id = target_response_id AND r.thread_id = target_thread_id
         AND r.deleted_at IS NULL
         AND (
           (r.author_id = actor AND r.created_at = now())
           OR (r.edited_by = actor AND r.edited_at = now())
         );
    END IF;
    IF target_channel IS NULL THEN
      RETURN 0;
    END IF;

    SELECT c.visibility = 'public' INTO target_public
      FROM public.channel c WHERE c.id = target_channel;
    IF NOT EXISTS (
      SELECT 1 FROM public.channel_member m
       WHERE m.channel_id = target_channel AND m.staff_id = actor
    ) AND (is_new OR NOT target_public) THEN
      RETURN 0;
    END IF;

    INSERT INTO public.ping (staff_id, thread_id, channel_id)
      SELECT recipient.staff_id, target_thread_id, target_channel
        FROM (
          -- New posts: every Channel member.
          SELECT m.staff_id
            FROM public.channel_member m
           WHERE is_new
             AND m.channel_id = target_channel
          UNION
          -- New Thread Responses: whoever Saved the Thread and can still read it.
          SELECT st.staff_id
            FROM public.saved_thread st
           WHERE is_new
             AND target_response_id IS NOT NULL
             AND st.thread_id = target_thread_id
             AND (
               target_public
               OR EXISTS (
                 SELECT 1 FROM public.channel_member m
                  WHERE m.channel_id = target_channel AND m.staff_id = st.staff_id
               )
             )
          UNION
          -- New posts and edits: the newly Mentioned.
          SELECT n.staff_id
            FROM public.mention n
           WHERE (
               (target_response_id IS NULL AND n.thread_id = target_thread_id)
               OR n.thread_response_id = target_response_id
             )
             AND n.created_at = now()
             AND (
               target_public
               OR EXISTS (
                 SELECT 1 FROM public.channel_member m
                  WHERE m.channel_id = target_channel AND m.staff_id = n.staff_id
               )
             )
        ) recipient
        JOIN public.staff_member s ON s.id = recipient.staff_id
       WHERE recipient.staff_id <> actor
         AND s.joined_at IS NOT NULL
         AND s.deactivated_at IS NULL
      ON CONFLICT (staff_id, thread_id) DO UPDATE
        SET count = public.ping.count + 1, last_at = now();
    GET DIAGNOSTICS bumped = ROW_COUNT;
    RETURN bumped;
  END
  $$;
