ALTER TYPE "public"."system_thread_kind" ADD VALUE 'channel_unarchived';--> statement-breakpoint
-- Unarchiving starts a System thread (#119), like archiving and turning Private. The rest
-- is hand-written: unarchive_channel now has the same fixed job as archive_channel, in the
-- request's transaction: clear archived_at/by, start the System thread (channel_unarchived,
-- its payload the acting Staff member's ID, rendered by name when read), and Ping every
-- other active Channel member for it, mutes ignored, like any new Thread. It returns the
-- System thread's ID, or null when it changed nothing.
--
-- Its return type changes from boolean to uuid, so it's dropped and created again. The
-- previous release reads the answer only as true or false, which a uuid or null still is.
-- The new enum value is only named inside the plpgsql body, which isn't run here, so the
-- ALTER TYPE above can share this migration's transaction.
DROP FUNCTION public.unarchive_channel(uuid);--> statement-breakpoint
CREATE FUNCTION public.unarchive_channel(target_channel_id uuid)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  DECLARE
    actor uuid := public.current_staff_id();
    system_thread uuid;
  BEGIN
    IF actor IS NULL OR NOT public.current_staff_is_active() OR NOT EXISTS (
      SELECT 1 FROM public.channel c
       WHERE c.id = target_channel_id
         AND (
           EXISTS (
             SELECT 1 FROM public.channel_member m
              WHERE m.channel_id = c.id AND m.staff_id = actor AND m.is_channel_admin
           )
           OR (public.current_staff_is_admin() AND (
             c.visibility = 'public' OR EXISTS (
               SELECT 1 FROM public.channel_member m
                WHERE m.channel_id = c.id AND m.staff_id = actor
             )
           ))
         )
    ) THEN
      RETURN NULL;
    END IF;

    UPDATE public.channel SET archived_at = NULL, archived_by = NULL
     WHERE id = target_channel_id AND archived_at IS NOT NULL;
    IF NOT FOUND THEN
      RETURN NULL;
    END IF;

    INSERT INTO public.thread
        (channel_id, author_id, is_system, system_kind, system_payload, title, body, body_text)
      VALUES (
        target_channel_id, NULL, true, 'channel_unarchived',
        jsonb_build_object('staffId', actor),
        'This Channel was unarchived',
        '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Members can start Threads, respond and react in it again."}]}]}'::jsonb,
        'Members can start Threads, respond and react in it again.'
      )
      RETURNING id INTO system_thread;

    INSERT INTO public.ping (staff_id, thread_id, channel_id)
      SELECT m.staff_id, system_thread, target_channel_id
        FROM public.channel_member m
        JOIN public.staff_member s ON s.id = m.staff_id
       WHERE m.channel_id = target_channel_id
         AND m.staff_id <> actor
         AND s.joined_at IS NOT NULL
         AND s.deactivated_at IS NULL;

    RETURN system_thread;
  END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.unarchive_channel(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.unarchive_channel(uuid) TO ping_app;
