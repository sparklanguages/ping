-- Drops the mute table, the last of Mute (#234). #218 stopped the app and the Ping fan-out
-- using it, so only the two clean-up functions still touch it. They're replaced first,
-- because Postgres doesn't check a function's body when a table it uses goes: they would
-- fail on the next call instead.
--
-- The losing-access clean-up, without its mute delete. A redefinition of 0013's function;
-- grants and the pinned search_path carry over.
--
-- data-model.md › The clean-up routine, worked from the Channel's current state:
-- - Section placement goes for everyone not in the Channel.
-- - A Private channel: everyone not in it also loses their Pings and Saved Threads.
-- - A Public channel: Pings and Saved stay, because they can still read it.
-- It never takes a Staff member in an argument, so it can't touch anyone who still has
-- access. Returns how many Pings it dropped, as before.
CREATE OR REPLACE FUNCTION public.clean_up_lost_access(target_channel_id uuid)
  RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  DECLARE
    actor uuid := public.current_staff_id();
    is_private boolean;
    dropped integer;
  BEGIN
    IF actor IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.staff_member WHERE id = actor AND deactivated_at IS NULL
    ) THEN
      RETURN 0;
    END IF;

    SELECT c.visibility = 'private' INTO is_private
      FROM public.channel c WHERE c.id = target_channel_id;

    DELETE FROM public.section_channel sc
     WHERE sc.channel_id = target_channel_id
       AND NOT EXISTS (
         SELECT 1 FROM public.channel_member m
          WHERE m.channel_id = target_channel_id AND m.staff_id = sc.staff_id
       );

    IF NOT is_private THEN
      RETURN 0;
    END IF;

    DELETE FROM public.saved_thread st
     WHERE st.channel_id = target_channel_id
       AND NOT EXISTS (
         SELECT 1 FROM public.channel_member m
          WHERE m.channel_id = target_channel_id AND m.staff_id = st.staff_id
       );

    DELETE FROM public.ping p
     WHERE p.channel_id = target_channel_id
       AND NOT EXISTS (
         SELECT 1 FROM public.channel_member m
          WHERE m.channel_id = target_channel_id AND m.staff_id = p.staff_id
       );
    GET DIAGNOSTICS dropped = ROW_COUNT;
    RETURN dropped;
  END
  $$;--> statement-breakpoint

-- The Deactivation clean-up, without its mute delete. A redefinition of 0013's function;
-- grants and the pinned search_path carry over.
CREATE OR REPLACE FUNCTION public.deactivate_staff_member(target uuid)
  RETURNS TABLE (channel_id uuid, promoted_staff_id uuid, archived boolean)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  #variable_conflict use_column
  DECLARE
    actor uuid := public.current_staff_id();
    lost record;
    promoted uuid;
    was_archived boolean;
  BEGIN
    IF actor IS NULL
      OR NOT EXISTS (
        SELECT 1 FROM public.staff_member a
         WHERE a.id = actor AND a.role = 'admin' AND a.deactivated_at IS NULL
      )
      OR NOT EXISTS (
        SELECT 1 FROM public.staff_member t
         WHERE t.id = target AND t.deactivated_by = actor AND t.deactivated_at = now()
      )
    THEN
      RAISE EXCEPTION 'deactivate_staff_member refused: app.staff_id must be an active Admin who Deactivated this Staff member in this transaction';
    END IF;

    -- Their Pings, Saved Threads and Section placement go with their access
    -- (data-model.md › The clean-up routine). Reactivating them back-fills nothing.
    DELETE FROM public.ping p WHERE p.staff_id = target;
    DELETE FROM public.saved_thread st WHERE st.staff_id = target;
    DELETE FROM public.section_channel sc WHERE sc.staff_id = target;

    FOR lost IN
      SELECT m.channel_id AS id, m.is_channel_admin, c.archived_at
        FROM public.channel_member m
        JOIN public.channel c ON c.id = m.channel_id
       WHERE m.staff_id = target
       ORDER BY m.channel_id
    LOOP
      promoted := NULL;
      was_archived := false;

      IF lost.is_channel_admin AND NOT EXISTS (
        SELECT 1 FROM public.channel_member m
          JOIN public.staff_member s ON s.id = m.staff_id
         WHERE m.channel_id = lost.id AND m.is_channel_admin AND s.deactivated_at IS NULL
      ) THEN
        SELECT m.staff_id INTO promoted
          FROM public.channel_member m
          JOIN public.staff_member s ON s.id = m.staff_id
         WHERE m.channel_id = lost.id AND s.deactivated_at IS NULL
         ORDER BY m.joined_at, s.created_at, s.id
         LIMIT 1;
        IF promoted IS NOT NULL THEN
          UPDATE public.channel_member m SET is_channel_admin = true
           WHERE m.channel_id = lost.id AND m.staff_id = promoted;
        END IF;
      END IF;

      IF lost.archived_at IS NULL AND NOT EXISTS (
        SELECT 1 FROM public.channel_member m
          JOIN public.staff_member s ON s.id = m.staff_id
         WHERE m.channel_id = lost.id AND s.deactivated_at IS NULL
      ) THEN
        UPDATE public.channel c SET archived_at = now(), archived_by = actor WHERE c.id = lost.id;
        was_archived := true;
      END IF;

      IF promoted IS NOT NULL OR was_archived THEN
        channel_id := lost.id;
        promoted_staff_id := promoted;
        archived := was_archived;
        RETURN NEXT;
      END IF;
    END LOOP;
  END
  $$;--> statement-breakpoint

-- Its policy, grants and constraints go with it. No CASCADE, so anything unexpected that
-- still depends on the table stops the migration.
DROP TABLE "mute";
